import "server-only";
import { Pool } from "pg";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import * as schema from "./tenant-schema";
import { controlDb, c } from "./control";
import { decryptSecret } from "../crypto";
import { env } from "../env";

export type TenantDb = NodePgDatabase<typeof schema>;
export type TenantRecord = typeof c.tenants.$inferSelect;

interface Entry { pool: Pool; db: TenantDb; lastUsed: number }

/**
 * Tenant connection manager.
 * - Each tenant has its own database AND its own Postgres role whose only privilege is CONNECT
 *   to that one database (provisioned in provision.ts). Even a bug in app code that used the
 *   wrong pool could not read another library's tables, because the role lacks access.
 * - Pools are cached in an LRU map so thousands of tenants don't exhaust connections.
 */
const g = globalThis as unknown as { __tenantPools?: Map<string, Entry> };
const pools = (g.__tenantPools ??= new Map<string, Entry>());

export function tenantConnectionString(t: Pick<TenantRecord, "dbName" | "dbUser" | "dbPasswordEnc" | "dbHost" | "dbPort">): string {
  if (!t.dbUser || !t.dbPasswordEnc) throw new Error("Tenant database credentials missing");
  const base = new URL(env().PROVISION_DATABASE_URL);
  const host = t.dbHost ?? env().TENANT_DB_HOST ?? base.hostname;
  const port = t.dbPort ?? env().TENANT_DB_PORT ?? (base.port ? Number(base.port) : 5432);
  const u = new URL(`postgres://${host}:${port}/${t.dbName}`);
  u.username = t.dbUser;
  u.password = decryptSecret(t.dbPasswordEnc);
  return u.toString();
}

function evictIfNeeded() {
  const max = env().TENANT_POOL_CACHE;
  if (pools.size <= max) return;
  const oldest = [...pools.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed).slice(0, pools.size - max);
  for (const [id, e] of oldest) {
    pools.delete(id);
    e.pool.end().catch(() => {});
  }
}

export function tenantDbFor(t: TenantRecord): TenantDb {
  if (t.provisionStatus !== "ready") throw new Error(`Tenant database not ready (${t.provisionStatus})`);
  let e = pools.get(t.id);
  if (!e) {
    const pool = new Pool({ connectionString: tenantConnectionString(t), max: env().TENANT_POOL_MAX, idleTimeoutMillis: 30_000 });
    pool.on("error", (err) => console.error(`[tenant-db ${t.slug}] idle client error`, err.message));
    e = { pool, db: drizzle(pool, { schema }), lastUsed: Date.now() };
    pools.set(t.id, e);
    evictIfNeeded();
  }
  e.lastUsed = Date.now();
  return e.db;
}

export function tenantPoolFor(t: TenantRecord): Pool {
  tenantDbFor(t);
  return pools.get(t.id)!.pool;
}

export async function closeTenantPool(tenantId: string) {
  const e = pools.get(tenantId);
  if (e) {
    pools.delete(tenantId);
    await e.pool.end().catch(() => {});
  }
}

export async function getTenantBySlug(slug: string): Promise<TenantRecord | null> {
  const [t] = await controlDb().select().from(c.tenants).where(eq(c.tenants.slug, slug.toLowerCase())).limit(1);
  return t ?? null;
}

export async function getTenantById(id: string): Promise<TenantRecord | null> {
  const [t] = await controlDb().select().from(c.tenants).where(eq(c.tenants.id, id)).limit(1);
  return t ?? null;
}

export { schema as t };
