import { RESOURCES } from "@/lib/resources";
import { hasFeature, type StaffContext } from "@/server/auth/context";
import { listResource } from "@/server/services/resources";
import { Alert } from "./ui";
import { ResourceTable } from "./resource-page";

/** Server wrapper: loads rows with the same access checks as the API, then renders the generic table. */
export async function ResourceSection({ s, resource }: { s: StaffContext; resource: string }) {
  const def = RESOURCES[resource];
  if (!def) return null;
  if (def.feature && !hasFeature(s, def.feature)) return <Alert tone="amber">{def.title} is not included in your current plan.</Alert>;
  const canRead = s.permissions.has(def.perm) || def.readPerm?.some((p) => s.permissions.has(p));
  if (!canRead) return <Alert tone="amber">You don&apos;t have access to {def.title.toLowerCase()}.</Alert>;
  const rows = await listResource(s, resource);
  return <ResourceTable resource={resource} slug={s.tenant.slug} rows={rows as never} canWrite={s.permissions.has(def.perm)} />;
}
