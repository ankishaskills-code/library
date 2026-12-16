import "server-only";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { controlDb, c } from "../db/control";
import { provisionTenant } from "../db/provision";
import { getTenantById } from "../db/tenant";
import { shortCode } from "../crypto";
import { env } from "../env";
import { badRequest, conflict, notFound } from "../http";
import { passwordSchema } from "../auth/password";
import { platformAudit } from "./audit";
import { invalidateTenantCache } from "../auth/context";
import { BILLING_CYCLES, BillingCycle } from "@/lib/features";

export const registrationSchema = z.object({
  libraryName: z.string().trim().min(3).max(120),
  ownerName: z.string().trim().min(2).max(100),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Enter a valid 10-digit Indian mobile number"),
  email: z.string().trim().toLowerCase().email(),
  password: passwordSchema,
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  pinCode: z.string().trim().regex(/^\d{6}$/, "PIN code must be 6 digits"),
  seatCount: z.coerce.number().int().min(1).max(2000),
  openingTime: z.string().regex(/^\d{2}:\d{2}$/),
  closingTime: z.string().regex(/^\d{2}:\d{2}$/),
  workingDays: z.array(z.coerce.number().int().min(0).max(6)).min(1),
  gstNumber: z.string().trim().toUpperCase().regex(/^[0-9A-Z]{15}$/, "GSTIN must be 15 characters").optional().or(z.literal("")),
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9-]{2,38}$/, "3-39 chars: lowercase letters, numbers, hyphens").optional().or(z.literal("")),
  logoUrl: z.string().optional().nullable(),
  coverUrl: z.string().optional().nullable(),
});
export type RegistrationInput = z.infer<typeof registrationSchema>;

const RESERVED = new Set(["admin", "api", "app", "www", "login", "register", "static", "public", "support", "help", "root", "system"]);

export function slugify(s: string) {
  return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "library";
}

async function uniqueSlug(base: string) {
  let slug = base.length < 3 ? `${base}-lib` : base;
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? slug : `${slug}-${shortCode(3).toLowerCase()}`;
    if (RESERVED.has(candidate)) continue;
    const [ex] = await controlDb().select({ id: c.tenants.id }).from(c.tenants).where(eq(c.tenants.slug, candidate));
    if (!ex) return candidate;
  }
  slug = `${slug}-${Date.now().toString(36)}`;
  return slug;
}

export async function getGlobalSetting<T>(key: string, fallback: T): Promise<T> {
  const [r] = await controlDb().select().from(c.globalSettings).where(eq(c.globalSettings.key, key));
  return (r?.value as T) ?? fallback;
}
export async function setGlobalSetting(key: string, value: unknown) {
  await controlDb().insert(c.globalSettings).values({ key, value: value as never })
    .onConflictDoUpdate({ target: c.globalSettings.key, set: { value: value as never, updatedAt: new Date() } });
}

export interface PlatformConfig {
  autoApproveRegistrations: boolean;
  defaultPlanCode: string;
  platformName: string;
  supportEmail: string;
  supportPhone: string;
  allowPublicRegistration: boolean;
}
export const DEFAULT_PLATFORM_CONFIG: PlatformConfig = {
  autoApproveRegistrations: true, defaultPlanCode: "professional", platformName: "Granth",
  supportEmail: "support@example.com", supportPhone: "", allowPublicRegistration: true,
};
export const getPlatformConfig = async () => ({ ...DEFAULT_PLATFORM_CONFIG, ...(await getGlobalSetting<Partial<PlatformConfig>>("platform", {})) });

/**
 * Registers a library:
 *  1. tenant record  2. provision isolated DB  3. migrations  4. owner account
 *  5. default settings  6. unique Library ID  7. login URL  8. trial subscription
 */
