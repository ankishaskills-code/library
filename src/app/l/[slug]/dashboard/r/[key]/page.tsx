import { notFound } from "next/navigation";
import { RESOURCES } from "@/lib/resources";
import { staffPage } from "@/server/auth/context";
import { PageHeader } from "@/components/ui";
import { ResourceSection } from "@/components/resource-section";

export const dynamic = "force-dynamic";

export default async function ResourcePage({ params }: { params: Promise<{ slug: string; key: string }> }) {
  const { slug, key } = await params;
  const def = RESOURCES[key];
  if (!def) notFound();
  const s = await staffPage(slug, [def.perm, ...(def.readPerm ?? [])]);
  return (<><PageHeader title={def.title} /><ResourceSection s={s} resource={key} /></>);
}
