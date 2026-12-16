import { staffPage } from "@/server/auth/context";
import { PageHeader } from "@/components/ui";
import { Collect } from "./collect";

export const dynamic = "force-dynamic";

export default async function CollectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await staffPage(slug, "fees.collect");
  return (<><PageHeader title="Collect fee" back={`/l/${slug}/dashboard/fees`} /><Collect slug={slug} /></>);
}
