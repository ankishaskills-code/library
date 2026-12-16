import Link from "next/link";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { Receipt, AlertCircle, IndianRupee, FileText, Wallet } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { feeSummary } from "@/server/services/fees";
import { Card, CardHeader, CardBody, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, EmptyState, LinkButton, Input, Select, Button, Stat } from "@/components/ui";
import { fmtDateTime, inr, titleCase } from "@/lib/format";
import { monthStart, today } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Fees({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ from?: string; to?: string; mode?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug, ["fees.view", "fees.collect"]);
  const valid = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
  const from = valid(sp.from) ?? monthStart(), to = valid(sp.to) ?? today();
  const conds = [gte(sql`(${t.payments.createdAt} at time zone 'Asia/Kolkata')::date`, from), lte(sql`(${t.payments.createdAt} at time zone 'Asia/Kolkata')::date`, to)];
  if (sp.mode && ["cash", "upi", "bank_transfer", "card", "online"].includes(sp.mode)) conds.push(eq(t.payments.mode, sp.mode));
  const [sum, payments, staff] = await Promise.all([
    feeSummary(s.db),
    s.db.select({ p: t.payments, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode } }).from(t.payments).innerJoin(t.students, eq(t.students.id, t.payments.studentId)).where(and(...conds)).orderBy(desc(t.payments.createdAt)).limit(300),
    s.db.select({ id: t.staff.id, name: t.staff.name }).from(t.staff),
  ]);
  const staffName = Object.fromEntries(staff.map((x) => [x.id, x.name]));
  const b = `/l/${slug}/dashboard`;
  const periodTotal = payments.filter((x) => x.p.status === "success" || x.p.status === "partially_refunded").reduce((a, x) => a + Number(x.p.amount) - Number(x.p.refundedAmount), 0);
  return (
    <>
      <PageHeader title="Fees & payments" actions={<>
        <LinkButton variant="outline" href={`${b}/fees/dues`}><AlertCircle className="h-4 w-4" />Dues</LinkButton>
        {s.permissions.has("fees.collect") && <LinkButton href={`${b}/fees/collect`}><Receipt className="h-4 w-4" />Collect fee</LinkButton>}
      </>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Today" value={inr(sum.collectionToday)} icon={IndianRupee} tone="green" />
        <Stat label="This month" value={inr(sum.collectionMonth)} icon={Wallet} tone="violet" />
        <Stat label="Pending" value={inr(sum.pending)} icon={Receipt} tone="amber" href={`${b}/fees/dues`} />
        <Stat label="Overdue" value={inr(sum.overdue)} sub={`${sum.overdueStudents} students`} icon={AlertCircle} tone="red" href={`${b}/fees/dues`} />
      </div>
      {sum.byMode.length > 0 && (
        <Card className="mb-6"><CardHeader title="This month by payment mode" /><CardBody className="flex flex-wrap gap-6">
          {sum.byMode.map((m) => <div key={m.mode}><p className="text-xs uppercase text-muted">{titleCase(m.mode)}</p><p className="text-lg font-semibold tabular-nums">{inr(m.total)}</p><p className="text-xs text-muted">{m.count} payments</p></div>)}
        </CardBody></Card>
      )}
      <Card>
        <form className="flex flex-wrap items-end gap-2 border-b border-line p-4">
          <label className="text-xs text-muted">From<Input type="date" name="from" defaultValue={from} /></label>
          <label className="text-xs text-muted">To<Input type="date" name="to" defaultValue={to} /></label>
          <Select name="mode" defaultValue={sp.mode ?? ""} className="w-40"><option value="">All modes</option><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="card">Card</option><option value="online">Online</option></Select>
          <Button variant="outline">Show</Button>
          <span className="ml-auto text-sm">Net collected: <b>{inr(periodTotal)}</b></span>
        </form>
        {payments.length === 0 ? <EmptyState icon={Receipt} title="No payments in this period" /> : (
          <Table><THead><tr><Th>Receipt</Th><Th>Student</Th><Th>Date</Th><Th>Amount</Th><Th>Mode</Th><Th>Received by</Th><Th>Status</Th><Th /></tr></THead><tbody>
            {payments.map(({ p, student }) => (
              <Tr key={p.id}>
                <Td><span className="font-medium">{p.receiptNo ? `#${p.receiptNo}` : "—"}</span><p className="font-mono text-xs text-muted">{p.txnId}</p></Td>
                <Td><Link className="hover:text-brand" href={`${b}/students/${student.id}?tab=fees`}>{student.fullName}</Link><p className="text-xs text-muted">{student.studentCode}</p></Td>
                <Td>{fmtDateTime(p.paidAt ?? p.createdAt)}</Td>
                <Td>{inr(p.amount)}{Number(p.refundedAmount) > 0 && <p className="text-xs text-red-600">−{inr(p.refundedAmount)}</p>}{Number(p.unallocated) > 0 && <p className="text-xs text-muted">{inr(p.unallocated)} advance</p>}</Td>
                <Td>{titleCase(p.mode)}{p.reference && <p className="text-xs text-muted">{p.reference}</p>}</Td>
                <Td className="text-sm">{p.receivedBy ? staffName[p.receivedBy] ?? "—" : p.gateway ? "Online" : "—"}</Td>
                <Td><StatusBadge status={p.status} /></Td>
                <Td>{p.receiptNo && <LinkButton size="sm" variant="ghost" href={`/api/t/${slug}/payments/${p.id}/receipt`} target="_blank" prefetch={false}><FileText className="h-4 w-4" /></LinkButton>}</Td>
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
    </>
  );
}
