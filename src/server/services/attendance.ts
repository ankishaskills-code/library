import "server-only";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { t, TenantDb } from "../db/tenant";
import { hmac, safeEqual } from "../crypto";
import { env } from "../env";
import { badRequest, notFound } from "../http";
import { hmToMinutes, localDateTime, localMinutes, today } from "@/lib/time";
import type { StaffContext, StudentContext, TenantContext } from "../auth/context";
import { hasFeature } from "../auth/context";
import { audit } from "./audit";
import { activeMembership } from "./students";
import { currentSeat } from "./seats";
import { privUrl } from "../storage";
import { notifyStudent } from "./notify";

/**
 * QR FORMATS
 *  Student card:   GRANTH:S:<slug>:<qrToken>            (static secret per student; rotate to revoke)
 *  Entrance gate:  GRANTH:G:<slug>:<window>:<signature> (rotates every N seconds; HMAC-signed)
 */
export const studentQrPayload = (slug: string, qrToken: string) => `GRANTH:S:${slug}:${qrToken}`;

function gateSecret(tenantId: string) { return `${env().SESSION_SECRET}:gate:${tenantId}`; }
export function gateQrPayload(tenantId: string, slug: string, rotateSeconds: number, at = Date.now()) {
  const window = Math.floor(at / 1000 / rotateSeconds);
  const sig = hmac(gateSecret(tenantId), `${slug}:${window}`).slice(0, 24);
  return { payload: `GRANTH:G:${slug}:${window}:${sig}`, expiresInMs: (window + 1) * rotateSeconds * 1000 - at };
}
function verifyGateQr(tenantId: string, slug: string, rotateSeconds: number, code: string) {
  const parts = code.split(":");
  if (parts.length !== 5 || parts[0] !== "GRANTH" || parts[1] !== "G" || parts[2] !== slug) return false;
  const window = Number(parts[3]);
  const current = Math.floor(Date.now() / 1000 / rotateSeconds);
  if (!Number.isInteger(window) || window < current - 1 || window > current) return false; // current or previous window only
  return safeEqual(hmac(gateSecret(tenantId), `${slug}:${window}`).slice(0, 24), parts[4]);
}

export interface ScanResult {
  result: "entry" | "exit" | "duplicate" | "rejected";
  message: string;
  student?: { id: string; fullName: string; studentCode: string; photoUrl: string | null; planName: string | null; validTill: string | null; seat: string | null; due: number };
  session?: typeof t.attendanceSessions.$inferSelect;
  warnings?: string[];
}

type ScanOpts = { method: "qr" | "gate_qr" | "manual"; staffId?: string | null; device?: string | null; ip?: string; override?: boolean };

async function logScan(db: TenantDb, r: { studentId?: string | null; rawCode?: string | null; result: string; reason?: string; staffId?: string | null; device?: string | null; ip?: string }) {
  await db.insert(t.attendanceScans).values({ studentId: r.studentId ?? null, rawCode: r.rawCode?.slice(0, 120) ?? null, result: r.result, reason: r.reason, staffId: r.staffId ?? null, device: r.device ?? null, ip: r.ip }).catch(() => {});
}

