import "server-only";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import { eq } from "drizzle-orm";
import { controlDb, c } from "@/server/db/control";
import { env } from "@/server/env";

const run = promisify(execFile);

/** Connection URL for a given DB name using the provisioning (admin) credentials. */
function adminUrl(db: string) { const u = new URL(env().PROVISION_DATABASE_URL); u.pathname = `/${db}`; return u.toString(); }

/**
 * Nightly logical backups with pg_dump (custom format, compressed): one file per database so a
 * single library can be restored without touching any other tenant.
 *   <BACKUP_DIR>/<YYYY-MM-DD>/control.dump
 *   <BACKUP_DIR>/<YYYY-MM-DD>/tenant_<slug>.dump
 * Retention: BACKUP_RETENTION_DAYS (default 14). Copy the directory off-site (rclone/S3) — see docs/BACKUP.md.
 */
export async function runBackup() {
  const day = new Date().toISOString().slice(0, 10);
  const dir = path.resolve(env().BACKUP_DIR, day);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const ctrlName = new URL(env().CONTROL_DATABASE_URL).pathname.slice(1);
  const out: { db: string; file: string; bytes?: number; error?: string }[] = [];
  const dump = async (db: string, file: string) => {
    const target = path.join(dir, file);
    try {
      await run("pg_dump", ["--format=custom", "--compress=6", "--no-owner", "--no-privileges", `--file=${target}`, `--dbname=${adminUrl(db)}`], { timeout: 30 * 60e3 });
      out.push({ db, file: target, bytes: (await fs.stat(target)).size });
    } catch (e) { out.push({ db, file: target, error: e instanceof Error ? e.message.split("\n")[0] : String(e) }); }
  };
  await dump(ctrlName, "control.dump");
  const tenants = await controlDb().select().from(c.tenants).where(eq(c.tenants.provisionStatus, "ready"));
  for (const t of tenants) await dump(t.dbName, `tenant_${t.slug}.dump`);
  // retention
  const keep = Number(process.env.BACKUP_RETENTION_DAYS || 14);
  const cutoff = Date.now() - keep * 86400e3;
  for (const d of await fs.readdir(path.resolve(env().BACKUP_DIR)).catch(() => [] as string[])) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).getTime() < cutoff) await fs.rm(path.resolve(env().BACKUP_DIR, d), { recursive: true, force: true });
  }
  return { dir, files: out.length, failed: out.filter((o) => o.error).length, details: out };
}
