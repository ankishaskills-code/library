import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { controlDb, c } from "../db/control";
import { getTenantBySlug, tenantDbFor, TenantDb, TenantRecord, t } from "../db/tenant";
import { forbidden, notFound, paymentRequired, unauthorized, ApiError } from "../http";
import { loadAdminFromCookie, loadTenantSession } from "./session";
import type { Permission } from "@/lib/permissions";
import type { Feature } from "@/lib/features";
import { getSettings } from "../services/settings";
import type { LibrarySettings } from "../db/tenant-defaults";

export interface SubscriptionInfo {
  status: "trial" | "active" | "expired" | "none";
  planCode: string | null;
  planName: string | null;
  endsAt: Date | null;
  features: Feature[];
  limits: { maxStudents: number; maxStaff: number; maxBranches: number; maxMembershipPlans: number };
}

export interface TenantContext {
  tenant: TenantRecord;
  db: TenantDb;
  sub: SubscriptionInfo;
  settings: LibrarySettings;
}

// short-lived cache: tenant routing record + subscription (status changes propagate within 10s)
const g = globalThis as unknown as { __tenantCache?: Map<string, { at: number; tenant: TenantRecord; sub: SubscriptionInfo }> };
const cache = (g.__tenantCache ??= new Map());
const TTL = 10_000;
export function invalidateTenantCache(slug?: string) { if (slug) cache.delete(slug); else cache.clear(); }

export async function loadSubscription(tenantId: string): Promise<SubscriptionInfo> {
  const [row] = await controlDb().select({ s: c.subscriptions, p: c.subscriptionPlans })
    .from(c.subscriptions).innerJoin(c.subscriptionPlans, eq(c.subscriptionPlans.id, c.subscriptions.planId))
    .where(and(eq(c.subscriptions.tenantId, tenantId), eq(c.subscriptions.isCurrent, true)))
    .orderBy(desc(c.subscriptions.endsAt)).limit(1);
  if (!row) return { status: "none", planCode: null, planName: null, endsAt: null, features: [], limits: { maxStudents: 0, maxStaff: 0, maxBranches: 0, maxMembershipPlans: 0 } };
  const graceMs = Math.max(0, Number(process.env.SUBSCRIPTION_GRACE_DAYS || 3)) * 86400e3;
  const expired = row.s.endsAt.getTime() + graceMs < Date.now() || row.s.status === "expired" || row.s.status === "cancelled";
  return {
    status: expired ? "expired" : (row.s.status as "trial" | "active"),
    planCode: row.p.code, planName: row.p.name, endsAt: row.s.endsAt,
    features: row.p.features as Feature[],
    limits: { maxStudents: row.p.maxStudents, maxStaff: row.p.maxStaff, maxBranches: row.p.maxBranches, maxMembershipPlans: row.p.maxMembershipPlans },
  };
}

/**
 * Resolve the tenant for a request. EVERY tenant API/page goes through here before touching tenant data.
 * Throws for unknown, unapproved, suspended or unprovisioned libraries.
 */
export async function resolveTenant(slug: string): Promise<TenantContext> {
  const key = slug.toLowerCase();
  if (!/^[a-z0-9-]{3,40}$/.test(key)) throw notFound("Library not found");
  let entry = cache.get(key);
  if (!entry || Date.now() - entry.at > TTL) {
    const tenant = await getTenantBySlug(key);
    if (!tenant) throw notFound("Library not found");
    entry = { at: Date.now(), tenant, sub: await loadSubscription(tenant.id) };
    cache.set(key, entry);
  }
  const { tenant, sub } = entry;
  if (tenant.status === "pending") throw new ApiError(403, "This library is awaiting approval.", "tenant_pending");
  if (tenant.status === "rejected") throw new ApiError(403, "This library registration was not approved.", "tenant_rejected");
  if (tenant.status === "suspended") throw new ApiError(403, "This library account is suspended. Contact support.", "tenant_suspended");
  if (tenant.provisionStatus !== "ready") throw new ApiError(503, "Library database is not ready yet.", "tenant_not_ready");
  const db = tenantDbFor(tenant);
  const settings = await getSettings(db);
  return { tenant, db, sub, settings };
}

export function hasFeature(ctx: TenantContext, f: Feature) {
  return ctx.sub.status !== "expired" && ctx.sub.status !== "none" && ctx.sub.features.includes(f);
}
export function requireFeature(ctx: TenantContext, f: Feature) {
  if (!hasFeature(ctx, f)) throw paymentRequired(`Your subscription plan does not include this feature. Upgrade to enable it.`);
}
/** Writes are blocked when the SaaS subscription has lapsed (data stays readable). */
export function requireWritable(ctx: TenantContext) {
  if (ctx.sub.status === "expired" || ctx.sub.status === "none") throw paymentRequired("Your subscription has expired. Renew it to make changes.");
}

