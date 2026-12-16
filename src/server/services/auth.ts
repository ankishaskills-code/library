import "server-only";
import crypto from "node:crypto";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { controlDb, c } from "../db/control";
import { t } from "../db/tenant";
import { ApiError, badRequest, notFound, unauthorized } from "../http";
import { dummyVerify, hashPassword, passwordSchema, verifyPassword } from "../auth/password";
import { createAdminSession, createTenantSession, revokeOtherSessions } from "../auth/session";
import { rateLimit } from "../rate-limit";
import { sha256 } from "../crypto";
import { resolveTenant, type StaffContext, type TenantContext } from "../auth/context";
import { audit, platformAudit, studentAudit } from "./audit";
import { sendSms, sendWhatsApp, sendEmail } from "../adapters/messaging";
import { render } from "./notify";
import { env } from "../env";

export const loginSchema = z.object({ identifier: z.string().trim().min(3).max(120), password: z.string().min(1).max(200) });

export async function adminLogin(input: unknown, ip: string, ua: string | null) {
  const d = loginSchema.parse(input);
  rateLimit(`admin-login:${ip}`, 10, 15 * 60e3);
  rateLimit(`admin-login:${d.identifier.toLowerCase()}`, 8, 15 * 60e3);
  const [a] = await controlDb().select().from(c.platformAdmins).where(eq(c.platformAdmins.email, d.identifier.toLowerCase()));
  if (!a || !a.isActive) { await dummyVerify(d.password); throw unauthorized("Invalid email or password"); }
  if (!(await verifyPassword(d.password, a.passwordHash))) {
    await platformAudit({ ip }, "admin.login_failed", { data: { email: a.email } });
    throw unauthorized("Invalid email or password");
  }
  await controlDb().update(c.platformAdmins).set({ lastLoginAt: new Date() }).where(eq(c.platformAdmins.id, a.id));
  await createAdminSession(a.id, ip, ua);
  await platformAudit({ id: a.id, ip }, "admin.login");
  return { ok: true };
}

export async function staffLogin(slug: string, input: unknown, ip: string, ua: string | null) {
  const d = loginSchema.parse(input);
  rateLimit(`staff-login:${ip}`, 20, 15 * 60e3);
  rateLimit(`staff-login:${slug}:${d.identifier.toLowerCase()}`, 8, 15 * 60e3);
  const ctx = await resolveTenant(slug);
  const id = d.identifier.toLowerCase();
  const [s] = await ctx.db.select().from(t.staff).where(or(eq(t.staff.mobile, id), eq(t.staff.email, id))).limit(1);
  if (!s || !s.isActive) { await dummyVerify(d.password); throw unauthorized("Invalid mobile/email or password"); }
  if (!(await verifyPassword(d.password, s.passwordHash))) {
    await audit({ db: ctx.db, ip }, "staff.login_failed", "staff", s.id);
    throw unauthorized("Invalid mobile/email or password");
  }
  await ctx.db.update(t.staff).set({ lastLoginAt: new Date() }).where(eq(t.staff.id, s.id));
  await createTenantSession(ctx.db, ctx.tenant.slug, "staff", s.id, ip, ua);
  await audit({ db: ctx.db, ip, staff: s }, "staff.login", "staff", s.id);
  return { ok: true, redirect: `/l/${ctx.tenant.slug}/dashboard` };
}

async function findStudentsByIdentifier(ctx: TenantContext, identifier: string) {
  const id = identifier.trim();
  return ctx.db.select().from(t.students)
    .where(and(or(eq(t.students.mobile, id), eq(sql`upper(${t.students.studentCode})`, id.toUpperCase())), sql`${t.students.status} in ('active','pending')`))
    .orderBy(desc(t.students.createdAt));
}

export async function studentPasswordLogin(slug: string, input: unknown, ip: string, ua: string | null) {
  const d = loginSchema.parse(input);
  rateLimit(`stu-login:${ip}`, 20, 15 * 60e3);
  rateLimit(`stu-login:${slug}:${d.identifier}`, 8, 15 * 60e3);
  const ctx = await resolveTenant(slug);
  const matches = await findStudentsByIdentifier(ctx, d.identifier);
  for (const s of matches) {
    if (s.passwordHash && (await verifyPassword(d.password, s.passwordHash))) {
      await createTenantSession(ctx.db, ctx.tenant.slug, "student", s.id, ip, ua);
      await studentAudit(ctx.db, s.id, "student.login", { method: "password" }, ip);
      return { ok: true, redirect: `/l/${ctx.tenant.slug}/student` };
    }
  }
  if (!matches.length) await dummyVerify(d.password);
  throw unauthorized("Invalid credentials. If you have not set a password yet, log in with OTP.");
}

const otpHash = (slug: string, mobile: string, code: string) => sha256(`${env().SESSION_SECRET}:${slug}:${mobile}:${code}`);

