import Link from "next/link";
import { Building2, Plus } from "lucide-react";
import { adminPage } from "@/server/auth/context";
import { listTenants } from "@/server/services/tenants";
import { Card, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState, LinkButton, Input, Select, Button } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Libraries({ searchParams }: { searchParams: Promise<{ status?: string; q?: string }> }) {
  await adminPage(["super_admin", "support"]);
  const sp = await searchParams;
  let rows = await listTenants({ status: sp.status && sp.status !== "failed" ? sp.status : undefined, q: sp.q });
  if (sp.status === "failed") rows = rows.filter((r) => r.tenant.provisionStatus === "failed");
  return (
    <>
      <PageHeader title="Libraries" description="All registered tenants. Each has an isolated database." actions={<LinkButton href="/admin/libraries/new"><Plus className="h-4 w-4" />Create library</LinkButton>} />
      <Card>
        <form className="flex flex-wrap gap-2 border-b border-line p-4">
          <Input name="q" defaultValue={sp.q} placeholder="Search name, city or Library ID" className="max-w-xs" />
          <Select name="status" defaultValue={sp.status ?? ""} className="w-44"><option value="">All statuses</option><option value="active">Active</option><option value="pending">Pending approval</option><option value="suspended">Suspended</option><option value="rejected">Rejected</option><option value="failed">DB failed</option></Select>
          <Button variant="outline">Filter</Button>
        </form>
        {rows.length === 0 ? <EmptyState icon={Building2} title="No libraries found" /> : (
          <Table><THead><tr><Th>Library</Th><Th>Owner</Th><Th>Plan</Th><Th>Students</Th><Th>Subscription ends</Th><Th>Status</Th><Th>DB</Th></tr></THead><tbody>
            {rows.map(({ tenant: t, stats, sub, plan }) => (
              <Tr key={t.id}>
                <Td><Link href={`/admin/libraries/${t.id}`} className="font-medium hover:text-brand">{t.name}</Link><p className="text-xs text-muted"><Badge>{t.libraryCode}</Badge> {t.city}, {t.state}</p></Td>
                <Td>{t.ownerName}<p className="text-xs text-muted">{t.mobile}</p></Td>
                <Td>{plan?.name ?? "—"} {sub && <StatusBadge status={sub.status} />}</Td>
                <Td>{stats?.activeStudents ?? 0}<span className="text-xs text-muted"> / {stats?.students ?? 0}</span></Td>
                <Td>{sub ? fmtDate(sub.endsAt) : "—"}</Td>
                <Td><StatusBadge status={t.status} /></Td>
                <Td><StatusBadge status={t.provisionStatus} /></Td>
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
    </>
  );
}
