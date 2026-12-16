import "server-only";
import { cookies } from "next/headers";
import { and, eq, gt, ne } from "drizzle-orm";
import { controlDb, c } from "../db/control";
import { TenantDb, t } from "../db/tenant";
import { randomToken, sha256 } from "../crypto";
import { env } from "../env";

export const ADMIN_COOKIE = "g_admin";
export const staffCookie = (slug: string) => `g_staff_${slug}`;
export const studentCookie = (slug: string) => `g_stu_${slug}`;

const STAFF_TTL_H = 12;
const STUDENT_TTL_D = 30;
const ADMIN_TTL_H = 8;

async function setCookie(name: string, value: string, maxAgeSec: number) {
  (await cookies()).set(name, value, {
    httpOnly: true, secure: env().APP_URL.startsWith("https://"), sameSite: "lax", path: "/", maxAge: maxAgeSec,
  });
}

export async function readCookie(name: string) {
  return (await cookies()).get(name)?.value ?? null;
}

export async function clearCookie(name: string) {
  (await cookies()).delete(name);
}

// ---------------------------------------------------------------- platform admins
export async function createAdminSession(adminId: string, ip: string, ua: string | null) {
  const token = randomToken();
  await controlDb().insert(c.platformSessions).values({
    adminId, tokenHash: sha256(token), ip, userAgent: ua, expiresAt: new Date(Date.now() + ADMIN_TTL_H * 3600e3),
  });
  await setCookie(ADMIN_COOKIE, token, ADMIN_TTL_H * 3600);
}

export async function loadAdminFromCookie() {
  const token = await readCookie(ADMIN_COOKIE);
  if (!token) return null;
  const rows = await controlDb().select({ admin: c.platformAdmins, session: c.platformSessions })
    .from(c.platformSessions)
    .innerJoin(c.platformAdmins, eq(c.platformAdmins.id, c.platformSessions.adminId))
    .where(and(eq(c.platformSessions.tokenHash, sha256(token)), gt(c.platformSessions.expiresAt, new Date())))
    .limit(1);
  const r = rows[0];
  if (!r || !r.admin.isActive) return null;
  return { ...r.admin, sessionId: r.session.id };
}

export async function destroyAdminSession() {
  const token = await readCookie(ADMIN_COOKIE);
  if (token) await controlDb().delete(c.platformSessions).where(eq(c.platformSessions.tokenHash, sha256(token)));
  await clearCookie(ADMIN_COOKIE);
}

// ---------------------------------------------------------------- tenant (staff / student)
/**
 * Tenant sessions are stored INSIDE the tenant's own database. A token issued by library A
 * does not exist in library B's database, so it can never authenticate against B.
 */
export async function createTenantSession(db: TenantDb, slug: string, userType: "staff" | "student", userId: string, ip: string, ua: string | null, supportGrantId?: string) {
  const token = randomToken();
  const ttlSec = userType === "staff" ? STAFF_TTL_H * 3600 : STUDENT_TTL_D * 86400;
  await db.insert(t.sessions).values({
    userType, userId, tokenHash: sha256(token), ip, userAgent: ua, expiresAt: new Date(Date.now() + ttlSec * 1000), supportGrantId,
  });
  await setCookie(userType === "staff" ? staffCookie(slug) : studentCookie(slug), token, ttlSec);
}

export async function loadTenantSession(db: TenantDb, slug: string, userType: "staff" | "student") {
  const token = await readCookie(userType === "staff" ? staffCookie(slug) : studentCookie(slug));
  if (!token) return null;
  const [s] = await db.select().from(t.sessions)
    .where(and(eq(t.sessions.tokenHash, sha256(token)), eq(t.sessions.userType, userType), gt(t.sessions.expiresAt, new Date())))
    .limit(1);
  return s ?? null;
}

export async function destroyTenantSession(db: TenantDb, slug: string, userType: "staff" | "student") {
  const name = userType === "staff" ? staffCookie(slug) : studentCookie(slug);
  const token = await readCookie(name);
  if (token) await db.delete(t.sessions).where(eq(t.sessions.tokenHash, sha256(token)));
  await clearCookie(name);
}

export async function revokeAllSessions(db: TenantDb, userType: "staff" | "student", userId: string) {
  await db.delete(t.sessions).where(and(eq(t.sessions.userType, userType), eq(t.sessions.userId, userId)));
}

/** Revoke every session of a user except the one making this request (after a password change). */
export async function revokeOtherSessions(db: TenantDb, slug: string, userType: "staff" | "student", userId: string) {
  const token = await readCookie(userType === "staff" ? staffCookie(slug) : studentCookie(slug));
  const keep = token ? sha256(token) : "";
  await db.delete(t.sessions).where(and(eq(t.sessions.userType, userType), eq(t.sessions.userId, userId), ne(t.sessions.tokenHash, keep)));
}
