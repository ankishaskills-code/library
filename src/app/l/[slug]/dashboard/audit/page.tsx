import { and, desc, eq, ilike, or, SQL } from "drizzle-orm";
import { ScrollText } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Card, PageHeader, Table, THead, Th, Tr, Td, Badge, EmptyState, Input, Button } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Audit({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; entity?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug, "audit.view");
  const conds: SQL[] = [];
  if (sp.entity) conds.push(eq(t.auditLogs.entityId, sp.entity.slice(0, 64)));
  if (sp.q) conds.push(or(ilike(t.auditLogs.action, `%${sp.q}%`), ilike(t.auditLogs.actorName, `%${sp.q}%`))!);
  const rows = await s.db.select().from(t.auditLogs).where(conds.length ? and(...conds) : undefined).orderBy(desc(t.auditLogs.createdAt)).limit(500);
  return (
    <>
      <PageHeader title="Activity log" description="Every staff action, attendance correction, payment, refund and support-access session is recorded here. Entries cannot be edited." />
      <Card>
        <form className="flex gap-2 border-b border-line p-4"><Input name="q" defaultValue={sp.q} placeholder="Action or staff name" className="max-w-xs" />{sp.entity && <input type="hidden" name="entity" value={sp.entity} />}<Button variant="outline">Filter</Button></form>
        {rows.length === 0 ? <EmptyState icon={ScrollText} title="No activity" /> : (
          <Table><THead><tr><Th>When</Th><Th>Who</Th><Th>Action</Th><Th>Entity</Th><Th>Details</Th><Th>IP</Th></tr></THead><tbody>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="whitespace-nowrap">{fmtDateTime(r.createdAt)}</Td>
                <Td>{r.actorName ?? "—"}{r.actorType !== "staff" && <Badge tone={r.actorType === "platform_support" ? "red" : "gray"} className="ml-1">{r.actorType.replace("_", " ")}</Badge>}</Td>
                <Td className="font-mono text-xs">{r.action}</Td>
                <Td className="text-xs">{r.entity}</Td>
                <Td className="max-w-sm"><code className="line-clamp-2 break-all text-[11px] text-muted">{r.data ? JSON.stringify(r.data) : ""}</code></Td>
                <Td className="text-xs text-muted">{r.ip}</Td>
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
    </>
  );
}