export async function registerLibrary(input: RegistrationInput, opts: { by?: { id: string; ip?: string }; ip?: string; forceApprove?: boolean } = {}) {
  const data = registrationSchema.parse(input);
  const cfg = await getPlatformConfig();
  const cdb = controlDb();

  const [dupe] = await cdb.select({ id: c.tenants.id }).from(c.tenants)
    .where(and(eq(c.tenants.email, data.email), ne(c.tenants.status, "rejected")));
  if (dupe) throw conflict("A library is already registered with this email");

  if (data.slug && (RESERVED.has(data.slug))) throw badRequest("That URL is reserved");
  if (data.slug) {
    const [ex] = await cdb.select({ id: c.tenants.id }).from(c.tenants).where(eq(c.tenants.slug, data.slug));
    if (ex) throw conflict("That library URL is already taken");
  }
  const slug = data.slug || (await uniqueSlug(slugify(data.libraryName)));
  let libraryCode = `LIB-${shortCode(5)}`;
  for (let i = 0; i < 5; i++) {
    const [ex] = await cdb.select({ id: c.tenants.id }).from(c.tenants).where(eq(c.tenants.libraryCode, libraryCode));
    if (!ex) break;
    libraryCode = `LIB-${shortCode(6)}`;
  }
  const dbName = `${env().TENANT_DB_PREFIX}${slug.replace(/-/g, "_")}_${shortCode(4).toLowerCase()}`.slice(0, 55);
  const approve = opts.forceApprove || cfg.autoApproveRegistrations;

  const [tenant] = await cdb.insert(c.tenants).values({
    libraryCode, slug, name: data.libraryName, ownerName: data.ownerName, mobile: data.mobile, email: data.email,
    address: data.address, city: data.city, state: data.state, pinCode: data.pinCode, logoUrl: data.logoUrl ?? null,
    coverUrl: data.coverUrl ?? null, seatCount: data.seatCount, openingTime: data.openingTime, closingTime: data.closingTime,
    workingDays: data.workingDays, gstNumber: data.gstNumber || null, status: approve ? "active" : "pending",
    approvedAt: approve ? new Date() : null, dbName,
  }).returning();

  // trial subscription on the default plan
  const [plan] = await cdb.select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.code, cfg.defaultPlanCode));
  const fallbackPlan = plan ?? (await cdb.select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.isActive, true)).orderBy(asc(c.subscriptionPlans.sortOrder)).limit(1))[0];
  if (fallbackPlan) {
    const now = new Date();
    await cdb.insert(c.subscriptions).values({
      tenantId: tenant.id, planId: fallbackPlan.id, cycle: "trial", status: "trial", startsAt: now,
      endsAt: new Date(now.getTime() + Math.max(fallbackPlan.trialDays, 1) * 86400e3), amount: "0",
    });
  }

  await platformAudit(opts.by ?? { ip: opts.ip }, opts.by ? "tenant.created_by_admin" : "tenant.registered", { tenantId: tenant.id, entity: "tenant", entityId: tenant.id, data: { slug, libraryCode } });

  await provisionTenant(tenant.id, { name: data.ownerName, mobile: data.mobile, email: data.email, password: data.password });
  return { tenant: (await getTenantById(tenant.id))!, loginUrl: `/l/${slug}/login` };
}

export async function setTenantStatus(tenantId: string, status: "active" | "suspended" | "rejected", reason: string | null, by: { id: string; ip?: string }) {
  const tenant = await getTenantById(tenantId);
  if (!tenant) throw notFound();
  await controlDb().update(c.tenants).set({
    status, statusReason: reason, approvedAt: status === "active" && !tenant.approvedAt ? new Date() : tenant.approvedAt,
  }).where(eq(c.tenants.id, tenantId));
  invalidateTenantCache(tenant.slug);
  await platformAudit(by, `tenant.${status}`, { tenantId, entity: "tenant", entityId: tenantId, data: { reason, from: tenant.status } });
}

/** Assign / change a subscription (upgrade, downgrade, extension). Previous current subscription is closed. */
export async function assignSubscription(tenantId: string, input: { planId: string; cycle: BillingCycle | "trial"; startsAt?: Date; endsAt?: Date; amount?: number; notes?: string; paymentMode?: string; paymentRef?: string }, by: { id: string; ip?: string }) {
  const cdb = controlDb();
  const [plan] = await cdb.select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.id, input.planId));
  if (!plan) throw notFound("Plan not found");
  const tenant = await getTenantById(tenantId);
  if (!tenant) throw notFound();
  const startsAt = input.startsAt ?? new Date();
  const days = input.cycle === "trial" ? plan.trialDays : BILLING_CYCLES[input.cycle];
  const endsAt = input.endsAt ?? new Date(startsAt.getTime() + days * 86400e3);
  const amount = input.amount ?? (input.cycle === "trial" ? 0 : Number(plan.prices[input.cycle] ?? 0));
  const sub = await cdb.transaction(async (tx) => {
    await tx.update(c.subscriptions).set({ isCurrent: false }).where(eq(c.subscriptions.tenantId, tenantId));
    const [s] = await tx.insert(c.subscriptions).values({
      tenantId, planId: plan.id, cycle: input.cycle, status: input.cycle === "trial" ? "trial" : "active", startsAt, endsAt,
      amount: String(amount), notes: input.notes, isCurrent: true,
    }).returning();
    if (amount > 0 && input.paymentMode) {
      await tx.insert(c.subscriptionPayments).values({
        tenantId, subscriptionId: s.id, txnId: `SUB-${Date.now().toString(36).toUpperCase()}-${shortCode(4)}`, amount: String(amount),
        mode: input.paymentMode, reference: input.paymentRef, recordedBy: by.id,
      });
    }
    return s;
  });
  invalidateTenantCache(tenant.slug);
  await platformAudit(by, "subscription.assigned", { tenantId, entity: "subscription", entityId: sub.id, data: { plan: plan.code, cycle: input.cycle, endsAt, amount } });
  return sub;
}

