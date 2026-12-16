import "server-only";
import { controlDb, c } from "../db/control";
import { TenantDb, t } from "../db/tenant";
import type { StaffContext } from "../auth/context";

/** Tenant-level audit log (stored in the tenant's own DB). */
export async function audit(
  ctx: { db: TenantDb } & Partial<Pick<StaffContext, "staff" | "ip" | "supportGrantId">>,
  action: string, entity?: string, entityId?: string | null, data?: unknown,
) {
  try {
    await ctx.db.insert(t.auditLogs).values({
      actorType: ctx.supportGrantId ? "platform_support" : ctx.staff ? "staff" : "system",
      actorId: ctx.staff?.id ?? null, actorName: ctx.staff?.name ?? null,
      action, entity, entityId: entityId ?? null, data: (data ?? null) as never, ip: ctx.ip ?? null,
    });
  } catch (e) { console.error("[audit] failed", e); }
}

export async function studentAudit(db: TenantDb, studentId: string, action: string, data?: unknown, ip?: string) {
  await db.insert(t.auditLogs).values({ actorType: "student", actorId: studentId, action, entity: "student", entityId: studentId, data: (data ?? null) as never, ip }).catch(() => {});
}

/** Platform-level audit log (control DB). */
export async function platformAudit(actor: { id?: string; ip?: string } | null, action: string, opts: { tenantId?: string; entity?: string; entityId?: string; data?: unknown } = {}) {
  try {
    await controlDb().insert(c.platformAuditLogs).values({
      actorType: actor?.id ? "platform_admin" : "system", actorId: actor?.id ?? null, action,
      tenantId: opts.tenantId ?? null, entity: opts.entity, entityId: opts.entityId, data: (opts.data ?? null) as never, ip: actor?.ip ?? null,
    });
  } catch (e) { console.error("[platform-audit] failed", e); }
}
