import "server-only";
import path from "node:path";
import fs from "node:fs";
import { Client } from "pg";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import bcrypt from "bcryptjs";
import { controlDb, c } from "./control";
import { tenantDbFor, closeTenantPool, getTenantById, TenantRecord, t } from "./tenant";
import { encryptSecret, randomToken } from "../crypto";
import { env } from "../env";
import { DEFAULT_MEMBERSHIP_PLANS, DEFAULT_QUOTES, DEFAULT_ROLES, defaultSettings, defaultTemplates } from "./tenant-defaults";

export const TENANT_MIGRATIONS = path.join(process.cwd(), "drizzle", "tenant");
export const CONTROL_MIGRATIONS = path.join(process.cwd(), "drizzle", "control");

/** Strict identifier check — db/role names are interpolated into DDL so they must be safe. */
function assertIdent(s: string) {
  if (!/^[a-z][a-z0-9_]{2,62}$/.test(s)) throw new Error(`Unsafe identifier: ${s}`);
}

export function latestTenantSchemaVersion(): string {
  const journal = JSON.parse(fs.readFileSync(path.join(TENANT_MIGRATIONS, "meta", "_journal.json"), "utf8"));
  const last = journal.entries[journal.entries.length - 1];
  return last?.tag ?? "none";
}

async function withAdmin<T>(fn: (cl: Client) => Promise<T>, database?: string): Promise<T> {
  const url = new URL(env().PROVISION_DATABASE_URL);
  if (database) url.pathname = `/${database}`;
  const cl = new Client({ connectionString: url.toString() });
  await cl.connect();
  try { return await fn(cl); } finally { await cl.end(); }
}

/**
 * Creates (idempotently) the tenant's isolated Postgres role + database:
 *  - role has LOGIN only (no superuser/createdb/createrole)
 *  - database is OWNED by that role
 *  - CONNECT is revoked from PUBLIC, so no other tenant role can even open a connection.
 */
