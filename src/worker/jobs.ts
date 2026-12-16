import "server-only";
import { and, eq, gte, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { controlDb, c } from "@/server/db/control";
import { t, tenantDbFor, TenantRecord } from "@/server/db/tenant";
import { loadSubscription, hasFeature, type TenantContext } from "@/server/auth/context";
import { getSettings } from "@/server/services/settings";
import { notifyStudent, notifyStaffInApp } from "@/server/services/notify";
import { expireMemberships, assignMembershipTx } from "@/server/services/students";
import { autoCloseSessions } from "@/server/services/attendance";
import { createCharge, fromPaise, toPaise } from "@/server/services/fees";
import { collectNews, enrichArticles, generateDailyQuiz, buildWeeklyQuiz } from "@/server/services/news";
import { sendEmail } from "@/server/adapters/messaging";
import { addDays, hmToMinutes, localMinutes, today, weekday } from "@/lib/time";
import { runBackup } from "./backup";

type Ctx = Pick<TenantContext, "db" | "tenant" | "sub" | "settings">;

export async function forEachTenant(fn: (ctx: Ctx) => Promise<unknown>) {
  const tenants = await controlDb().select().from(c.tenants).where(and(eq(c.tenants.status, "active"), eq(c.tenants.provisionStatus, "ready")));
  const results: Record<string, unknown> = {};
  for (const tenant of tenants) {
    try {
      const db = tenantDbFor(tenant);
      const ctx: Ctx = { db, tenant, sub: await loadSubscription(tenant.id), settings: await getSettings(db) };
      results[tenant.slug] = await fn(ctx);
    } catch (e) {
      results[tenant.slug] = { error: e instanceof Error ? e.message : String(e) };
      console.error(`[job] tenant ${tenant.slug} failed`, e);
    }
  }
  return results;
}

export async function tracked<T>(job: string, fn: () => Promise<T>): Promise<T> {
  const [run] = await controlDb().insert(c.jobRuns).values({ job, status: "running" }).returning();
  try {
    const out = await fn();
    await controlDb().update(c.jobRuns).set({ status: "success", details: (out ?? null) as never, finishedAt: new Date() }).where(eq(c.jobRuns.id, run.id));
    return out;
  } catch (e) {
    await controlDb().update(c.jobRuns).set({ status: "failed", details: { error: e instanceof Error ? e.message : String(e) }, finishedAt: new Date() }).where(eq(c.jobRuns.id, run.id));
    throw e;
  }
}

/** Daily membership & fee automation (run early morning). */
export async function dailyMembershipJob(ctx: Ctx) {
  const { db, settings } = ctx;
  const d = today();
  const out = { expired: 0, autoRenewed: 0, expiryReminders: 0, dueTomorrow: 0, overdue: 0, lateFees: 0, birthdays: 0 };
  if (ctx.sub.status === "expired" || ctx.sub.status === "none") return { skipped: "subscription inactive" };
  const reminders = hasFeature(ctx as TenantContext, "reminders");

  // 1. auto-renew memberships ending today/yesterday that are flagged (creates new membership + charge; payment collected later)
  const renewable = await db.select().from(t.memberships).where(and(eq(t.memberships.autoRenew, true), inArray(t.memberships.status, ["active", "expired"]), lte(t.memberships.endDate, d), gte(t.memberships.endDate, addDays(d, -1))));
  for (const m of renewable) {
    const [next] = await db.select({ id: t.memberships.id }).from(t.memberships).where(eq(t.memberships.renewedFromId, m.id));
    if (next) continue;
    const [plan] = await db.select().from(t.membershipPlans).where(eq(t.membershipPlans.id, m.planId));
    if (!plan?.isActive || !plan.isRenewable) continue;
    const [seat] = await db.select().from(t.seatAllocations).where(and(eq(t.seatAllocations.membershipId, m.id), eq(t.seatAllocations.status, "active")));
    try {
      await db.transaction((tx) => assignMembershipTx(tx, m.studentId, { planId: plan.id, startDate: addDays(m.endDate, 1), seatId: seat?.seatId ?? null, discount: 0, chargeAdmission: false, chargeDeposit: false, autoRenew: true }, { isFirst: false, renewedFromId: m.id }));
      out.autoRenewed++;
    } catch (e) { console.error("[auto-renew]", m.id, e); }
  }

  // 2. expire memberships & free seats
  const expired = await expireMemberships(db);
  out.expired = expired.length;
  for (const m of expired) {
    const [renewed] = await db.select({ id: t.memberships.id }).from(t.memberships).where(and(eq(t.memberships.studentId, m.studentId), gte(t.memberships.endDate, d), sql`status <> 'cancelled'`));
    if (!renewed && reminders) await notifyStudent(ctx, { event: "membership_expired", studentId: m.studentId, vars: { expiry_date: m.endDate, plan_name: m.planName }, dedupeKey: `expired:${m.id}` });
  }
  if (!reminders) return { ...out, reminders: "not in plan" };

  // 3. expiry approaching
  for (const days of settings.reminders.expiryDaysBefore) {
    const target = addDays(d, days);
    const ending = await db.select().from(t.memberships).where(and(eq(t.memberships.status, "active"), eq(t.memberships.endDate, target)));
    for (const m of ending) {
      const [renewed] = await db.select({ id: t.memberships.id }).from(t.memberships).where(and(eq(t.memberships.studentId, m.studentId), sql`start_date > ${m.endDate}::date - 1`, sql`id <> ${m.id}`, sql`status <> 'cancelled'`));
      if (renewed) continue;
      await notifyStudent(ctx, { event: "membership_expiring", studentId: m.studentId, vars: { expiry_date: m.endDate, plan_name: m.planName }, dedupeKey: `expiring:${m.id}:${days}` });
      out.expiryReminders++;
    }
  }
  // 4. fee due tomorrow
  if (settings.reminders.feeDueReminder) {
    const due = await db.select().from(t.charges).where(and(inArray(t.charges.status, ["unpaid", "partial"]), eq(t.charges.dueDate, addDays(d, 1))));
    for (const ch of due) {
      await notifyStudent(ctx, { event: "fee_due_tomorrow", studentId: ch.studentId, vars: { amount: fromPaise(toPaise(ch.amount) - toPaise(ch.discount) - toPaise(ch.paidAmount)), due_date: ch.dueDate }, dedupeKey: `due1:${ch.id}` });
      out.dueTomorrow++;
    }
  }
  // 5. overdue reminders (at most once every 3 days per charge) + late fee
  const overdue = await db.select().from(t.charges).where(and(inArray(t.charges.status, ["unpaid", "partial"]), lt(t.charges.dueDate, d), sql`type <> 'late_fee'`));
  for (const ch of overdue) {
    const outstanding = toPaise(ch.amount) - toPaise(ch.discount) - toPaise(ch.paidAmount);
    if (outstanding <= 0) continue;
    if (settings.reminders.overdueReminder) {
      const bucket = Math.floor(new Date(`${d}T00:00:00Z`).getTime() / (3 * 86400e3));
      const r = await notifyStudent(ctx, { event: "fee_overdue", studentId: ch.studentId, vars: { amount: fromPaise(outstanding), due_date: ch.dueDate }, dedupeKey: `overdue:${ch.id}:${bucket}` });
      if (r.length) out.overdue++;
    }
    if (settings.fees.lateFeeAmount > 0 && !ch.lateFeeAppliedAt && ch.dueDate < addDays(d, -settings.fees.lateFeeGraceDays)) {
      await db.transaction(async (tx) => {
        const [locked] = await tx.select().from(t.charges).where(and(eq(t.charges.id, ch.id), isNull(t.charges.lateFeeAppliedAt))).for("update");
        if (!locked) return;
        await createCharge(tx, { studentId: ch.studentId, membershipId: ch.membershipId, type: "late_fee", description: `Late fee – ${ch.description}`.slice(0, 200), amount: settings.fees.lateFeeAmount, discount: 0, dueDate: d });
        await tx.update(t.charges).set({ lateFeeAppliedAt: new Date() }).where(eq(t.charges.id, ch.id));
      });
      out.lateFees++;
    }
  }
  // 6. birthdays
  if (settings.reminders.birthday) {
    const md = d.slice(5);
    const bdays = await db.select({ id: t.students.id }).from(t.students).where(and(eq(t.students.status, "active"), sql`to_char(dob, 'MM-DD') = ${md}`));
    for (const s of bdays) { await notifyStudent(ctx, { event: "birthday", studentId: s.id, dedupeKey: `bday:${s.id}:${d.slice(0, 4)}` }); out.birthdays++; }
  }
  return out;
}

/** Runs frequently: auto-close sessions after closing time. */
export async function attendanceCloseJob(ctx: Ctx) {
  if (!ctx.settings.attendance.autoCloseAtClosing) return { skipped: true };
  if (localMinutes() < hmToMinutes(ctx.settings.hours.closing)) {
    // also close sessions left open on previous days
    const stale = await ctx.db.select({ id: t.attendanceSessions.id }).from(t.attendanceSessions).where(and(eq(t.attendanceSessions.status, "open"), lt(t.attendanceSessions.sessionDate, today()))).limit(1);
    if (!stale.length) return { closed: 0 };
  }
  return { closed: await autoCloseSessions(ctx.db, ctx.settings.hours.closing) };
}

export async function cleanupJob(ctx: Ctx) {
  await ctx.db.delete(t.sessions).where(lt(t.sessions.expiresAt, new Date()));
  await ctx.db.delete(t.otpCodes).where(lt(t.otpCodes.expiresAt, new Date(Date.now() - 86400e3)));
  await ctx.db.delete(t.attendanceScans).where(lt(t.attendanceScans.createdAt, new Date(Date.now() - 180 * 86400e3)));
  return { ok: true };
}

/** Aggregated, non-personal counts copied to the control DB for the Super Admin dashboard. */
export async function refreshTenantStats(ctx: Ctx) {
  const d = today();
  const [s] = (await ctx.db.execute<{ students: number; active: number; staff: number; today: number; month: string; size: string }>(sql`
    select (select count(*) from students)::int as students, (select count(*) from students where status='active')::int as active,
      (select count(*) from staff where is_active)::int as staff, (select count(distinct student_id) from attendance_sessions where session_date = ${d}::date)::int as today,
      (select coalesce(sum(amount - refunded_amount),0) from payments where status in ('success','partially_refunded') and date_trunc('month', paid_at) = date_trunc('month', now()))::text as month,
      pg_database_size(current_database())::text as size`)).rows;
  const values = { students: s.students, activeStudents: s.active, staff: s.staff, todayAttendance: s.today, monthCollection: s.month, dbSizeBytes: s.size, refreshedAt: new Date() };
  await controlDb().insert(c.tenantStats).values({ tenantId: ctx.tenant.id, ...values }).onConflictDoUpdate({ target: c.tenantStats.tenantId, set: values });
  return values;
}

/** SaaS subscription lifecycle: mark expired, remind owners 7/3/1 days before. */
export async function subscriptionJob() {
  const cdb = controlDb();
  // grace period: the library stays writable for a few days after the end date (reminders keep going)
  const graceDays = Math.max(0, Number(process.env.SUBSCRIPTION_GRACE_DAYS || 3));
  const expired = await cdb.update(c.subscriptions).set({ status: "expired" })
    .where(and(eq(c.subscriptions.isCurrent, true), inArray(c.subscriptions.status, ["trial", "active"]), lt(c.subscriptions.endsAt, new Date(Date.now() - graceDays * 86400e3)))).returning();
  const soon = await cdb.select({ s: c.subscriptions, tenant: c.tenants }).from(c.subscriptions).innerJoin(c.tenants, eq(c.tenants.id, c.subscriptions.tenantId))
    .where(and(eq(c.subscriptions.isCurrent, true), inArray(c.subscriptions.status, ["trial", "active"]), lt(c.subscriptions.endsAt, new Date(Date.now() + 7 * 86400e3))));
  let reminded = 0;
  for (const { s, tenant } of soon) {
    const days = Math.ceil((s.endsAt.getTime() - Date.now()) / 86400e3);
    if (![7, 3, 1, 0, -1, -2].includes(days)) continue;
    const msg = days > 0
      ? `Your ${s.status === "trial" ? "free trial" : "subscription"} for ${tenant.name} ends in ${days} day(s) on ${s.endsAt.toLocaleDateString("en-IN")}. Renew to avoid interruption.`
      : `Your ${s.status === "trial" ? "free trial" : "subscription"} for ${tenant.name} ended on ${s.endsAt.toLocaleDateString("en-IN")}. The panel becomes read-only after the ${graceDays}-day grace period. Renew to keep making changes.`;
    await sendEmail(tenant.email, days > 0 ? `Subscription ending in ${days} day(s)` : "Subscription ended: grace period", msg);
    try {
      const db = tenantDbFor(tenant as TenantRecord);
      const owners = await db.select({ id: t.staff.id }).from(t.staff).where(eq(t.staff.isOwner, true));
      await notifyStaffInApp(db, owners.map((o) => o.id), "Subscription expiring", msg, `/l/${tenant.slug}/dashboard/billing`);
    } catch { /* tenant db unavailable */ }
    reminded++;
  }
  return { expired: expired.length, reminded };
}

export const JOBS: Record<string, () => Promise<unknown>> = {
  "membership-daily": () => tracked("membership-daily", () => forEachTenant(dailyMembershipJob)),
  "attendance-close": () => tracked("attendance-close", () => forEachTenant(attendanceCloseJob)),
  "tenant-stats": () => tracked("tenant-stats", () => forEachTenant(refreshTenantStats)),
  "cleanup": () => tracked("cleanup", () => forEachTenant(cleanupJob)),
  "subscriptions": () => tracked("subscriptions", subscriptionJob),
  "news-collect": () => tracked("news-collect", async () => ({ collected: await collectNews(), enriched: await enrichArticles() })),
  "news-enrich": () => tracked("news-enrich", () => enrichArticles(50)),
  "quiz-daily": () => tracked("quiz-daily", () => generateDailyQuiz(today())),
  "quiz-weekly": () => tracked("quiz-weekly", () => (weekday(today()) === 0 ? buildWeeklyQuiz(today()) : Promise.resolve({ created: 0, skipped: "runs on Sundays" }))),
  "backup": () => tracked("backup", () => runBackup()),
};
