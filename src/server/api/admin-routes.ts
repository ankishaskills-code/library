import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { Router, RouteCtx, UUID } from "./router";
import { controlDb, c as cs } from "../db/control";
import { getTenantById, tenantDbFor, t } from "../db/tenant";
import { badRequest, clientIp, forbidden, notFound, parseBody, pickProvided } from "../http";
import { requireAdmin, invalidateTenantCache, type AdminUser } from "../auth/context";
import { destroyAdminSession, createTenantSession } from "../auth/session";
import { hashPassword, passwordSchema } from "../auth/password";
import { adminLogin } from "../services/auth";
import { platformAudit } from "../services/audit";
import { registerLibrary, setTenantStatus, assignSubscription, setGlobalSetting, getPlatformConfig } from "../services/tenants";
import { provisionTenant, migrateTenant, tenantDbHealth } from "../db/provision";
import { collectNews, enrichArticles, generateDailyQuiz, buildWeeklyQuiz, NEWS_CATEGORIES } from "../services/news";
import { ALL_FEATURES } from "@/lib/features";
import { JOBS } from "@/worker/jobs";
import { today } from "@/lib/time";

const r = new Router();
type A = AdminUser & { ip: string };
const admin = (roles: string[], fn: (a: A, c: RouteCtx) => Promise<unknown>) => async (c: RouteCtx) => fn(await requireAdmin(roles), c);
const SA = ["super_admin"], CONTENT = ["super_admin", "content_reviewer"], SUPPORT = ["super_admin", "support"];
const id = (c: RouteCtx, k = "id") => { const v = c.params[k]; if (!UUID.test(v)) throw notFound(); return v; };

r.post("auth/login", async (c) => adminLogin(await c.req.json(), clientIp(c.req), c.req.headers.get("user-agent")));
r.post("auth/logout", async () => { await destroyAdminSession(); return { ok: true }; });

// ------------------------------------------------------------------ tenants
r.post("tenants", admin(SA, async (a, c) => {
  const out = await registerLibrary(await c.req.json(), { by: a, forceApprove: true });
  return { id: out.tenant.id, slug: out.tenant.slug, libraryCode: out.tenant.libraryCode, loginUrl: out.loginUrl };
}));
r.post("tenants/:id/status", admin(SA, async (a, c) => {
  const d = await parseBody(c.req, z.object({ status: z.enum(["active", "suspended", "rejected"]), reason: z.string().max(300).optional().nullable() }));
  await setTenantStatus(id(c), d.status, d.reason ?? null, a);
  return { ok: true };
}));
r.post("tenants/:id/subscription", admin(SA, async (a, c) => {
  const d = await parseBody(c.req, z.object({ planId: z.string().uuid(), cycle: z.enum(["trial", "monthly", "quarterly", "half_yearly", "yearly"]), endsAt: z.string().optional().nullable(), amount: z.coerce.number().min(0).optional().nullable(), paymentMode: z.string().optional().nullable(), paymentRef: z.string().optional().nullable(), notes: z.string().max(300).optional().nullable() }));
  return assignSubscription(id(c), { planId: d.planId, cycle: d.cycle, endsAt: d.endsAt ? new Date(`${d.endsAt}T23:59:59+05:30`) : undefined, amount: d.amount ?? undefined, paymentMode: d.paymentMode || undefined, paymentRef: d.paymentRef || undefined, notes: d.notes || undefined }, a);
}));
r.post("tenants/:id/migrate", admin(SA, async (a, c) => {
  const tenant = await getTenantById(id(c));
  if (!tenant) throw notFound();
  await migrateTenant(tenant);
  await platformAudit(a, "tenant.migrated", { tenantId: tenant.id });
  return { ok: true };
}));
r.post("tenants/:id/reprovision", admin(SA, async (a, c) => {
  const tenant = await getTenantById(id(c));
  if (!tenant) throw notFound();
  if (tenant.provisionStatus === "ready") throw badRequest("Database already provisioned");
  const { ownerPassword } = await parseBody(c.req, z.object({ ownerPassword: passwordSchema }));
  await provisionTenant(tenant.id, { name: tenant.ownerName, mobile: tenant.mobile, email: tenant.email, password: ownerPassword });
  await platformAudit(a, "tenant.reprovisioned", { tenantId: tenant.id });
  return { ok: true };
}));
r.get("tenants/:id/health", admin([...SA, "support"], async (_a, c) => {
  const tenant = await getTenantById(id(c));
  if (!tenant) throw notFound();
  return tenant.provisionStatus === "ready" ? tenantDbHealth(tenant) : { ok: false, error: tenant.provisionStatus };
}));

