/**
 * Restore ONE library (or the control DB) from a pg_dump file produced by `npm run backup`.
 *
 *   npm run restore -- --tenant <slug> --file backups/2026-12-16/tenant_<slug>.dump --yes
 *   npm run restore -- --control       --file backups/2026-12-16/control.dump      --yes
 *
 * Safe procedure (never edits the live database in place):
 *   1. creates a scratch database  <db>_r<timestamp>  owned by the tenant's own role
 *   2. pg_restore into it AS the tenant role (objects keep the right owner; isolation is preserved)
 *   3. terminates connections to the live DB, renames live -> <db>_pre<timestamp>, scratch -> live
 * The previous database is KEPT (renamed) so you can roll back; drop it manually once satisfied.
 * Restoring one tenant never touches any other tenant. Stop the worker during a control restore.
 */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs";
import { Client } from "pg";
import { getTenantBySlug, closeTenantPool } from "@/server/db/tenant";
import { controlPool } from "@/server/db/control";
import { decryptSecret } from "@/server/crypto";

const run = promisify(execFile);
const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : undefined; };
const flag = (k: string) => process.argv.includes(`--${k}`);
const ident = (s: string) => { if (!/^[a-z][a-z0-9_]{2,62}$/.test(s)) throw new Error(`unsafe identifier ${s}`); return `"${s}"`; };

function adminUrl(db?: string) { const u = new URL(process.env.PROVISION_DATABASE_URL!); if (db) u.pathname = `/${db}`; return u.toString(); }
async function admin<T>(fn: (c: Client) => Promise<T>, db?: string) { const c = new Client({ connectionString: adminUrl(db) }); await c.connect(); try { return await fn(c); } finally { await c.end(); } }

async function main() {
  const file = arg("file");
  const slug = arg("tenant");
  const isControl = flag("control");
  if (!file || (!slug && !isControl) || (slug && isControl)) {
    console.error("usage: npm run restore -- (--tenant <slug> | --control) --file <path.dump> --yes");
    process.exit(2);
  }
  if (!fs.existsSync(file)) throw new Error(`file not found: ${file}`);

  let dbName: string, owner: string | null;
  if (isControl) {
    dbName = new URL(process.env.CONTROL_DATABASE_URL!).pathname.slice(1);
    owner = decodeURIComponent(new URL(process.env.CONTROL_DATABASE_URL!).username);
  } else {
    const t = await getTenantBySlug(slug!);
    if (!t) throw new Error(`unknown library: ${slug}`);
    dbName = t.dbName; owner = t.dbUser;
    await closeTenantPool(t.id);
    // disaster recovery on a fresh server: recreate the tenant role with its stored (encrypted) password
    if (owner && t.dbPasswordEnc) {
      const pw = decryptSecret(t.dbPasswordEnc).replace(/'/g, "''");
      await admin(async (c) => {
        const r = await c.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [owner]);
        if (r.rowCount === 0) {
          await c.query(`CREATE ROLE ${ident(owner!)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD '${pw}'`);
          console.log(`  recreated role ${owner}`);
        }
        await c.query(`GRANT ${ident(owner!)} TO CURRENT_USER`).catch(() => {});
      });
    }
  }
  const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  const scratch = `${dbName}_r${stamp}`.slice(0, 63);
  const previous = `${dbName}_pre${stamp}`.slice(0, 63);
  console.log(`Restoring ${file}\n  target   ${dbName}\n  scratch  ${scratch}\n  keep old ${previous}`);
  if (!flag("yes")) { console.error("\nRe-run with --yes to proceed."); process.exit(2); }

  await admin(async (c) => {
    await c.query(`CREATE DATABASE ${ident(scratch)}${owner ? ` OWNER ${ident(owner)}` : ""} ENCODING 'UTF8' TEMPLATE template0`);
    await c.query(`REVOKE ALL ON DATABASE ${ident(scratch)} FROM PUBLIC`);
    if (owner) await c.query(`GRANT CONNECT, TEMP ON DATABASE ${ident(scratch)} TO ${ident(owner)}`);
    await c.query(`ALTER DATABASE ${ident(scratch)} SET timezone TO 'Asia/Kolkata'`);
  });
  if (owner) await admin(async (c) => { await c.query(`REVOKE ALL ON SCHEMA public FROM PUBLIC`); await c.query(`ALTER SCHEMA public OWNER TO ${ident(owner!)}`); }, scratch);

  try {
    const roleArgs = owner ? [`--role=${owner}`] : [];
    await run("pg_restore", ["--no-owner", "--no-privileges", "--exit-on-error", ...roleArgs, `--dbname=${adminUrl(scratch)}`, file], { timeout: 60 * 60e3 });
  } catch (e) {
    console.error("pg_restore failed — live database untouched. Scratch DB dropped.");
    await admin((c) => c.query(`DROP DATABASE IF EXISTS ${ident(scratch)}`));
    throw e;
  }

  const hadLive = await admin(async (c) => {
    const exists = (await c.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName])).rowCount! > 0;
    if (exists) {
      await c.query("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()", [dbName]);
      await c.query(`ALTER DATABASE ${ident(dbName)} RENAME TO ${ident(previous)}`);
    }
    await c.query(`ALTER DATABASE ${ident(scratch)} RENAME TO ${ident(dbName)}`);
    return exists;
  });
  console.log(`\nDone. Live database ${dbName} now holds the backup.${hadLive ? ` Previous copy kept as ${previous}.` : ""}`);
  console.log(`Run \`npm run db:migrate${slug ? ` -- --tenant ${slug}` : ""}\` if the backup predates the current schema.`);
  if (hadLive) console.log(`When satisfied: psql -c 'DROP DATABASE "${previous}"'`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => controlPool().end().catch(() => {}));
