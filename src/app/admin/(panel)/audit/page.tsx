import { desc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { Card, PageHeader, Table, THead, Th, Tr, Td, Badge } from "@/components/ui";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function Audit() {
  await adminPage(["super_admin"]);
  const logs = await controlDb().select().from(c.platformAuditLogs).orderBy(desc(c.platformAuditLogs.createdAt)).limit(300);
  return (
    <>
      <PageHeader title="Platform activity logs" description="Every platform-level action (registrations, approvals, subscription changes, support access, content review)." />
      <Card><Table><THead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Tenant</Th><Th>Data</Th><Th>IP</Th></tr></THead><tbody>
        {logs.map((l) => <Tr key={l.id}><Td className="whitespace-nowrap">{fmtDateTime(l.createdAt)}</Td><Td><Badge>{l.actorType}</Badge></Td><Td className="font-medium">{l.action}</Td><Td className="font-mono text-xs">{l.tenantId?.slice(0, 8) ?? "—"}</Td><Td className="max-w-xs truncate font-mono text-xs text-muted">{l.data ? JSON.stringify(l.data) : ""}</Td><Td className="text-xs">{l.ip}</Td></Tr>)}
      </tbody></Table></Card>
    </>
  );
}
