import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { Card, CardHeader, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, EmptyState } from "@/components/ui";
import { fmtDate, inr } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function Subscriptions() {
  await adminPage(["super_admin"]);
  const cdb = controlDb();
  const subs = await cdb.select({ s: c.subscriptions, t: c.tenants, p: c.subscriptionPlans }).from(c.subscriptions).innerJoin(c.tenants, eq(c.tenants.id, c.subscriptions.tenantId)).innerJoin(c.subscriptionPlans, eq(c.subscriptionPlans.id, c.subscriptions.planId)).where(eq(c.subscriptions.isCurrent, true)).orderBy(c.subscriptions.endsAt);
  const pays = await cdb.select({ p: c.subscriptionPayments, t: c.tenants }).from(c.subscriptionPayments).innerJoin(c.tenants, eq(c.tenants.id, c.subscriptionPayments.tenantId)).orderBy(desc(c.subscriptionPayments.paidAt)).limit(100);
  return (
    <>
      <PageHeader title="Subscriptions" description="Current subscription of every library and the subscription payment history." />
      <Card><CardHeader title="Current subscriptions" />
        <Table><THead><tr><Th>Library</Th><Th>Plan</Th><Th>Cycle</Th><Th>Ends</Th><Th>Amount</Th><Th>Status</Th></tr></THead><tbody>
          {subs.map(({ s, t, p }) => <Tr key={s.id}><Td><Link className="font-medium hover:text-brand" href={`/admin/libraries/${t.id}`}>{t.name}</Link></Td><Td>{p.name}</Td><Td>{s.cycle}</Td><Td>{fmtDate(s.endsAt)}</Td><Td>{inr(s.amount)}</Td><Td><StatusBadge status={s.endsAt < new Date() ? "expired" : s.status} /></Td></Tr>)}
        </tbody></Table></Card>
      <Card className="mt-6"><CardHeader title="Payment history" />
        {pays.length === 0 ? <EmptyState title="No subscription payments recorded yet" description="Record payments when assigning a subscription on a library's page." /> :
        <Table><THead><tr><Th>Date</Th><Th>Library</Th><Th>Txn</Th><Th>Mode</Th><Th>Amount</Th></tr></THead><tbody>
          {pays.map(({ p, t }) => <Tr key={p.id}><Td>{fmtDate(p.paidAt)}</Td><Td>{t.name}</Td><Td className="font-mono text-xs">{p.txnId}</Td><Td>{p.mode}</Td><Td>{inr(p.amount)}</Td></Tr>)}
        </tbody></Table>}</Card>
    </>
  );
}