export interface StaffContext extends TenantContext {
  staff: typeof t.staff.$inferSelect;
  role: typeof t.roles.$inferSelect;
  permissions: Set<string>;
  supportGrantId: string | null;
  ip: string;
}

async function requestIp() {
  const h = await headers();
  return (h.get("x-forwarded-for")?.split(",")[0] ?? h.get("x-real-ip") ?? "unknown").trim();
}

export async function getStaff(slug: string): Promise<StaffContext | null> {
  const ctx = await resolveTenant(slug);
  const session = await loadTenantSession(ctx.db, ctx.tenant.slug, "staff");
  if (!session) return null;
  const [row] = await ctx.db.select({ staff: t.staff, role: t.roles }).from(t.staff)
    .innerJoin(t.roles, eq(t.roles.id, t.staff.roleId)).where(eq(t.staff.id, session.userId)).limit(1);
  if (!row || !row.staff.isActive) return null;
  // support sessions are only valid while the owner-approved grant is live
  if (session.supportGrantId) {
    const [grant] = await controlDb().select().from(c.supportAccessGrants).where(eq(c.supportAccessGrants.id, session.supportGrantId));
    if (!grant || grant.status !== "approved" || !grant.expiresAt || grant.expiresAt < new Date()) return null;
  }
  const permissions = new Set<string>(row.staff.isOwner ? (await import("@/lib/permissions")).ALL_PERMISSIONS : row.role.permissions);
  if (session.supportGrantId) {
    // support access is read-only-ish: strip destructive/financial permissions
    for (const p of ["fees.refund", "fees.collect", "fees.manage", "staff.manage", "students.manage"]) permissions.delete(p);
  }
  return { ...ctx, staff: row.staff, role: row.role, permissions, supportGrantId: session.supportGrantId, ip: await requestIp() };
}

/** API guard: authenticated staff of THIS tenant with the given permission(s) (any-of). */
export async function requireStaff(slug: string, perm?: Permission | Permission[]): Promise<StaffContext> {
  const s = await getStaff(slug);
  if (!s) throw unauthorized();
  if (perm) {
    const list = Array.isArray(perm) ? perm : [perm];
    if (!list.some((p) => s.permissions.has(p))) throw forbidden();
  }
  return s;
}

export const can = (s: StaffContext, p: Permission) => s.permissions.has(p);

/** Page guard: redirects to login rather than throwing. */
export async function staffPage(slug: string, perm?: Permission | Permission[]): Promise<StaffContext> {
  let s: StaffContext | null;
  try { s = await getStaff(slug); } catch (e) {
    if (e instanceof ApiError) redirect(`/l/${slug}/login?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  if (!s) redirect(`/l/${slug}/login`);
  if (perm) {
    const list = Array.isArray(perm) ? perm : [perm];
    if (!list.some((p) => s!.permissions.has(p))) redirect(`/l/${slug}/dashboard?denied=1`);
  }
  return s;
}

export interface StudentContext extends TenantContext {
  student: typeof t.students.$inferSelect;
  ip: string;
}

export async function getStudent(slug: string): Promise<StudentContext | null> {
  const ctx = await resolveTenant(slug);
  const session = await loadTenantSession(ctx.db, ctx.tenant.slug, "student");
  if (!session) return null;
  const [student] = await ctx.db.select().from(t.students).where(eq(t.students.id, session.userId)).limit(1);
  if (!student || student.status === "left" || student.status === "inactive") return null;
  return { ...ctx, student, ip: await requestIp() };
}

export async function requireStudent(slug: string): Promise<StudentContext> {
  const s = await getStudent(slug);
  if (!s) throw unauthorized();
  return s;
}

export async function studentPage(slug: string): Promise<StudentContext> {
  let s: StudentContext | null;
  try { s = await getStudent(slug); } catch (e) {
    if (e instanceof ApiError) redirect(`/l/${slug}/student/login?error=${encodeURIComponent(e.message)}`);
    throw e;
  }
  if (!s) redirect(`/l/${slug}/student/login`);
  return s;
}

// ---------------------------------------------------------------- platform admin
export type AdminUser = NonNullable<Awaited<ReturnType<typeof loadAdminFromCookie>>>;
export async function requireAdmin(roles: string[] = ["super_admin"]): Promise<AdminUser & { ip: string }> {
  const a = await loadAdminFromCookie();
  if (!a) throw unauthorized();
  if (!roles.includes(a.role)) throw forbidden();
  return { ...a, ip: await requestIp() };
}
export async function adminPage(roles: string[] = ["super_admin", "support", "content_reviewer"]) {
  const a = await loadAdminFromCookie();
  if (!a) redirect("/admin/login");
  if (!roles.includes(a.role)) redirect("/admin?denied=1");
  return a;
}
