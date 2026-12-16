/**
 * PERMANENTLY deletes a library's database and role. CLI only — never exposed in the web UI.
 *   npm run tenant:drop -- --tenant <slug> --confirm <slug>
 * Take a backup first (npm run backup). The control-DB record is kept (status "deleted") for
 * billing/audit history; the slug therefore stays reserved.
 */
import { eq } from "drizzle-orm";
import { getTenantBySlug } from "@/server/db/tenant";
import { dropTenantDatabase } from "@/server/db/provision";
import { controlDb, controlPool, c } from "@/server/db/control";

const arg = (k: string) => { const i = process.argv.indexOf(`--${k}`); return i > -1 ? process.argv[i + 1] : undefined; };

async function main() {
  const slug = arg("tenant");
  if (!slug || arg("confirm") !== slug) { console.error("usage: npm run tenant:drop -- --tenant <slug> --confirm <slug>"); process.exit(2); }
  const t = await getTenantBySlug(slug);
  if (!t) throw new Error(`unknown library: ${slug}`);
  await dropTenantDatabase(t);
  await controlDb().update(c.tenants).set({ status: "deleted", statusReason: "database dropped via CLI", provisionStatus: "dropped" }).where(eq(c.tenants.id, t.id));
  await controlDb().insert(c.platformAuditLogs).values({ actorType: "system", action: "tenant.dropped", tenantId: t.id, entity: "tenant", entityId: t.id }).catch(() => {});
  console.log(`Dropped database ${t.dbName} and role ${t.dbUser} for ${slug}.`);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; })
  .finally(() => controlPool().end().catch(() => {}));