// ------------------------------------------------------------------ support access (owner-approved, time-boxed, audited)
r.post("support-access", admin(SUPPORT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ tenantId: z.string().uuid(), reason: z.string().trim().min(10).max(500) }));
  const tenant = await getTenantById(d.tenantId);
  if (!tenant) throw notFound();
  const [g] = await controlDb().insert(cs.supportAccessGrants).values({ tenantId: d.tenantId, adminId: a.id, reason: d.reason }).returning();
  const db = tenantDbFor(tenant);
  const owners = await db.select({ id: t.staff.id }).from(t.staff).where(eq(t.staff.isOwner, true));
  await db.insert(t.notifications).values(owners.map((o) => ({ recipientType: "staff", recipientId: o.id, title: "Support access requested", body: `${a.name} (platform support) requests temporary access: ${d.reason}`, link: `/l/${tenant.slug}/dashboard/settings/support` })));
  await platformAudit(a, "support_access.requested", { tenantId: d.tenantId, entityId: g.id, data: { reason: d.reason } });
  return g;
}));
r.post("support-access/:id/open", admin(SUPPORT, async (a, c) => {
  const [g] = await controlDb().select().from(cs.supportAccessGrants).where(and(eq(cs.supportAccessGrants.id, id(c)), eq(cs.supportAccessGrants.adminId, a.id)));
  if (!g || g.status !== "approved" || !g.expiresAt || g.expiresAt < new Date()) throw forbidden("No active owner-approved grant");
  const tenant = (await getTenantById(g.tenantId))!;
  const db = tenantDbFor(tenant);
  const [owner] = await db.select().from(t.staff).where(eq(t.staff.isOwner, true));
  // session acts as the owner but with destructive permissions stripped (see getStaff) and every action audited as platform_support
  await createTenantSession(db, tenant.slug, "staff", owner.id, a.ip, c.req.headers.get("user-agent"), g.id);
  await db.insert(t.auditLogs).values({ actorType: "platform_support", actorId: a.id, actorName: `${a.name} (support)`, action: "support_access.opened", entity: "support_grant", entityId: g.id, ip: a.ip });
  await platformAudit(a, "support_access.opened", { tenantId: tenant.id, entityId: g.id });
  return { redirect: `/l/${tenant.slug}/dashboard` };
}));

// ------------------------------------------------------------------ plans
const planSchema = z.object({
  code: z.string().trim().regex(/^[a-z0-9_]{2,30}$/), name: z.string().trim().min(2).max(60), description: z.string().max(300).optional().nullable(),
  prices: z.object({ monthly: z.coerce.number().min(0), quarterly: z.coerce.number().min(0), half_yearly: z.coerce.number().min(0), yearly: z.coerce.number().min(0) }),
  maxStudents: z.coerce.number().int().min(1), maxStaff: z.coerce.number().int().min(0), maxBranches: z.coerce.number().int().min(1), maxMembershipPlans: z.coerce.number().int().min(1),
  features: z.array(z.enum(ALL_FEATURES as [string, ...string[]])), trialDays: z.coerce.number().int().min(0).max(90), isActive: z.boolean(), sortOrder: z.coerce.number().int().default(0),
});
r.post("plans", admin(SA, async (a, c) => { const d = planSchema.parse(await c.req.json()); const [p] = await controlDb().insert(cs.subscriptionPlans).values(d).returning(); await platformAudit(a, "plan.created", { entityId: p.id, data: d }); return p; }));
r.patch("plans/:id", admin(SA, async (a, c) => {
  const raw = await c.req.json();
  const d = pickProvided(planSchema.partial().parse(raw), raw);
  await controlDb().update(cs.subscriptionPlans).set(d).where(eq(cs.subscriptionPlans.id, id(c)));
  invalidateTenantCache();
  await platformAudit(a, "plan.updated", { entityId: id(c), data: d });
  return { ok: true };
}));

