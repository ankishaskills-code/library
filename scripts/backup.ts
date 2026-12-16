/**
 * Manual backup: one pg_dump file per database (control + every ready tenant).
 *   npm run backup
 * The worker also runs this nightly (see src/worker/jobs.ts). See docs/BACKUP.md.
 */
import { runBackup } from "@/worker/backup";
import { controlPool } from "@/server/db/control";

runBackup()
  .then((r) => {
    for (const d of r.details) console.log(`${d.error ? "FAIL" : "ok  "} ${d.db.padEnd(32)} ${d.error ?? `${((d.bytes ?? 0) / 1024).toFixed(1)} KiB  ${d.file}`}`);
    console.log(`\n${r.files - r.failed}/${r.files} databases backed up to ${r.dir}`);
    process.exitCode = r.failed ? 1 : 0;
  })
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => controlPool().end().catch(() => {}));
