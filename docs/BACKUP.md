# Backup & restore

## What is backed up

| Item | How | Where |
|---|---|---|
| Control DB | `pg_dump --format=custom` | `BACKUP_DIR/<YYYY-MM-DD>/control.dump` |
| Each library DB | `pg_dump --format=custom`, **one file per library** | `BACKUP_DIR/<YYYY-MM-DD>/tenant_<slug>.dump` |
| Uploaded files (photos, documents, logos) | file copy (you set this up) | `STORAGE_DIR` |
| `MASTER_ENCRYPTION_KEY`, `SESSION_SECRET` | **offline**, e.g. a password manager | never next to the dumps |

> Without `MASTER_ENCRYPTION_KEY` a restored control DB cannot decrypt the library DB passwords or gateway
> secrets. Keep it safe and separate.

- **Schedule:** the worker runs the backup **nightly at 01:30 IST**. Run it manually with `npm run backup`
  (with Docker: `docker compose exec worker npm run backup`).
- **Retention:** dumps older than `BACKUP_RETENTION_DAYS` (default 14) are deleted.
- **Status:** each run is recorded in Admin → Jobs; a failed library is reported without stopping the others.

## Off-site copies (strongly recommended)

Local dumps do not survive the loss of the VPS. Sync them, plus the uploads, to object storage
(Backblaze B2, Wasabi, AWS S3, Cloudflare R2) with [rclone](https://rclone.org). Configure it once with
`rclone config`, then add to the crontab:

```cron
15 3 * * * rclone sync /var/backups/granth remote:granth-backups/db --max-age 15d
30 3 * * * rclone sync /var/lib/granth/storage remote:granth-backups/storage
```

Encrypt at rest: either enable bucket encryption or use an rclone `crypt` remote. The dumps contain
students' personal data.

## Restore one library

This never touches other libraries. The script restores into a scratch database owned by the library's own
role, then swaps it in, **keeping the previous database** under a `_pre<timestamp>` name for rollback.

```bash
npm run restore -- --tenant saraswati --file /var/backups/granth/2026-12-15/tenant_saraswati.dump
```

Without `--yes` it only prints the plan. Add `--yes` to run it.

- **Downtime:** the library is unavailable for the few seconds of the swap. Open connections to that one database are closed.
- **Older backups:** if the backup predates the current schema, run `npm run db:migrate -- --tenant saraswati` afterwards.
- **Clean-up:** once verified, drop the old copy:

  ```bash
  psql -c 'DROP DATABASE "granth_t_saraswati_xxxx_pre20261216…"'
  ```

## Restore the control DB

Stop the worker first, so no jobs run mid-swap. Then:

```bash
npm run restore -- --control --file /var/backups/granth/2026-12-15/control.dump --yes
```

Then restart the web process. The tenant list, subscriptions and admin accounts return to the backup's state.
Libraries registered after that backup still have their databases, but no control record; re-create them
from their dumps or contact support.

## Full disaster recovery (new server)

1. Provision the server as in DEPLOYMENT.md with the **same** `MASTER_ENCRYPTION_KEY` and `SESSION_SECRET`.
2. Fetch the latest backup folder and the uploads (`rclone copy …`).
3. Create the empty control DB:

   ```bash
   npm run db:migrate
   ```

4. Restore the control DB from `control.dump`, as in the previous section.
5. Restore each library. When the library's role or database does not exist yet on the new server, the
   script recreates them using the credentials stored (encrypted) in the control DB:

   ```bash
   for f in /var/backups/granth/<date>/tenant_*.dump; do s=$(basename "$f" .dump); npm run restore -- --tenant "${s#tenant_}" --file "$f" --yes; done
   ```

6. Copy the uploads back to `STORAGE_DIR`, start web and worker, and spot-check a library and a student login.

## Test your backups

At least monthly, restore one library dump on a staging machine and open it. A backup that was never
restored is a hope, not a backup. The restore procedure was verified during development by modifying a
demo library, restoring it and running the full isolation and workflow test suite against the result.
