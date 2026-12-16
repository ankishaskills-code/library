import "server-only";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { t } from "../db/tenant";
import { badRequest, conflict, forbidden, notFound, paymentRequired, pickProvided } from "../http";
import { hashPassword, passwordSchema } from "../auth/password";
import { revokeAllSessions } from "../auth/session";
import { ALL_PERMISSIONS } from "@/lib/permissions";
import { hasFeature, type StaffContext } from "../auth/context";
import { audit } from "./audit";

export const staffSchema = z.object({
  name: z.string().trim().min(2).max(100),
  mobile: z.string().trim().regex(/^[6-9]\d{9}$/, "Invalid mobile number"),
  email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal("")).transform((v) => v || null),
  roleId: z.string().uuid(),
  branchId: z.string().uuid().optional().nullable().or(z.literal("")).transform((v) => v || null),
  password: passwordSchema.optional().or(z.literal("")),
  isActive: z.boolean().default(true),
});

export async function listStaff(ctx: StaffContext) {
  return ctx.db.select({ staff: { id: t.staff.id, name: t.staff.name, mobile: t.staff.mobile, email: t.staff.email, isOwner: t.staff.isOwner, isActive: t.staff.isActive, lastLoginAt: t.staff.lastLoginAt, roleId: t.staff.roleId, branchId: t.staff.branchId }, role: { id: t.roles.id, name: t.roles.name } })
    .from(t.staff).innerJoin(t.roles, eq(t.roles.id, t.staff.roleId)).orderBy(asc(t.staff.createdAt));
}

export async function createStaff(ctx: StaffContext, input: unknown) {
  const d = staffSchema.parse(input);
  if (!hasFeature(ctx, "staff_roles")) throw paymentRequired("Staff accounts require a plan with Staff Roles");
  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(t.staff).where(and(eq(t.staff.isActive, true), eq(t.staff.isOwner, false)));
  if (n >= ctx.sub.limits.maxStaff) throw paymentRequired(`Your plan allows ${ctx.sub.limits.maxStaff} staff accounts`);
  if (!d.password) throw badRequest("Set an initial password");
  const [role] = await ctx.db.select().from(t.roles).where(eq(t.roles.id, d.roleId));
  if (!role) throw notFound("Role not found");
  if (role.key === "owner") throw forbidden("Only one owner per library");
  assertCanGrant(ctx, role.permissions);
  const [s] = await ctx.db.insert(t.staff).values({ name: d.name, mobile: d.mobile, email: d.email, roleId: d.roleId, branchId: d.branchId, isActive: d.isActive, passwordHash: await hashPassword(d.password) }).returning({ id: t.staff.id });
  await audit(ctx, "staff.created", "staff", s.id, { name: d.name, role: role.name });
  return s;
}

export async function updateStaff(ctx: StaffContext, id: string, input: unknown) {
  const d = pickProvided(staffSchema.partial().parse(input), input);
  const [s] = await ctx.db.select().from(t.staff).where(eq(t.staff.id, id));
  if (!s) throw notFound();
  if (s.isOwner && !ctx.staff.isOwner) throw forbidden("Only the owner can edit the owner account");
  if (s.isOwner && (d.isActive === false || (d.roleId && d.roleId !== s.roleId))) throw forbidden("The owner account cannot be deactivated or re-assigned");
  if (d.roleId) {
    const [role] = await ctx.db.select().from(t.roles).where(eq(t.roles.id, d.roleId));
    if (role?.key === "owner" && !s.isOwner) throw forbidden("Only one owner per library");
    if (role) assertCanGrant(ctx, role.permissions);
  }
  const set: Partial<typeof t.staff.$inferInsert> = { name: d.name, mobile: d.mobile, email: d.email, roleId: d.roleId, branchId: d.branchId, isActive: d.isActive };
  if (d.password) set.passwordHash = await hashPassword(d.password);
  await ctx.db.update(t.staff).set(set).where(eq(t.staff.id, id));
  if (d.password || d.isActive === false || d.roleId) await revokeAllSessions(ctx.db, "staff", id);
  await audit(ctx, "staff.updated", "staff", id, { fields: Object.keys(d).filter((k) => k !== "password"), passwordReset: !!d.password });
}

export const roleSchema = z.object({ name: z.string().trim().min(2).max(60), permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])) });

/** Prevent privilege escalation: non-owners can't grant permissions they don't hold themselves. */
function assertCanGrant(ctx: StaffContext, perms: string[]) {
  if (ctx.staff.isOwner) return;
  const extra = perms.filter((p) => !ctx.permissions.has(p as never));
  if (extra.length) throw forbidden(`You cannot grant permissions you don't have: ${extra.join(", ")}`);
}

export async function saveRole(ctx: StaffContext, id: string | null, input: unknown) {
  const d = roleSchema.parse(input);
  assertCanGrant(ctx, d.permissions);
  if (id) {
    const [r] = await ctx.db.select().from(t.roles).where(eq(t.roles.id, id));
    if (!r) throw notFound();
    if (r.key === "owner") throw forbidden("Owner permissions cannot be changed");
    await ctx.db.update(t.roles).set({ name: d.name, permissions: d.permissions }).where(eq(t.roles.id, id));
    await audit(ctx, "role.updated", "role", id, { permissions: d.permissions });
    return { id };
  }
  const key = d.name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 30) + "_" + Date.now().toString(36);
  const [r] = await ctx.db.insert(t.roles).values({ key, name: d.name, permissions: d.permissions }).returning();
  await audit(ctx, "role.created", "role", r.id, { permissions: d.permissions });
  return r;
}

export async function deleteRole(ctx: StaffContext, id: string) {
  const [r] = await ctx.db.select().from(t.roles).where(eq(t.roles.id, id));
  if (!r) throw notFound();
  if (r.isSystem) throw forbidden("Built-in roles cannot be deleted (you can edit their permissions)");
  const [used] = await ctx.db.select({ id: t.staff.id }).from(t.staff).where(eq(t.staff.roleId, id)).limit(1);
  if (used) throw conflict("Role is assigned to staff");
  await ctx.db.delete(t.roles).where(and(eq(t.roles.id, id), ne(t.roles.key, "owner")));
  await audit(ctx, "role.deleted", "role", id);
}