export async function requestStudentOtp(slug: string, input: unknown, ip: string) {
  const { mobile } = z.object({ mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter your 10-digit registered mobile number") }).parse(input);
  rateLimit(`otp-ip:${ip}`, 10, 60 * 60e3);
  rateLimit(`otp:${slug}:${mobile}`, 3, 10 * 60e3);
  const ctx = await resolveTenant(slug);
  if (!ctx.settings.studentPortal.otpLogin) throw badRequest("OTP login is disabled by the library");
  const [student] = await ctx.db.select().from(t.students).where(and(eq(t.students.mobile, mobile), sql`${t.students.status} in ('active','pending')`)).limit(1);
  // Respond identically whether or not the number exists (prevents enumeration)
  if (!student) return { ok: true, message: "If this number is registered, an OTP has been sent." };
  const code = String(crypto.randomInt(100000, 1000000));
  await ctx.db.insert(t.otpCodes).values({ mobile, codeHash: otpHash(ctx.tenant.slug, mobile, code), expiresAt: new Date(Date.now() + 10 * 60e3) });
  const [tpl] = await ctx.db.select().from(t.notificationTemplates).where(and(eq(t.notificationTemplates.event, "otp"), eq(t.notificationTemplates.channel, "sms")));
  const text = render(tpl?.body ?? "{{otp}} is your OTP for {{library_name}}", { otp: code, library_name: ctx.tenant.name });
  const sms = await sendSms(mobile, text, { templateId: tpl?.providerTemplateId || env().MSG91_OTP_TEMPLATE_ID, vars: { otp: code } });
  if (!sms.ok) {
    const wa = await sendWhatsApp(student.whatsapp || mobile, text);
    if (!wa.ok && student.email) await sendEmail(student.email, `Your OTP for ${ctx.tenant.name}`, text);
  }
  const devHint = env().NODE_ENV !== "production" && (env().SMS_PROVIDER === "console") ? { devOtp: code } : {};
  return { ok: true, message: "If this number is registered, an OTP has been sent.", ...devHint };
}

export async function verifyStudentOtp(slug: string, input: unknown, ip: string, ua: string | null) {
  const d = z.object({ mobile: z.string().trim().regex(/^\d{10}$/), code: z.string().trim().regex(/^\d{6}$/, "Enter the 6-digit OTP"), studentCode: z.string().optional() }).parse(input);
  rateLimit(`otp-verify:${slug}:${d.mobile}`, 10, 10 * 60e3);
  const ctx = await resolveTenant(slug);
  const [otp] = await ctx.db.select().from(t.otpCodes)
    .where(and(eq(t.otpCodes.mobile, d.mobile), isNull(t.otpCodes.consumedAt), gt(t.otpCodes.expiresAt, new Date())))
    .orderBy(desc(t.otpCodes.createdAt)).limit(1);
  if (!otp) throw unauthorized("OTP expired. Request a new one.");
  if (otp.attempts >= 5) throw new ApiError(429, "Too many wrong attempts. Request a new OTP.");
  if (otp.codeHash !== otpHash(ctx.tenant.slug, d.mobile, d.code)) {
    await ctx.db.update(t.otpCodes).set({ attempts: otp.attempts + 1 }).where(eq(t.otpCodes.id, otp.id));
    throw unauthorized("Incorrect OTP");
  }
  const students = await findStudentsByIdentifier(ctx, d.mobile);
  if (!students.length) throw unauthorized("No active student found for this number");
  // multiple students may share a guardian's phone → ask which one
  let student = students[0];
  if (students.length > 1) {
    if (!d.studentCode) return { ok: false, choose: students.map((s) => ({ studentCode: s.studentCode, fullName: s.fullName })) };
    const pick = students.find((s) => s.studentCode === d.studentCode);
    if (!pick) throw badRequest("Invalid selection");
    student = pick;
  }
  await ctx.db.update(t.otpCodes).set({ consumedAt: new Date() }).where(eq(t.otpCodes.id, otp.id));
  await createTenantSession(ctx.db, ctx.tenant.slug, "student", student.id, ip, ua);
  await studentAudit(ctx.db, student.id, "student.login", { method: "otp" }, ip);
  return { ok: true, redirect: `/l/${ctx.tenant.slug}/student` };
}

export async function setStudentPassword(ctx: TenantContext & { student: { id: string; passwordHash: string | null } }, input: unknown) {
  const d = z.object({ currentPassword: z.string().optional(), newPassword: passwordSchema }).parse(input);
  if (ctx.student.passwordHash && !(d.currentPassword && (await verifyPassword(d.currentPassword, ctx.student.passwordHash)))) throw unauthorized("Current password is incorrect");
  await ctx.db.update(t.students).set({ passwordHash: await hashPassword(d.newPassword) }).where(eq(t.students.id, ctx.student.id));
  await revokeOtherSessions(ctx.db, ctx.tenant.slug, "student", ctx.student.id);
  await studentAudit(ctx.db, ctx.student.id, "student.password_changed");
}

/** Staff sets/resets a student's portal password (e.g. when SMS OTP is not configured). Logs the student out everywhere. */
export async function staffSetStudentPassword(ctx: StaffContext, studentId: string, input: unknown) {
  const d = z.object({ newPassword: passwordSchema }).parse(input);
  const [row] = await ctx.db.update(t.students).set({ passwordHash: await hashPassword(d.newPassword) }).where(eq(t.students.id, studentId)).returning({ id: t.students.id });
  if (!row) throw notFound();
  await revokeOtherSessions(ctx.db, ctx.tenant.slug, "student", studentId);
  await audit(ctx, "student.portal_password_set", "student", studentId);
}

export async function changeStaffPassword(ctx: TenantContext & { staff: { id: string; passwordHash: string } }, input: unknown) {
  const d = z.object({ currentPassword: z.string(), newPassword: passwordSchema }).parse(input);
  if (!(await verifyPassword(d.currentPassword, ctx.staff.passwordHash))) throw unauthorized("Current password is incorrect");
  await ctx.db.update(t.staff).set({ passwordHash: await hashPassword(d.newPassword) }).where(eq(t.staff.id, ctx.staff.id));
  await revokeOtherSessions(ctx.db, ctx.tenant.slug, "staff", ctx.staff.id);
}