/** Core toggle: first valid scan = ENTRY, next valid scan = EXIT. */
export async function toggleAttendance(ctx: Pick<TenantContext, "db" | "tenant" | "settings" | "sub">, studentId: string, opts: ScanOpts, rawCode?: string): Promise<ScanResult> {
  const { db, settings } = ctx;
  const cfg = settings.attendance;
  const [student] = await db.select().from(t.students).where(eq(t.students.id, studentId));
  if (!student) return { result: "rejected", message: "Student not found" };
  const [m, seat, due] = await Promise.all([
    activeMembership(db, student.id),
    currentSeat(db, student.id),
    db.select({ due: sql<string>`coalesce(sum(amount - discount - paid_amount),0)::text` }).from(t.charges).where(and(eq(t.charges.studentId, student.id), sql`status in ('unpaid','partial')`)),
  ]);
  const info: ScanResult["student"] = {
    id: student.id, fullName: student.fullName, studentCode: student.studentCode, photoUrl: privUrl(ctx.tenant.slug, student.photoUrl),
    planName: m?.planName ?? null, validTill: m?.endDate ?? null, seat: seat?.seat.code ?? null, due: Number(due[0]?.due ?? 0),
  };
  const reject = async (message: string) => {
    await logScan(db, { studentId: student.id, rawCode, result: "rejected", reason: message, staffId: opts.staffId, device: opts.device, ip: opts.ip });
    return { result: "rejected" as const, message, student: info };
  };

  if (student.status !== "active") return reject(`Student account is ${student.status}`);

  // duplicate-scan protection (e.g. double scan within N seconds)
  const [lastScan] = await db.select().from(t.attendanceScans)
    .where(and(eq(t.attendanceScans.studentId, student.id), sql`result in ('entry','exit')`, gte(t.attendanceScans.createdAt, new Date(Date.now() - cfg.duplicateScanSeconds * 1000))))
    .orderBy(desc(t.attendanceScans.createdAt)).limit(1);
  if (lastScan && !opts.override) {
    await logScan(db, { studentId: student.id, rawCode, result: "duplicate", reason: `within ${cfg.duplicateScanSeconds}s`, staffId: opts.staffId, device: opts.device, ip: opts.ip });
    return { result: "duplicate", message: `Already recorded ${lastScan.result.toUpperCase()} ${Math.round((Date.now() - lastScan.createdAt.getTime()) / 1000)}s ago`, student: info };
  }

  const now = new Date();
  const d = today();
  const nowMin = localMinutes(now);
  const warnings: string[] = [];

  const [open] = await db.select().from(t.attendanceSessions).where(and(eq(t.attendanceSessions.studentId, student.id), eq(t.attendanceSessions.status, "open"))).limit(1);

  // stale open session from a previous day (student forgot to check out) → auto-close at that day's closing time
  if (open && open.sessionDate !== d) {
    const exitAt = localDateTime(open.sessionDate, settings.hours.closing);
    const safeExit = exitAt > open.entryAt ? exitAt : open.entryAt;
    await db.update(t.attendanceSessions).set({
      status: "auto_closed", exitAt: safeExit, durationMinutes: Math.round((safeExit.getTime() - open.entryAt.getTime()) / 60000), exitMethod: "auto",
      correctionNote: "Auto-closed: no exit scan recorded",
    }).where(eq(t.attendanceSessions.id, open.id));
    warnings.push(`Previous session on ${open.sessionDate} had no exit; auto-closed.`);
  } else if (open) {
    // ------------------------------- EXIT
    const minutes = Math.max(0, Math.round((now.getTime() - open.entryAt.getTime()) / 60000));
    let early = false;
    if (m?.dailyHours && minutes < Number(m.dailyHours) * 60 - settings.hours.earlyExitBeforeMinutes) early = true;
    if (m?.entryEnd && nowMin < hmToMinutes(m.entryEnd) - settings.hours.earlyExitBeforeMinutes && !m.dailyHours) early = true;
    if (m?.dailyHours && minutes > Number(m.dailyHours) * 60 + 15) warnings.push(`Exceeded permitted ${m.dailyHours}h by ${minutes - Number(m.dailyHours) * 60} min`);
    const [session] = await db.update(t.attendanceSessions).set({
      exitAt: now, durationMinutes: minutes, exitMethod: opts.method, exitBy: opts.staffId ?? null, exitDevice: opts.device ?? null,
      isEarlyExit: early, status: "closed",
    }).where(and(eq(t.attendanceSessions.id, open.id), eq(t.attendanceSessions.status, "open"))).returning();
    if (!session) return { result: "duplicate", message: "Session was just closed by another device", student: info };
    await logScan(db, { studentId: student.id, rawCode, result: "exit", staffId: opts.staffId, device: opts.device, ip: opts.ip });
    return { result: "exit", message: `EXIT recorded · studied ${Math.floor(minutes / 60)}h ${minutes % 60}m`, student: info, session, warnings };
  }

  // ------------------------------- ENTRY validation
  if (cfg.requireActiveMembership && !m && !opts.override) return reject("No active membership (expired or not assigned)");
  const holiday = await db.select().from(t.holidays).where(and(eq(t.holidays.date, d), eq(t.holidays.isClosed, true))).limit(1);
  if (holiday.length && !opts.override) return reject(`Library closed today (${holiday[0].name})`);
  const open_ = hmToMinutes(settings.hours.opening), close_ = hmToMinutes(settings.hours.closing);
  if (!opts.override && (nowMin < open_ - 15 || nowMin > close_)) return reject(`Outside library hours (${settings.hours.opening}–${settings.hours.closing})`);
  if (m?.entryStart && m.entryEnd && !opts.override) {
    const s = hmToMinutes(m.entryStart), e = hmToMinutes(m.entryEnd);
    const inside = s <= e ? nowMin >= s - 15 && nowMin <= e : nowMin >= s - 15 || nowMin <= e;
    if (!inside) return reject(`Plan allows entry only between ${m.entryStart} and ${m.entryEnd}`);
  }
  if (m?.dailyHours) {
    const [{ used }] = await db.select({ used: sql<number>`coalesce(sum(duration_minutes),0)::int` }).from(t.attendanceSessions)
      .where(and(eq(t.attendanceSessions.studentId, student.id), eq(t.attendanceSessions.sessionDate, d)));
    if (used >= Number(m.dailyHours) * 60 && !opts.override) return reject(`Daily limit of ${m.dailyHours}h already used today`);
    if (used > 0) warnings.push(`${Math.round(used / 6) / 10}h already used today of ${m.dailyHours}h`);
  }
  if (info.due > 0) warnings.push(`Pending fees ₹${info.due}`);
  if (m && m.endDate <= d) warnings.push("Membership ends today");
  const lateRef = m?.entryStart ? hmToMinutes(m.entryStart) : open_;
  const isLate = nowMin > lateRef + settings.hours.lateAfterMinutes;

  try {
    const [session] = await db.insert(t.attendanceSessions).values({
      studentId: student.id, sessionDate: d, entryAt: now, entryMethod: opts.method, entryBy: opts.staffId ?? null, entryDevice: opts.device ?? null, isLate,
    }).returning();
    await logScan(db, { studentId: student.id, rawCode, result: "entry", reason: opts.override ? "staff override" : undefined, staffId: opts.staffId, device: opts.device, ip: opts.ip });
    void notifyStudent(ctx, { event: "attendance_entry", studentId: student.id, vars: { time: now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) }, channels: ["in_app"] });
    return { result: "entry", message: isLate ? "ENTRY recorded (late arrival)" : "ENTRY recorded", student: info, session, warnings };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") return { result: "duplicate", message: "Entry already recorded by another device", student: info };
    throw e;
  }
}