// ------------------------------------------------------------------ settings & admins
r.post("settings", admin(SA, async (a, c) => {
  const d = await parseBody(c.req, z.object({ autoApproveRegistrations: z.boolean(), defaultPlanCode: z.string(), platformName: z.string().min(2).max(60), supportEmail: z.string().email(), supportPhone: z.string().max(20), allowPublicRegistration: z.boolean(), newsAutoApprove: z.boolean() }));
  const { newsAutoApprove, ...platform } = d;
  await setGlobalSetting("platform", { ...(await getPlatformConfig()), ...platform });
  await setGlobalSetting("news.autoApprove", newsAutoApprove);
  await platformAudit(a, "settings.updated", { data: d });
  return { ok: true };
}));
r.post("admins", admin(SA, async (a, c) => {
  const d = await parseBody(c.req, z.object({ name: z.string().min(2), email: z.string().email().toLowerCase(), role: z.enum(["super_admin", "support", "content_reviewer"]), password: passwordSchema }));
  const [x] = await controlDb().insert(cs.platformAdmins).values({ name: d.name, email: d.email, role: d.role, passwordHash: await hashPassword(d.password) }).returning({ id: cs.platformAdmins.id });
  await platformAudit(a, "admin.created", { entityId: x.id, data: { email: d.email, role: d.role } });
  return x;
}));
r.patch("admins/:id", admin(SA, async (a, c) => {
  const d = await parseBody(c.req, z.object({ isActive: z.boolean().optional(), role: z.enum(["super_admin", "support", "content_reviewer"]).optional(), password: passwordSchema.optional() }));
  if (id(c) === a.id && d.isActive === false) throw badRequest("You cannot deactivate yourself");
  await controlDb().update(cs.platformAdmins).set({ isActive: d.isActive, role: d.role, ...(d.password ? { passwordHash: await hashPassword(d.password) } : {}) }).where(eq(cs.platformAdmins.id, id(c)));
  if (d.isActive === false || d.password) await controlDb().delete(cs.platformSessions).where(eq(cs.platformSessions.adminId, id(c)));
  await platformAudit(a, "admin.updated", { entityId: id(c), data: { ...d, password: d.password ? "***" : undefined } });
  return { ok: true };
}));

// ------------------------------------------------------------------ announcements & tickets
r.post("announcements", admin(SA, async (a, c) => {
  const d = await parseBody(c.req, z.object({ title: z.string().min(3).max(150), body: z.string().min(3).max(2000), level: z.enum(["info", "warning", "critical"]) }));
  const [x] = await controlDb().insert(cs.platformAnnouncements).values(d).returning();
  await platformAudit(a, "announcement.created", { entityId: x.id });
  return x;
}));
r.patch("announcements/:id", admin(SA, async (_a, c) => { const d = await parseBody(c.req, z.object({ isActive: z.boolean() })); await controlDb().update(cs.platformAnnouncements).set(d).where(eq(cs.platformAnnouncements.id, id(c))); return { ok: true }; }));
r.post("tickets/:id/reply", admin(SUPPORT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ body: z.string().min(1).max(4000), status: z.enum(["open", "in_progress", "resolved", "closed"]) }));
  const [tk] = await controlDb().select().from(cs.supportTickets).where(eq(cs.supportTickets.id, id(c)));
  if (!tk) throw notFound();
  await controlDb().update(cs.supportTickets).set({ status: d.status, messages: [...tk.messages, { by: "platform", name: a.name, body: d.body, at: new Date().toISOString() }], updatedAt: new Date() }).where(eq(cs.supportTickets.id, tk.id));
  return { ok: true };
}));

