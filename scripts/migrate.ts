/**
 * Applies migrations to the control DB and then to EVERY tenant DB.
 * Usage: npm run db:migrate            (all)
 *        npm run db:migrate -- --tenant <slug>
 * Safe to re-run; each DB tracks applied migrations in drizzle.__drizzle_migrations.
 */
import { Client } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { eq } from "drizzle-orm";
import { controlDb, controlPool, c } from "@/server/db/control";
import { migrateTenant, CONTROL_MIGRATIONS } from "@/server/db/provision";
import { closeTenantPool } from "@/server/db/tenant";

async function ensureControlDatabase() {
  const url = new URL(process.env.CONTROL_DATABASE_URL!);
  const dbName = url.pathname.slice(1);
  const admin = new URL(process.env.PROVISION_DATABASE_URL!);
  const cl = new Client({ connectionString: admin.toString() });
  await cl.connect();
  const r = await cl.query("SELECT 1 FROM pg_database WHERE datname=$1", [dbName]);
  if (r.rowCount === 0) {
    if (!/^[a-z_][a-z0-9_]*$/.test(dbName)) throw new Error("bad control db name");
    await cl.query(`CREATE DATABASE "${dbName}"`);
    console.log(`created control database ${dbName}`);
  }
  await cl.end();
}

async function main() {
  const only = process.argv.includes("--tenant") ? process.argv[process.argv.indexOf("--tenant") + 1] : null;
  if (!only) {
    await ensureControlDatabase();
    await migrate(drizzle(controlPool()), { migrationsFolder: CONTROL_MIGRATIONS });
    console.log("✓ control database migrated");
  }
  const tenants = await controlDb().select().from(c.tenants).where(eq(c.tenants.provisionStatus, "ready"));
  let ok = 0, failed = 0;
  for (const t of tenants) {
    if (only && t.slug !== only) continue;
    try {
      await migrateTenant(t);
      await closeTenantPool(t.id);
      ok++;
      console.log(`✓ tenant ${t.slug} (${t.dbName})`);
    } catch (e) {
      failed++;
      console.error(`✗ tenant ${t.slug}:`, e instanceof Error ? e.message : e);
    }
  }
  console.log(`tenants migrated: ${ok}, failed: ${failed}`);
  await controlPool().end();
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
