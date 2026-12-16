import "server-only";
import { and, asc, desc, eq, ilike, or, sql, SQL } from "drizzle-orm";
import { z, ZodTypeAny } from "zod";
import type { PgTable } from "drizzle-orm/pg-core";
import { t } from "../db/tenant";
import { RESOURCES, ResourceDef, FieldDef } from "@/lib/resources";
import { badRequest, notFound, forbidden, pickProvided } from "../http";
import { requireFeature, requireWritable, type StaffContext } from "../auth/context";
import { audit } from "./audit";
import { notifyStudent } from "./notify";

const TABLES: Record<string, PgTable> = {
  notices: t.notices, exam_events: t.examEvents, study_materials: t.studyMaterials, holidays: t.holidays, maintenance_logs: t.maintenanceLogs,
  expenses: t.expenses, visitors: t.visitors, quotes: t.quotes, newspapers: t.newspapers, magazines: t.magazines, branches: t.branches, scanner_devices: t.scannerDevices,
};

function fieldSchema(f: FieldDef): ZodTypeAny {
  const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, `${f.label}: invalid date`);
  let s: ZodTypeAny;
  switch (f.type) {
    case "number": s = z.coerce.number().int().min(f.min ?? -1e9).max(f.max ?? 1e9); break;
    case "money": s = z.coerce.number().min(0).max(1e8).transform((v) => v.toFixed(2)); break;
    case "date": s = date; break;
    case "datetime": s = z.string().min(1).transform((v) => new Date(v)).refine((d) => !isNaN(d.getTime()), `${f.label}: invalid date/time`); break;
    case "checkbox": s = z.boolean(); break;
    case "select": s = z.enum(f.options!.map((o) => o.value) as [string, ...string[]]); break;
    case "url": s = z.string().trim().url().max(500); break;
    case "weekdays": s = z.array(z.coerce.number().int().min(0).max(6)); break;
    case "file": s = z.string().max(500); break;
    default: s = z.string().trim().min(f.required ? 1 : 0).max(f.max ?? 2000);
  }
  if (!f.required) {
    s = z.preprocess((v) => (v === "" || v === undefined ? null : v), s.nullable().optional());
  }
  return s;
}

export function resourceSchema(def: ResourceDef) {
  return z.object(Object.fromEntries(def.fields.map((f) => [f.name, fieldSchema(f)])));
}

export function getResource(key: string) {
  const def = RESOURCES[key];
  const table = TABLES[key];
  if (!def || !table) throw notFound("Unknown resource");
  return { def, table: table as PgTable & Record<string, never> };
}

function col(table: unknown, name: string) {
  return (table as Record<string, unknown>)[name] as never;
}

/** Uploaded file references must point at THIS tenant's storage. */
function checkFiles(ctx: StaffContext, def: ResourceDef, data: Record<string, unknown>) {
  for (const f of def.fields) {
    const v = data[f.name];
    if (f.type === "file" && typeof v === "string" && v && !v.startsWith(`priv:${ctx.tenant.id}/`) && !v.startsWith(`/api/files/pub/${ctx.tenant.id}/`)) throw badRequest(`${f.label}: invalid file`);
  }
}

export function checkAccess(ctx: StaffContext, def: ResourceDef, write: boolean) {
  if (def.feature) requireFeature(ctx, def.feature);
  const allowed = ctx.permissions.has(def.perm) || (!write && def.readPerm?.some((p) => ctx.permissions.has(p)));
  if (!allowed) throw forbidden();
  if (write) requireWritable(ctx);
}

export async function listResource(ctx: StaffContext, key: string, q?: string) {
  const { def, table } = getResource(key);
  checkAccess(ctx, def, false);
  const conds: SQL[] = [];
  if (q && def.search?.length) conds.push(or(...def.search.map((s) => ilike(col(table, s), `%${q}%`)))!);
  const order = def.orderDir === "asc" ? asc(col(table, def.orderBy)) : desc(col(table, def.orderBy));
  return ctx.db.select().from(table).where(conds.length ? and(...conds) : undefined).orderBy(order).limit(500);
}

export async function createResource(ctx: StaffContext, key: string, body: unknown) {
  const { def, table } = getResource(key);
  checkAccess(ctx, def, true);
  const data = resourceSchema(def).parse(body) as Record<string, unknown>;
  checkFiles(ctx, def, data);
  for (const f of def.fields) if (data[f.name] == null && f.default !== undefined) data[f.name] = f.default;
  if (key === "branches") {
    const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(t.branches);
    if (n >= ctx.sub.limits.maxBranches) throw badRequest(`Your plan allows ${ctx.sub.limits.maxBranches} branch(es)`);
  }
  if (["notices", "maintenance_logs", "expenses", "visitors", "study_materials"].includes(key)) data[key === "study_materials" ? "uploadedBy" : "createdBy"] = ctx.staff.id;
  const [row] = await ctx.db.insert(table).values(data as never).returning();
  await audit(ctx, `${key}.created`, key, (row as { id: string }).id);
  if (key === "notices" && data.notifyStudents) void broadcastNotice(ctx, data.title as string, data.body as string);
  return row;
}

export async function updateResource(ctx: StaffContext, key: string, id: string, body: unknown) {
  const { def, table } = getResource(key);
  checkAccess(ctx, def, true);
  const data = pickProvided(resourceSchema(def).partial().parse(body) as Record<string, unknown>, body);
  checkFiles(ctx, def, data);
  const [row] = await ctx.db.update(table).set(data as never).where(eq(col(table, "id"), id)).returning();
  if (!row) throw notFound();
  await audit(ctx, `${key}.updated`, key, id, { fields: Object.keys(data) });
  return row;
}

export async function deleteResource(ctx: StaffContext, key: string, id: string) {
  const { def, table } = getResource(key);
  checkAccess(ctx, def, true);
  if (key === "branches") {
    const [b] = await ctx.db.select().from(t.branches).where(eq(t.branches.id, id));
    if (b?.isMain) throw badRequest("The main branch cannot be deleted");
  }
  const [row] = await ctx.db.delete(table).where(eq(col(table, "id"), id)).returning();
  if (!row) throw notFound();
  await audit(ctx, `${key}.deleted`, key, id);
  return { ok: true };
}

/** Sends a notice to all active students (in-app always; other channels per template/consent). */
async function broadcastNotice(ctx: StaffContext, title: string, body: string) {
  const students = await ctx.db.select({ id: t.students.id }).from(t.students).where(eq(t.students.status, "active"));
  for (const s of students) await notifyStudent(ctx, { event: "announcement", studentId: s.id, vars: { title, body }, link: `/l/${ctx.tenant.slug}/student/notices` });
}
