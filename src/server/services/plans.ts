import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { t } from "../db/tenant";
import { notFound, paymentRequired } from "../http";
import type { StaffContext } from "../auth/context";
import { audit } from "./audit";

const hm = z.string().regex(/^\d{2}:\d{2}$/).optional().nullable().or(z.literal("")).transform((v) => v || null);
export const planSchema = z.object({
  name: z.string().trim().min(2).max(80),
  description: z.string().trim().max(500).optional().nullable(),
  durationDays: z.coerce.number().int().min(1).max(3660),
  fee: z.coerce.number().min(0).max(1e6).transform((v) => v.toFixed(2)),
  admissionFee: z.coerce.number().min(0).max(1e6).default(0).transform((v) => v.toFixed(2)),
  securityDeposit: z.coerce.number().min(0).max(1e6).default(0).transform((v) => v.toFixed(2)),
  dailyHours: z.coerce.number().min(0.5).max(24).optional().nullable().transform((v) => (v ? v.toFixed(1) : null)),
  entryStart: hm, entryEnd: hm,
  seatCategory: z.enum(["any", "ac", "non_ac"]).default("any"),
  seatMode: z.enum(["fixed", "flexible"]).default("flexible"),
  shift: z.enum(["full", "morning", "evening", "night", "custom"]).default("full"),
  isRenewable: z.boolean().default(true),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().default(0),
});

export const listPlans = (ctx: { db: StaffContext["db"] }) => ctx.db.select().from(t.membershipPlans).orderBy(asc(t.membershipPlans.sortOrder), asc(t.membershipPlans.name));

export async function savePlan(ctx: StaffContext, id: string | null, input: unknown) {
  const d = planSchema.parse(input);
  if (id) {
    const [p] = await ctx.db.update(t.membershipPlans).set(d).where(eq(t.membershipPlans.id, id)).returning();
    if (!p) throw notFound();
    await audit(ctx, "plan.updated", "membership_plan", id, d);
    return p;
  }
  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(t.membershipPlans).where(eq(t.membershipPlans.isActive, true));
  if (n >= ctx.sub.limits.maxMembershipPlans) throw paymentRequired(`Your subscription allows ${ctx.sub.limits.maxMembershipPlans} active membership plans`);
  const [p] = await ctx.db.insert(t.membershipPlans).values(d).returning();
  await audit(ctx, "plan.created", "membership_plan", p.id, d);
  return p;
}