export async function platformOverview() {
  const cdb = controlDb();
  const [counts] = await cdb.select({
    total: sql<number>`count(*)::int`,
    active: sql<number>`count(*) filter (where status = 'active')::int`,
    pending: sql<number>`count(*) filter (where status = 'pending')::int`,
    suspended: sql<number>`count(*) filter (where status in ('suspended','rejected'))::int`,
    newThisMonth: sql<number>`count(*) filter (where created_at >= date_trunc('month', now()))::int`,
    failedDbs: sql<number>`count(*) filter (where provision_status = 'failed')::int`,
  }).from(c.tenants);
  const [stats] = await cdb.select({
    students: sql<number>`coalesce(sum(students),0)::int`, activeStudents: sql<number>`coalesce(sum(active_students),0)::int`,
    staff: sql<number>`coalesce(sum(staff),0)::int`, attendanceToday: sql<number>`coalesce(sum(today_attendance),0)::int`,
  }).from(c.tenantStats);
  const [rev] = await cdb.select({
    total: sql<string>`coalesce(sum(amount),0)::text`,
    thisMonth: sql<string>`coalesce(sum(amount) filter (where paid_at >= date_trunc('month', now())),0)::text`,
  }).from(c.subscriptionPayments).where(eq(c.subscriptionPayments.status, "success"));
  // MRR = current paid subscriptions normalised to 30 days
  const [mrr] = await cdb.select({
    mrr: sql<string>`coalesce(sum(case cycle when 'monthly' then amount when 'quarterly' then amount/3 when 'half_yearly' then amount/6 when 'yearly' then amount/12 else 0 end),0)::text`,
  }).from(c.subscriptions).where(and(eq(c.subscriptions.isCurrent, true), eq(c.subscriptions.status, "active"), sql`ends_at > now()`));
  const expiring = await cdb.select({ tenant: c.tenants, sub: c.subscriptions, plan: c.subscriptionPlans })
    .from(c.subscriptions).innerJoin(c.tenants, eq(c.tenants.id, c.subscriptions.tenantId))
    .innerJoin(c.subscriptionPlans, eq(c.subscriptionPlans.id, c.subscriptions.planId))
    .where(and(eq(c.subscriptions.isCurrent, true), sql`${c.subscriptions.endsAt} < now() + interval '7 days'`))
    .orderBy(asc(c.subscriptions.endsAt)).limit(10);
  const monthly = await cdb.execute<{ month: string; revenue: string; signups: number }>(sql`
    with months as (select generate_series(date_trunc('month', now()) - interval '5 months', date_trunc('month', now()), interval '1 month') m)
    select to_char(m, 'Mon YY') as month,
      (select coalesce(sum(amount),0) from subscription_payments p where date_trunc('month', p.paid_at) = m and p.status='success')::text as revenue,
      (select count(*) from tenants t where date_trunc('month', t.created_at) = m)::int as signups
    from months order by m`);
  return { counts, stats, revenue: rev, mrr: Number(mrr?.mrr ?? 0), expiring, monthly: monthly.rows };
}

export async function listTenants(filter: { status?: string; q?: string } = {}) {
  const cdb = controlDb();
  const conds = [];
  if (filter.status) conds.push(eq(c.tenants.status, filter.status));
  if (filter.q) conds.push(sql`(${c.tenants.name} ilike ${"%" + filter.q + "%"} or ${c.tenants.city} ilike ${"%" + filter.q + "%"} or ${c.tenants.libraryCode} ilike ${"%" + filter.q + "%"})`);
  return cdb.select({ tenant: c.tenants, stats: c.tenantStats, sub: c.subscriptions, plan: c.subscriptionPlans })
    .from(c.tenants)
    .leftJoin(c.tenantStats, eq(c.tenantStats.tenantId, c.tenants.id))
    .leftJoin(c.subscriptions, and(eq(c.subscriptions.tenantId, c.tenants.id), eq(c.subscriptions.isCurrent, true)))
    .leftJoin(c.subscriptionPlans, eq(c.subscriptionPlans.id, c.subscriptions.planId))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(c.tenants.createdAt)).limit(500);
}
