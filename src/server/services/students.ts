import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, lt, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import { t, TenantDb } from "../db/tenant";
import { randomToken } from "../crypto";
import { badRequest, conflict, notFound, paymentRequired, pickProvided } from "../http";
import { addDays, today } from "@/lib/time";
import type { StaffContext, TenantContext } from "../auth/context";
import { audit } from "./audit";
import { applyCredit, createCharge, studentBalance } from "./fees";
import { allocateSeatTx, currentSeat, releaseStudentSeats } from "./seats";
import { notifyStudent } from "./notify";
import { hashPassword } from "../auth/password";

const mobile = z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit mobile number");
const optStr = (max: number) => z.string().trim().max(max).optional().nullable().transform((v) => (v ? v : null));
const optMobile = z.string().trim().optional().nullable().transform((v) => (v ? v : null)).refine((v) => !v || /^[6-9]\d{9}$/.test(v), "Invalid mobile number");

export const studentSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  mobile,
  whatsapp: optMobile,
  email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal("")).transform((v) => (v ? v : null)),
  dob: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => (v ? v : null)),
  gender: z.enum(["male", "female", "other", ""]).optional().nullable().transform((v) => (v ? v : null)),
  address: optStr(300),
  city: optStr(80),
  guardianName: optStr(100),
  guardianMobile: optMobile,
  emergencyContact: optStr(100),
  enrollmentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  photoUrl: z.string().optional().nullable(),
  branchId: z.string().uuid().optional().nullable(),
  notes: optStr(1000),
  messagingConsent: z.boolean().optional(),
});