/** Staff scans a student's ID-card QR. */
export async function scanStudentQr(ctx: StaffContext, code: string, device?: string | null): Promise<ScanResult> {
  const raw = code.trim();
  const parts = raw.split(":");
  if (parts.length !== 4 || parts[0] !== "GRANTH" || parts[1] !== "S") {
    await logScan(ctx.db, { rawCode: raw, result: "rejected", reason: "invalid format", staffId: ctx.staff.id, device, ip: ctx.ip });
    return { result: "rejected", message: "Not a valid student QR code" };
  }
  if (parts[2] !== ctx.tenant.slug) {
    await logScan(ctx.db, { rawCode: raw, result: "rejected", reason: "other library", staffId: ctx.staff.id, device, ip: ctx.ip });
    return { result: "rejected", message: "This QR belongs to a different library" };
  }
  const [student] = await ctx.db.select({ id: t.students.id }).from(t.students).where(eq(t.students.qrToken, parts[3]));
  if (!student) {
    await logScan(ctx.db, { rawCode: raw, result: "rejected", reason: "unknown/revoked token", staffId: ctx.staff.id, device, ip: ctx.ip });
    return { result: "rejected", message: "Unknown or revoked ID card" };
  }
  if (device) await ctx.db.update(t.scannerDevices).set({ lastSeenAt: new Date() }).where(eq(t.scannerDevices.name, device)).catch(() => {});
  const method = hasFeature(ctx, "qr_attendance") ? "qr" : "manual";
  if (method === "manual") return { result: "rejected", message: "QR attendance is not included in your plan. Use manual check-in." };
  return toggleAttendance(ctx, student.id, { method: "qr", staffId: ctx.staff.id, device, ip: ctx.ip }, raw);
}

/** Student scans the rotating entrance QR from their logged-in phone (self check-in). */
export async function scanGateQr(ctx: StudentContext, code: string): Promise<ScanResult> {
  if (!ctx.settings.attendance.gateQrEnabled || !hasFeature(ctx, "gate_qr")) throw badRequest("Self check-in is not enabled for this library");
  if (!verifyGateQr(ctx.tenant.id, ctx.tenant.slug, ctx.settings.attendance.gateQrRotateSeconds, code.trim())) {
    await logScan(ctx.db, { studentId: ctx.student.id, rawCode: code, result: "rejected", reason: "invalid/expired gate code", ip: ctx.ip });
    return { result: "rejected", message: "This entrance code has expired. Scan the code currently on the screen." };
  }
  return toggleAttendance(ctx, ctx.student.id, { method: "gate_qr", device: "gate", ip: ctx.ip }, code);
}

/** Staff-authorised manual check-in/out (no QR) — always audited. */
export async function manualToggle(ctx: StaffContext, studentId: string, override: boolean, reason?: string) {
  const r = await toggleAttendance(ctx, studentId, { method: "manual", staffId: ctx.staff.id, device: "manual", ip: ctx.ip, override });
  if (r.result === "entry" || r.result === "exit") await audit(ctx, `attendance.manual_${r.result}`, "student", studentId, { override, reason });
  return r;
}

export const correctionSchema = z.object({
  entryAt: z.string().datetime({ offset: true }).optional(),
  exitAt: z.string().datetime({ offset: true }).nullable().optional(),
  note: z.string().trim().min(3, "A reason is required").max(300),
});