async function createDatabaseAndRole(dbName: string, dbUser: string, password: string) {
  assertIdent(dbName);
  assertIdent(dbUser);
  await withAdmin(async (cl) => {
    const role = await cl.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [dbUser]);
    const pw = password.replace(/'/g, "''");
    if (role.rowCount === 0) {
      await cl.query(`CREATE ROLE "${dbUser}" LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${pw}'`);
    } else {
      await cl.query(`ALTER ROLE "${dbUser}" WITH LOGIN PASSWORD '${pw}'`);
    }
    // the provisioning role must be a member to create a DB owned by it (non-superuser setups)
    await cl.query(`GRANT "${dbUser}" TO CURRENT_USER`).catch(() => {});
    const db = await cl.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (db.rowCount === 0) {
      await cl.query(`CREATE DATABASE "${dbName}" OWNER "${dbUser}" ENCODING 'UTF8' TEMPLATE template0`);
    }
    await cl.query(`REVOKE ALL ON DATABASE "${dbName}" FROM PUBLIC`);
    await cl.query(`GRANT CONNECT, TEMP ON DATABASE "${dbName}" TO "${dbUser}"`);
    await cl.query(`ALTER DATABASE "${dbName}" SET timezone TO 'Asia/Kolkata'`);
  });
  // Lock down the public schema inside the new database too.
  await withAdmin(async (cl) => {
    await cl.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`);
    await cl.query(`ALTER SCHEMA public OWNER TO "${dbUser}"`);
  }, dbName);
}

export async function migrateTenant(tenant: TenantRecord) {
  const db = tenantDbFor(tenant);
  await migrate(db, { migrationsFolder: TENANT_MIGRATIONS });
  await controlDb().update(c.tenants)
    .set({ schemaVersion: latestTenantSchemaVersion(), lastMigratedAt: new Date() })
    .where(eq(c.tenants.id, tenant.id));
}

async function seedTenantDefaults(tenant: TenantRecord, owner: { name: string; mobile: string; email: string; password: string }) {
  const db = tenantDbFor(tenant);
  await db.transaction(async (tx) => {
    const existingRoles = await tx.select().from(t.roles);
    if (existingRoles.length === 0) {
      await tx.insert(t.roles).values(DEFAULT_ROLES.map((r) => ({ key: r.key, name: r.name, permissions: r.permissions, isSystem: true })));
    }
    const [mainBranch] = await tx.select().from(t.branches).limit(1);
    const branchId = mainBranch?.id ?? (await tx.insert(t.branches).values({ name: "Main Branch", address: tenant.address, phone: tenant.mobile, isMain: true }).returning())[0].id;

    const s = defaultSettings({
      name: tenant.name, mobile: tenant.mobile, email: tenant.email,
      address: `${tenant.address}, ${tenant.city}, ${tenant.state} - ${tenant.pinCode}`,
      opening: tenant.openingTime, closing: tenant.closingTime, workingDays: tenant.workingDays, gst: tenant.gstNumber,
    });
    for (const [key, value] of Object.entries(s)) {
      await tx.insert(t.settings).values({ key, value }).onConflictDoNothing();
    }
    const plans = await tx.select({ id: t.membershipPlans.id }).from(t.membershipPlans).limit(1);
    if (plans.length === 0) await tx.insert(t.membershipPlans).values(DEFAULT_MEMBERSHIP_PLANS);
    await tx.insert(t.notificationTemplates).values(defaultTemplates()).onConflictDoNothing();
    const q = await tx.select({ id: t.quotes.id }).from(t.quotes).limit(1);
    if (q.length === 0) await tx.insert(t.quotes).values(DEFAULT_QUOTES);
    const devices = await tx.select({ id: t.scannerDevices.id }).from(t.scannerDevices).limit(1);
    if (devices.length === 0) await tx.insert(t.scannerDevices).values({ name: "Front Desk" });

    // seat layout: create a default floor with seats equal to the registered seat count
    const floors = await tx.select({ id: t.floors.id }).from(t.floors).limit(1);
    if (floors.length === 0 && tenant.seatCount > 0) {
      const [floor] = await tx.insert(t.floors).values({ name: "Ground Floor", branchId, gridCols: 10 }).returning();
      const n = Math.min(tenant.seatCount, 500);
      await tx.insert(t.seats).values(Array.from({ length: n }, (_, i) => ({
        floorId: floor.id, code: `S${String(i + 1).padStart(3, "0")}`, posX: i % 10, posY: Math.floor(i / 10), category: "non_ac",
      })));
    }

    const [ownerRole] = await tx.select().from(t.roles).where(eq(t.roles.key, "owner"));
    const existingOwner = await tx.select({ id: t.staff.id }).from(t.staff).where(eq(t.staff.mobile, owner.mobile));
    if (existingOwner.length === 0) {
      await tx.insert(t.staff).values({
        name: owner.name, mobile: owner.mobile, email: owner.email.toLowerCase(),
        passwordHash: await bcrypt.hash(owner.password, 12), roleId: ownerRole.id, branchId, isOwner: true,
      });
    }
    await tx.insert(t.auditLogs).values({ actorType: "system", action: "tenant.provisioned", entity: "tenant", entityId: tenant.id });
  });
}

/**
 * Full provisioning pipeline (idempotent & resumable — safe to retry after a failure):
 * create role+database → run migrations → seed defaults → create owner account.
 */
export async function provisionTenant(tenantId: string, owner: { name: string; mobile: string; email: string; password: string }) {
  const cdb = controlDb();
  let tenant = await getTenantById(tenantId);
  if (!tenant) throw new Error("Tenant not found");
  const dbUser = tenant.dbUser ?? `${tenant.dbName}_app`;
  const password = randomToken(24);
  await cdb.update(c.tenants).set({ provisionStatus: "provisioning", provisionError: null }).where(eq(c.tenants.id, tenantId));
  try {
    await createDatabaseAndRole(tenant.dbName, dbUser, password);
    await closeTenantPool(tenantId); // password may have rotated
    await cdb.update(c.tenants).set({ dbUser, dbPasswordEnc: encryptSecret(password), provisionStatus: "ready" }).where(eq(c.tenants.id, tenantId));
    tenant = (await getTenantById(tenantId))!;
    await migrateTenant(tenant);
    await seedTenantDefaults(tenant, owner);
    await cdb.insert(c.tenantStats).values({ tenantId }).onConflictDoNothing();
    return tenant;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await cdb.update(c.tenants).set({ provisionStatus: "failed", provisionError: msg.slice(0, 1000) }).where(eq(c.tenants.id, tenantId));
    throw e;
  }
}

/** Database health check used by the Super Admin "tenant database status" view. */
export async function tenantDbHealth(tenant: TenantRecord): Promise<{ ok: boolean; sizeBytes?: number; error?: string; latencyMs?: number }> {
  try {
    const started = Date.now();
    const db = tenantDbFor(tenant);
    const r = await db.execute<{ size: string }>(sql`SELECT pg_database_size(current_database())::text AS size`);
    return { ok: true, sizeBytes: Number(r.rows[0]?.size ?? 0), latencyMs: Date.now() - started };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Permanently drops a tenant database. Only callable from the CLI script, never from the web UI. */
export async function dropTenantDatabase(tenant: TenantRecord) {
  assertIdent(tenant.dbName);
  await closeTenantPool(tenant.id);
  await withAdmin(async (cl) => {
    await cl.query(`DROP DATABASE IF EXISTS "${tenant.dbName}" WITH (FORCE)`);
    if (tenant.dbUser) { assertIdent(tenant.dbUser); await cl.query(`DROP ROLE IF EXISTS "${tenant.dbUser}"`); }
  });
}