export const membershipInputSchema = z.object({
  planId: z.string().uuid(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  seatId: z.string().uuid().optional().nullable(),
  discount: z.coerce.number().min(0).default(0),
  chargeAdmission: z.boolean().default(true),
  chargeDeposit: z.boolean().default(true),
  autoRenew: z.boolean().default(false),
});

export const enrollSchema = studentSchema.extend({ membership: membershipInputSchema.optional() });

/** Uploaded photos must be this tenant's private files (prevents pointing at another tenant's file). */
function checkPhoto(ctx: TenantContext, url: string | null | undefined) {
  if (url && !url.startsWith(`priv:${ctx.tenant.id}/student_photo/`)) throw badRequest("Invalid photo");
}

type Tx = Parameters<Parameters<TenantDb["transaction"]>[0]>[0];

async function enforceStudentLimit(ctx: TenantContext) {
  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(t.students).where(inArray(t.students.status, ["active", "pending"]));
  if (n >= ctx.sub.limits.maxStudents) throw paymentRequired(`Your plan allows ${ctx.sub.limits.maxStudents} active students. Upgrade to add more.`);
}

async function nextStudentCode(tx: Tx) {
  const [{ n }] = (await tx.execute<{ n: string }>(sql`select nextval('student_code_seq')::text as n`)).rows;
  return `STU${n}`;
}

/** Creates a membership (+ charges + optional seat) inside a transaction. */
export async function assignMembershipTx(tx: Tx, studentId: string, input: z.infer<typeof membershipInputSchema>, opts: { createdBy?: string; isFirst: boolean; renewedFromId?: string | null }) {
  const m = membershipInputSchema.parse(input);
  const [plan] = await tx.select().from(t.membershipPlans).where(eq(t.membershipPlans.id, m.planId));
  if (!plan) throw notFound("Membership plan not found");
  if (!plan.isActive) throw badRequest("This plan is inactive");
  const startDate = m.startDate ?? today();
  const endDate = addDays(startDate, plan.durationDays - 1);
  const status = startDate > today() ? "upcoming" : "active";
  const [membership] = await tx.insert(t.memberships).values({
    studentId, planId: plan.id, planName: plan.name, startDate, endDate, fee: plan.fee, shift: plan.shift, dailyHours: plan.dailyHours,
    entryStart: plan.entryStart, entryEnd: plan.entryEnd, status, autoRenew: m.autoRenew, renewedFromId: opts.renewedFromId ?? null, createdBy: opts.createdBy,
  }).returning();
  if (Number(m.discount) > Number(plan.fee)) throw badRequest("Discount exceeds plan fee");
  await createCharge(tx, { studentId, membershipId: membership.id, type: "membership", description: `${plan.name} (${startDate} → ${endDate})`, amount: Number(plan.fee), discount: m.discount, dueDate: startDate }, opts.createdBy);
  if (opts.isFirst && m.chargeAdmission && Number(plan.admissionFee) > 0) {
    await createCharge(tx, { studentId, membershipId: membership.id, type: "admission", description: "Admission fee", amount: Number(plan.admissionFee), discount: 0, dueDate: startDate }, opts.createdBy);
  }
  if (opts.isFirst && m.chargeDeposit && Number(plan.securityDeposit) > 0) {
    await createCharge(tx, { studentId, membershipId: membership.id, type: "deposit", description: "Security deposit (refundable)", amount: Number(plan.securityDeposit), discount: 0, dueDate: startDate }, opts.createdBy);
  }
  let seat = null;
  if (m.seatId) {
    seat = (await allocateSeatTx(tx, { seatId: m.seatId, studentId, membershipId: membership.id, shift: plan.shift, startDate, endDate, createdBy: opts.createdBy })).seat;
  }
  await applyCredit(tx, studentId);
  return { membership, plan, seat };
}

export async function enrollStudent(ctx: StaffContext, input: z.infer<typeof enrollSchema>) {
  const d = enrollSchema.parse(input);
  checkPhoto(ctx, d.photoUrl);
  await enforceStudentLimit(ctx);
  const [existing] = await ctx.db.select({ id: t.students.id, code: t.students.studentCode }).from(t.students)
    .where(and(eq(t.students.mobile, d.mobile), eq(t.students.fullName, d.fullName)));
  if (existing) throw conflict(`A student with this name and mobile already exists (${existing.code})`);

  const result = await ctx.db.transaction(async (tx) => {
    const code = await nextStudentCode(tx);
    const [student] = await tx.insert(t.students).values({
      studentCode: code, fullName: d.fullName, mobile: d.mobile, whatsapp: d.whatsapp ?? d.mobile, email: d.email, dob: d.dob, gender: d.gender,
      address: d.address, city: d.city, guardianName: d.guardianName, guardianMobile: d.guardianMobile, emergencyContact: d.emergencyContact,
      enrollmentDate: d.enrollmentDate ?? today(), photoUrl: d.photoUrl ?? null, branchId: d.branchId ?? null, notes: d.notes,
      status: "active", qrToken: randomToken(18), source: "staff", messagingConsentAt: d.messagingConsent ? new Date() : null,
    }).returning();
    const membership = d.membership ? await assignMembershipTx(tx, student.id, d.membership, { createdBy: ctx.staff.id, isFirst: true }) : null;
    return { student, membership };
  });
  await audit(ctx, "student.enrolled", "student", result.student.id, { code: result.student.studentCode, plan: result.membership?.plan.name });
  await notifyStudent(ctx, {
    event: "admission_confirmation", studentId: result.student.id, dedupeKey: `admission:${result.student.id}`,
    vars: { plan_name: result.membership?.plan.name ?? "—", expiry_date: result.membership?.membership.endDate ?? "—" },
  });
  return result;
}

/** Public online registration → status 'pending' until staff approve & assign a plan. */
export async function selfRegister(ctx: TenantContext, input: z.infer<typeof studentSchema> & { password?: string }) {
  const d = studentSchema.parse(input);
  await enforceStudentLimit(ctx);
  const [dupe] = await ctx.db.select({ id: t.students.id }).from(t.students).where(eq(t.students.mobile, d.mobile));
  if (dupe) throw conflict("This mobile number is already registered. Please log in or contact the library.");
  const student = await ctx.db.transaction(async (tx) => {
    const code = await nextStudentCode(tx);
    const [s] = await tx.insert(t.students).values({
      studentCode: code, fullName: d.fullName, mobile: d.mobile, whatsapp: d.whatsapp ?? d.mobile, email: d.email, dob: d.dob, gender: d.gender,
      address: d.address, city: d.city, guardianName: d.guardianName, guardianMobile: d.guardianMobile, emergencyContact: d.emergencyContact,
      status: "pending", qrToken: randomToken(18), source: "online", messagingConsentAt: d.messagingConsent ? new Date() : null,
      passwordHash: input.password ? await hashPassword(input.password) : null,
    }).returning();
    return s;
  });
  await audit({ db: ctx.db }, "student.self_registered", "student", student.id, { code: student.studentCode });
  return student;
}

export async function updateStudent(ctx: StaffContext, id: string, input: Partial<z.infer<typeof studentSchema>> & { status?: string; idVerified?: boolean }) {
  const d = pickProvided(studentSchema.partial().parse(input), input);
  checkPhoto(ctx, d.photoUrl);
  const [before] = await ctx.db.select().from(t.students).where(eq(t.students.id, id));
  if (!before) throw notFound("Student not found");
  const set: Partial<typeof t.students.$inferInsert> = { ...d, updatedAt: new Date() };
  delete (set as Record<string, unknown>).messagingConsent;
  if (d.messagingConsent !== undefined) set.messagingConsentAt = d.messagingConsent ? (before.messagingConsentAt ?? new Date()) : null;
  if (input.status) {
    if (!["active", "inactive", "left", "pending"].includes(input.status)) throw badRequest("Invalid status");
    if (input.status === "active" && before.status !== "active") await enforceStudentLimit(ctx);
    set.status = input.status;
    if (input.status === "left") await releaseStudentSeats(ctx.db, id);
  }
  if (input.idVerified !== undefined) set.idVerified = input.idVerified;
  const [after] = await ctx.db.update(t.students).set(set).where(eq(t.students.id, id)).returning();
  const changed = Object.keys(set).filter((k) => k !== "updatedAt" && JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((after as Record<string, unknown>)[k]));
  await audit(ctx, "student.updated", "student", id, { changed });
  return after;
}

/** Re-issues the QR secret — previously printed ID cards stop working (lost card). */
export async function rotateQr(ctx: StaffContext, id: string) {
  const [row] = await ctx.db.update(t.students).set({ qrToken: randomToken(18), updatedAt: new Date() }).where(eq(t.students.id, id)).returning({ id: t.students.id });
  if (!row) throw notFound("Student not found");
  await audit(ctx, "student.qr_rotated", "student", id);
}

export async function renewMembership(ctx: StaffContext, studentId: string, input: Partial<z.infer<typeof membershipInputSchema>> & { planId?: string; keepSeat?: boolean }) {
  const [student] = await ctx.db.select().from(t.students).where(eq(t.students.id, studentId));
  if (!student) throw notFound("Student not found");
  if (student.status !== "active") {
    if (student.status === "pending") await enforceStudentLimit(ctx);
  }
  const [last] = await ctx.db.select().from(t.memberships).where(and(eq(t.memberships.studentId, studentId), inArray(t.memberships.status, ["active", "upcoming", "expired"])))
    .orderBy(desc(t.memberships.endDate)).limit(1);
  const planId = input.planId ?? last?.planId;
  if (!planId) throw badRequest("Choose a membership plan");
  // renewal starts the day after the current membership ends (if still running), else today
  const startDate = input.startDate ?? (last && last.endDate >= today() ? addDays(last.endDate, 1) : today());
  let seatId = input.seatId ?? null;
  if (!seatId && input.keepSeat !== false && last) {
    const [lastSeat] = await ctx.db.select().from(t.seatAllocations).where(and(eq(t.seatAllocations.membershipId, last.id), eq(t.seatAllocations.status, "active"))).limit(1);
    seatId = lastSeat?.seatId ?? null;
  }
  const isFirst = !last;
  const r = await ctx.db.transaction(async (tx) => {
    if (student.status !== "active") await tx.update(t.students).set({ status: "active", updatedAt: new Date() }).where(eq(t.students.id, studentId));
    return assignMembershipTx(tx, studentId, { planId, startDate, seatId, discount: input.discount ?? 0, chargeAdmission: isFirst, chargeDeposit: isFirst, autoRenew: input.autoRenew ?? last?.autoRenew ?? false }, { createdBy: ctx.staff.id, isFirst, renewedFromId: last?.id });
  });
  await audit(ctx, last ? "membership.renewed" : "membership.assigned", "student", studentId, { plan: r.plan.name, start: r.membership.startDate, end: r.membership.endDate });
  if (!last) await notifyStudent(ctx, { event: "admission_confirmation", studentId, dedupeKey: `admission:${studentId}`, vars: { plan_name: r.plan.name, expiry_date: r.membership.endDate } });
  return r;
}

export async function cancelMembership(ctx: StaffContext, membershipId: string, reason: string) {
  const [m] = await ctx.db.select().from(t.memberships).where(eq(t.memberships.id, membershipId));
  if (!m) throw notFound();
  await ctx.db.transaction(async (tx) => {
    await tx.update(t.memberships).set({ status: "cancelled" }).where(eq(t.memberships.id, membershipId));
    await tx.update(t.seatAllocations).set({ status: "released" }).where(eq(t.seatAllocations.membershipId, membershipId));
    await tx.update(t.charges).set({ status: "cancelled" }).where(and(eq(t.charges.membershipId, membershipId), eq(t.charges.status, "unpaid")));
  });
  await audit(ctx, "membership.cancelled", "membership", membershipId, { reason });
}

export async function activeMembership(db: TenantDb, studentId: string, date = today()) {
  const [m] = await db.select().from(t.memberships)
    .where(and(eq(t.memberships.studentId, studentId), inArray(t.memberships.status, ["active", "upcoming"]), lte(t.memberships.startDate, date), gte(t.memberships.endDate, date)))
    .orderBy(desc(t.memberships.endDate)).limit(1);
  return m ?? null;
}

export async function latestMembership(db: TenantDb, studentId: string) {
  const [m] = await db.select().from(t.memberships).where(and(eq(t.memberships.studentId, studentId), sql`${t.memberships.status} <> 'cancelled'`))
    .orderBy(desc(t.memberships.endDate)).limit(1);
  return m ?? null;
}

export async function listStudents(db: TenantDb, opts: { q?: string; status?: string; expiring?: boolean; limit?: number; offset?: number } = {}) {
  const conds = [];
  if (opts.q) {
    const q = `%${opts.q.trim()}%`;
    conds.push(or(ilike(t.students.fullName, q), ilike(t.students.mobile, q), ilike(t.students.studentCode, q), ilike(t.students.email, q)));
  }
  if (opts.status && opts.status !== "all") conds.push(eq(t.students.status, opts.status));
  const latest = db.$with("latest").as(
    db.selectDistinctOn([t.memberships.studentId], { studentId: t.memberships.studentId, endDate: t.memberships.endDate, planName: t.memberships.planName, mStatus: t.memberships.status })
      .from(t.memberships).where(sql`${t.memberships.status} <> 'cancelled'`).orderBy(t.memberships.studentId, desc(t.memberships.endDate)),
  );
  const dues = db.$with("dues").as(
    db.select({ studentId: t.charges.studentId, due: sql<string>`sum(${t.charges.amount} - ${t.charges.discount} - ${t.charges.paidAmount})`.as("due") })
      .from(t.charges).where(inArray(t.charges.status, ["unpaid", "partial"])).groupBy(t.charges.studentId),
  );
  if (opts.expiring) conds.push(and(gte(latest.endDate, today()), lte(latest.endDate, addDays(today(), 7))));
  const rows = await db.with(latest, dues).select({
    student: t.students, endDate: latest.endDate, planName: latest.planName, due: dues.due,
  }).from(t.students)
    .leftJoin(latest, eq(latest.studentId, t.students.id))
    .leftJoin(dues, eq(dues.studentId, t.students.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(t.students.createdAt)).limit(opts.limit ?? 50).offset(opts.offset ?? 0);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(t.students).where(conds.length && !opts.expiring ? and(...conds) : undefined);
  return { rows: rows.map((r) => ({ ...r, due: Number(r.due ?? 0) })), total };
}

export async function studentProfile(db: TenantDb, id: string) {
  const [student] = await db.select().from(t.students).where(eq(t.students.id, id));
  if (!student) return null;
  const [memberships, charges, payments, attendance, documents, seat, balance, issues] = await Promise.all([
    db.select().from(t.memberships).where(eq(t.memberships.studentId, id)).orderBy(desc(t.memberships.startDate)),
    db.select().from(t.charges).where(eq(t.charges.studentId, id)).orderBy(desc(t.charges.dueDate)),
    db.select().from(t.payments).where(eq(t.payments.studentId, id)).orderBy(desc(t.payments.createdAt)),
    db.select().from(t.attendanceSessions).where(eq(t.attendanceSessions.studentId, id)).orderBy(desc(t.attendanceSessions.entryAt)).limit(60),
    db.select().from(t.studentDocuments).where(eq(t.studentDocuments.studentId, id)).orderBy(desc(t.studentDocuments.createdAt)),
    currentSeat(db, id),
    studentBalance(db, id),
    db.select({ issue: t.bookIssues, book: { title: t.books.title } }).from(t.bookIssues).innerJoin(t.books, eq(t.books.id, t.bookIssues.bookId)).where(eq(t.bookIssues.studentId, id)).orderBy(desc(t.bookIssues.issuedAt)).limit(20),
  ]);
  const [stats] = await db.select({
    monthMinutes: sql<number>`coalesce(sum(duration_minutes) filter (where session_date >= date_trunc('month', ${today()}::date)),0)::int`,
    totalMinutes: sql<number>`coalesce(sum(duration_minutes),0)::int`,
    monthDays: sql<number>`count(distinct session_date) filter (where session_date >= date_trunc('month', ${today()}::date))::int`,
  }).from(t.attendanceSessions).where(eq(t.attendanceSessions.studentId, id));
  return { student, memberships, charges, payments, attendance, documents, seat, balance, stats, issues };
}

/** Marks memberships past their end date as expired and frees their seats. Returns expired ids. */
export async function expireMemberships(db: TenantDb) {
  const d = today();
  const expired = await db.update(t.memberships).set({ status: "expired" })
    .where(and(eq(t.memberships.status, "active"), lt(t.memberships.endDate, d))).returning({ id: t.memberships.id, studentId: t.memberships.studentId, endDate: t.memberships.endDate, planName: t.memberships.planName });
  await db.update(t.memberships).set({ status: "active" }).where(and(eq(t.memberships.status, "upcoming"), lte(t.memberships.startDate, d)));
  await db.update(t.seatAllocations).set({ status: "released" }).where(and(eq(t.seatAllocations.status, "active"), lt(t.seatAllocations.endDate, d)));
  return expired;
}

export const studentsQuery = { asc };