/** Correct a session (e.g. forgotten checkout). Before/after values are written to the audit log. */
export async function correctSession(ctx: StaffContext, sessionId: string, input: z.infer<typeof correctionSchema>) {
  const d = correctionSchema.parse(input);
  const [s] = await ctx.db.select().from(t.attendanceSessions).where(eq(t.attendanceSessions.id, sessionId));
  if (!s) throw notFound("Session not found");
  const entryAt = d.entryAt ? new Date(d.entryAt) : s.entryAt;
  const exitAt = d.exitAt === undefined ? s.exitAt : d.exitAt ? new Date(d.exitAt) : null;
  if (exitAt && exitAt <= entryAt) throw badRequest("Exit must be after entry");
  if (exitAt && exitAt > new Date()) throw badRequest("Exit cannot be in the future");
  const [after] = await ctx.db.update(t.attendanceSessions).set({
    entryAt, exitAt, durationMinutes: exitAt ? Math.round((exitAt.getTime() - entryAt.getTime()) / 60000) : null,
    status: exitAt ? "corrected" : "open", correctionNote: d.note, exitBy: exitAt ? ctx.staff.id : s.exitBy, exitMethod: exitAt && !s.exitAt ? "manual" : s.exitMethod,
  }).where(eq(t.attendanceSessions.id, sessionId)).returning();
  await audit(ctx, "attendance.corrected", "attendance_session", sessionId, {
    studentId: s.studentId, before: { entryAt: s.entryAt, exitAt: s.exitAt, status: s.status }, after: { entryAt, exitAt }, note: d.note,
  });
  return after;
}

/** Worker: close all sessions still open after closing time. */
export async function autoCloseSessions(db: TenantDb, closing: string) {
  const open = await db.select().from(t.attendanceSessions).where(eq(t.attendanceSessions.status, "open"));
  let closed = 0;
  for (const s of open) {
    const exitAt = localDateTime(s.sessionDate, closing);
    if (exitAt > new Date()) continue;
    const safeExit = exitAt > s.entryAt ? exitAt : s.entryAt;
    await db.update(t.attendanceSessions).set({ status: "auto_closed", exitAt: safeExit, durationMinutes: Math.round((safeExit.getTime() - s.entryAt.getTime()) / 60000), exitMethod: "auto", correctionNote: "Auto-closed at closing time" })
      .where(and(eq(t.attendanceSessions.id, s.id), eq(t.attendanceSessions.status, "open")));
    closed++;
  }
  return closed;
}

export async function attendanceList(db: TenantDb, opts: { from: string; to: string; studentId?: string; q?: string }) {
  const conds = [gte(t.attendanceSessions.sessionDate, opts.from), lte(t.attendanceSessions.sessionDate, opts.to)];
  if (opts.studentId) conds.push(eq(t.attendanceSessions.studentId, opts.studentId));
  if (opts.q) conds.push(sql`(${t.students.fullName} ilike ${"%" + opts.q + "%"} or ${t.students.studentCode} ilike ${"%" + opts.q + "%"})`);
  return db.select({ session: t.attendanceSessions, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode } })
    .from(t.attendanceSessions).innerJoin(t.students, eq(t.students.id, t.attendanceSessions.studentId))
    .where(and(...conds)).orderBy(desc(t.attendanceSessions.entryAt)).limit(2000);
}

export async function attendanceToday(db: TenantDb) {
  const d = today();
  const [s] = await db.select({
    present: sql<number>`count(*) filter (where status = 'open')::int`,
    visits: sql<number>`count(distinct student_id)::int`,
    late: sql<number>`count(*) filter (where is_late)::int`,
    avgMinutes: sql<number>`coalesce(avg(duration_minutes) filter (where duration_minutes is not null),0)::int`,
  }).from(t.attendanceSessions).where(eq(t.attendanceSessions.sessionDate, d));
  return s;
}

/** Active students without any visit in the last N days. */
export async function absentees(db: TenantDb, days = 3) {
  const r = await db.execute<{ id: string; full_name: string; student_code: string; mobile: string; last_visit: string | null }>(sql`
    select s.id, s.full_name, s.student_code, s.mobile, (select max(session_date)::text from attendance_sessions a where a.student_id = s.id) as last_visit
    from students s
    where s.status = 'active'
      and exists (select 1 from memberships m where m.student_id = s.id and m.status = 'active' and m.end_date >= ${today()}::date)
      and not exists (select 1 from attendance_sessions a where a.student_id = s.id and a.session_date > ${today()}::date - ${days}::int)
    order by last_visit nulls first limit 300`);
  return r.rows;
}