// ------------------------------------------------------------------ news & quizzes (content review)
r.post("news/collect", admin(CONTENT, async (a) => { const out = { collected: await collectNews(), enriched: await enrichArticles() }; await platformAudit(a, "news.collect"); return out; }));
r.post("news/enrich", admin(CONTENT, async () => enrichArticles(50)));
r.patch("news/:id", admin(CONTENT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ status: z.enum(["draft", "approved", "rejected"]).optional(), isTop: z.boolean().optional(), category: z.enum(Object.keys(NEWS_CATEGORIES) as [string, ...string[]]).optional(), summaryEn: z.string().max(1500).optional().nullable(), summaryHi: z.string().max(2000).optional().nullable(), examNotes: z.string().max(800).optional().nullable(), keyFacts: z.array(z.string().max(300)).max(8).optional() }));
  await controlDb().update(cs.newsArticles).set({ ...d, ...(d.status ? { reviewedBy: a.id, reviewedAt: new Date() } : {}) }).where(eq(cs.newsArticles.id, id(c)));
  await platformAudit(a, "news.reviewed", { entityId: id(c), data: { status: d.status, edited: Object.keys(d) } });
  return { ok: true };
}));
r.post("news/bulk", admin(CONTENT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ ids: z.array(z.string().uuid()).min(1).max(200), status: z.enum(["approved", "rejected", "draft"]) }));
  await controlDb().update(cs.newsArticles).set({ status: d.status, reviewedBy: a.id, reviewedAt: new Date() }).where(inArray(cs.newsArticles.id, d.ids));
  await platformAudit(a, "news.bulk_reviewed", { data: d });
  return { ok: true };
}));
const sourceSchema = z.object({ name: z.string().min(2).max(120), url: z.string().url(), category: z.enum(Object.keys(NEWS_CATEGORIES) as [string, ...string[]]), language: z.enum(["en", "hi"]), isActive: z.boolean() });
r.post("sources", admin(CONTENT, async (a, c) => { const d = sourceSchema.parse(await c.req.json()); const [s] = await controlDb().insert(cs.newsSources).values(d).returning(); await platformAudit(a, "news_source.created", { entityId: s.id, data: d }); return s; }));
r.patch("sources/:id", admin(CONTENT, async (a, c) => { const raw = await c.req.json(); const d = pickProvided(sourceSchema.partial().parse(raw), raw); await controlDb().update(cs.newsSources).set(d).where(eq(cs.newsSources.id, id(c))); await platformAudit(a, "news_source.updated", { entityId: id(c), data: d }); return { ok: true }; }));
r.delete("sources/:id", admin(CONTENT, async (a, c) => { await controlDb().delete(cs.newsSources).where(eq(cs.newsSources.id, id(c))); await platformAudit(a, "news_source.deleted", { entityId: id(c) }); return { ok: true }; }));
r.post("quizzes/generate", admin(CONTENT, async (a, c) => { const d = await parseBody(c.req, z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(today()) })); const out = await generateDailyQuiz(d.date); await platformAudit(a, "quiz.generated", { data: out }); return out; }));
r.post("quizzes/weekly", admin(CONTENT, async () => buildWeeklyQuiz(today())));
r.patch("questions/:id", admin(CONTENT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ status: z.enum(["draft", "approved", "rejected"]).optional(), question: z.string().min(5).optional(), options: z.array(z.string().min(1)).length(4).optional(), correctIndex: z.number().int().min(0).max(3).optional(), explanation: z.string().optional() }));
  await controlDb().update(cs.quizQuestions).set(d).where(eq(cs.quizQuestions.id, id(c)));
  await platformAudit(a, "quiz_question.reviewed", { entityId: id(c), data: { status: d.status } });
  return { ok: true };
}));
r.post("quizzes/:id/publish", admin(CONTENT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ publish: z.boolean() }));
  const approved = await controlDb().select({ id: cs.quizQuestions.id }).from(cs.quizQuestions).where(and(eq(cs.quizQuestions.quizId, id(c)), eq(cs.quizQuestions.status, "approved")));
  if (d.publish && !approved.length) throw badRequest("Approve at least one question first");
  await controlDb().update(cs.quizzes).set({ status: d.publish ? "published" : "draft" }).where(eq(cs.quizzes.id, id(c)));
  await platformAudit(a, d.publish ? "quiz.published" : "quiz.unpublished", { entityId: id(c) });
  return { ok: true };
}));
r.post("quizzes/:id/questions", admin(CONTENT, async (a, c) => {
  const d = await parseBody(c.req, z.object({ question: z.string().min(5), options: z.array(z.string().min(1)).length(4), correctIndex: z.number().int().min(0).max(3), explanation: z.string().optional() }));
  const [q] = await controlDb().insert(cs.quizQuestions).values({ ...d, quizId: id(c), status: "approved" }).returning();
  await platformAudit(a, "quiz_question.created", { entityId: q.id });
  return q;
}));

// ------------------------------------------------------------------ jobs
r.post("jobs/:name", admin(SA, async (a, c) => {
  const job = JOBS[c.params.name];
  if (!job) throw notFound("Unknown job");
  await platformAudit(a, "job.triggered", { data: { job: c.params.name } });
  return job();
}));

export const adminRouter = r;
