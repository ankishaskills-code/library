import { desc, eq } from "drizzle-orm";
import QRCode from "qrcode";
import { FileText } from "lucide-react";
import { studentPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { studentBalance } from "@/server/services/fees";
import { getGatewayConfig } from "@/server/services/gateway";
import { Card, CardBody, CardHeader, StatusBadge, EmptyState, Alert } from "@/components/ui";
import { fmtDate, fmtDateTime, inr, titleCase } from "@/lib/format";
import { today } from "@/lib/time";
import { PayOnline } from "./pay-online";

export const dynamic = "force-dynamic";

export default async function StudentFees({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const id = s.student.id;
  const [bal, charges, payments, gw] = await Promise.all([
    studentBalance(s.db, id),
    s.db.select().from(t.charges).where(eq(t.charges.studentId, id)).orderBy(desc(t.charges.dueDate)).limit(50),
    s.db.select().from(t.payments).where(eq(t.payments.studentId, id)).orderBy(desc(t.payments.createdAt)).limit(50),
    getGatewayConfig(s.db),
  ]);
  const online = !!gw?.enabled && hasFeature(s, "online_payments");
  const f = s.settings.fees;
  const upi = f.upiId && bal.due > 0 ? `upi://pay?pa=${encodeURIComponent(f.upiId)}&pn=${encodeURIComponent(f.upiPayeeName || s.tenant.name)}&am=${bal.due.toFixed(2)}&cu=INR&tn=${encodeURIComponent(`Fees ${s.student.studentCode}`)}` : null;
  const upiQr = upi ? await QRCode.toString(upi, { type: "svg", margin: 1 }) : null;
  const d = today();
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Fees</h1>
      <Card><CardBody className="space-y-3">
        <div className="flex items-end justify-between"><div><p className="text-sm text-muted">Total due</p><p className="text-3xl font-bold">{inr(bal.due)}</p></div>{bal.credit > 0 && <p className="text-sm text-emerald-600">Advance credit {inr(bal.credit)}</p>}</div>
        {bal.overdue > 0 && <Alert tone="red">{inr(bal.overdue)} is overdue. Please pay to avoid late fees.</Alert>}
        {bal.due > 0 && online && <PayOnline slug={slug} due={bal.due} color={s.settings.branding.primaryColor} />}
        {upiQr && (
          <div className="rounded-xl border border-line p-3 text-center">
            <p className="text-sm font-medium">Pay by UPI to {f.upiId}</p>
            <div className="mx-auto my-2 w-44 rounded-lg bg-white p-1 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: upiQr }} />
            <a href={upi!} className="text-sm text-brand">Open UPI app</a>
            <p className="mt-2 text-xs text-muted">After paying, show the UTR/reference at the front desk. The library confirms UPI payments manually before issuing a receipt.</p>
          </div>
        )}
        {bal.due > 0 && !online && !upiQr && <p className="text-sm text-muted">Please pay at the library front desk.</p>}
      </CardBody></Card>

      <Card>
        <CardHeader title="Charges" />
        {charges.length === 0 ? <EmptyState title="No charges" /> : (
          <div className="divide-y divide-line">{charges.map((c) => {
            const out = Number(c.amount) - Number(c.discount) - Number(c.paidAmount);
            return <div key={c.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0"><span className="block truncate">{c.description}</span><span className="text-xs text-muted">Due {fmtDate(c.dueDate)}{Number(c.discount) > 0 ? ` · discount ${inr(c.discount)}` : ""}</span></span>
              <span className="text-right">{inr(Number(c.amount) - Number(c.discount))}<span className="block"><StatusBadge status={(c.status === "unpaid" || c.status === "partial") && c.dueDate < d ? "overdue" : c.status} /></span>{out > 0 && c.status === "partial" && <span className="block text-xs text-muted">{inr(out)} left</span>}</span>
            </div>;
          })}</div>)}
      </Card>

      <Card>
        <CardHeader title="Payments & receipts" />
        {payments.length === 0 ? <EmptyState title="No payments yet" /> : (
          <div className="divide-y divide-line">{payments.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span>{inr(p.amount)} · {titleCase(p.mode)}<span className="block text-xs text-muted">{fmtDateTime(p.paidAt ?? p.createdAt)} · {p.txnId}</span></span>
              <span className="flex items-center gap-2"><StatusBadge status={p.status} />{p.receiptNo && <a href={`/api/t/${slug}/student/receipts/${p.id}`} target="_blank" className="text-brand" aria-label="Download receipt"><FileText className="h-5 w-5" /></a>}</span>
            </div>
          ))}</div>)}
      </Card>
    </div>
  );
}
