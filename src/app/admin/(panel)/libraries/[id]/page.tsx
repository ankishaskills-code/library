import { notFound } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { tenantDbHealth } from "@/server/db/provision";
import { Card, CardHeader, CardBody, PageHeader, StatusBadge, Badge, Table, THead, Th, Tr, Td, Field, Input, Select, Textarea, Alert } from "@/components/ui";
import { ActionButton, ApiForm } from "@/components/ui/client";
import { fmtDate, fmtDateTime, inr } from "@/lib/format";
import { FEATURES } from "@/lib/features";

export const dynamic = "force-dynamic";

export default async function LibraryDetail({ params }: { params: Promise<{ id: string }> }) {
  const admin = await adminPage(["super_admin", "support"]);
  const { id } = await params;
  const cdb = controlDb();
  const [tenant] = await cdb.select().from(c.tenants).where(eq(c.tenants.id, id));
  if (!tenant) notFound();
  const [stats] = await cdb.select().from(c.tenantStats).where(eq(c.tenantStats.tenantId, id));
  const subs = await cdb.select({ s: c.subscriptions, p: c.subscriptionPlans }).from(c.subscriptions).innerJoin(c.subscriptionPlans, eq(c.subscriptionPlans.id, c.subscriptions.planId)).where(eq(c.subscriptions.tenantId, id)).orderBy(desc(c.subscriptions.createdAt));
  const payments = await cdb.select().from(c.subscriptionPayments).where(eq(c.subscriptionPayments.tenantId, id)).orderBy(desc(c.subscriptionPayments.paidAt));
  const plans = await cdb.select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.isActive, true)).orderBy(asc(c.subscriptionPlans.sortOrder));
  const grants = await cdb.select().from(c.supportAccessGrants).where(and(eq(c.supportAccessGrants.tenantId, id), eq(c.supportAccessGrants.adminId, admin.id))).orderBy(desc(c.supportAccessGrants.createdAt)).limit(5);
  const logs = await cdb.select().from(c.platformAuditLogs).where(eq(c.platformAuditLogs.tenantId, id)).orderBy(desc(c.platformAuditLogs.createdAt)).limit(15);
  const health = tenant.provisionStatus === "ready" ? await tenantDbHealth(tenant) : null;
  const current = subs.find((x) => x.s.isCurrent);
  const sa = admin.role === "super_admin";
  return (
    <>
      <PageHeader back="/admin/libraries" title={tenant.name} description={<><Badge>{tenant.libraryCode}</Badge> · /l/{tenant.slug} · registered {fmtDate(tenant.createdAt)}</>}
        actions={sa && <>
          {tenant.status === "pending" && <><ActionButton url={`/api/admin/tenants/${id}/status`} body={{ status: "active" }} variant="primary">Approve</ActionButton><ActionButton url={`/api/admin/tenants/${id}/status`} body={{ status: "rejected" }} prompt="Reason for rejection" variant="danger">Reject</ActionButton></>}
          {tenant.status === "active" && <ActionButton url={`/api/admin/tenants/${id}/status`} body={{ status: "suspended" }} prompt="Reason for suspension (shown to library)" variant="danger">Suspend</ActionButton>}
          {(tenant.status === "suspended" || tenant.status === "rejected") && <ActionButton url={`/api/admin/tenants/${id}/status`} body={{ status: "active" }} variant="primary">Reactivate</ActionButton>}
        </>} />
      {tenant.statusReason && <div className="mb-4"><Alert tone="amber" title="Status note">{tenant.statusReason}</Alert></div>}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Profile" />
          <CardBody className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            {[["Owner", tenant.ownerName], ["Mobile", tenant.mobile], ["Email", tenant.email], ["Address", `${tenant.address}, ${tenant.city}, ${tenant.state} - ${tenant.pinCode}`], ["Seats", tenant.seatCount], ["Hours", `${tenant.openingTime} – ${tenant.closingTime}`], ["GSTIN", tenant.gstNumber ?? "—"], ["Status", <StatusBadge key="s" status={tenant.status} />]].map(([k, v]) => (
              <div key={String(k)}><p className="text-xs text-muted">{k}</p><p className="font-medium">{v}</p></div>))}
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Tenant database" />
          <CardBody className="space-y-2 text-sm">
            <p><span className="text-muted">Database:</span> <code>{tenant.dbName}</code></p>
            <p><span className="text-muted">Provisioning:</span> <StatusBadge status={tenant.provisionStatus} /></p>
            <p><span className="text-muted">Schema:</span> {tenant.schemaVersion ?? "—"} <span className="text-xs text-muted">({fmtDateTime(tenant.lastMigratedAt)})</span></p>
            {health && <p><span className="text-muted">Health:</span> {health.ok ? <Badge tone="green">reachable · {health.latencyMs}ms · {((health.sizeBytes ?? 0) / 1048576).toFixed(1)} MB</Badge> : <Badge tone="red">{health.error}</Badge>}</p>}
            {tenant.provisionError && <Alert tone="red">{tenant.provisionError}</Alert>}
            {sa && tenant.provisionStatus === "ready" && <ActionButton url={`/api/admin/tenants/${id}/migrate`}>Run migrations</ActionButton>}
            {sa && tenant.provisionStatus === "failed" && <ActionButton url={`/api/admin/tenants/${id}/reprovision`} prompt="Set a new owner password (min 8 chars, letters+numbers)" promptKey="ownerPassword">Retry provisioning</ActionButton>}
            <hr className="border-line" />
            <p className="text-xs text-muted">Aggregates (no personal data)</p>
            <p>Students: <b>{stats?.students ?? 0}</b> ({stats?.activeStudents ?? 0} active) · Staff: <b>{stats?.staff ?? 0}</b></p>
            <p>Today: <b>{stats?.todayAttendance ?? 0}</b> check-ins · Month: <b>{inr(stats?.monthCollection ?? 0)}</b></p>
          </CardBody>
        </Card>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Subscription" description={current ? `${current.p.name} · ${current.s.cycle} · ends ${fmtDate(current.s.endsAt)}` : "No subscription"} />
          <CardBody>
            {current && <p className="mb-4 text-sm text-muted">Features: {current.p.features.map((f) => FEATURES[f as keyof typeof FEATURES] ?? f).join(", ")}</p>}
            {sa && <ApiForm action={`/api/admin/tenants/${id}/subscription`} submitLabel="Assign / change subscription" successMessage="Subscription updated">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Plan"><Select name="planId" defaultValue={current?.p.id}>{plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
                <Field label="Cycle"><Select name="cycle" defaultValue="monthly"><option value="trial">Trial</option><option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="half_yearly">Half-yearly</option><option value="yearly">Yearly</option></Select></Field>
                <Field label="Custom end date" hint="Leave blank to use the cycle length"><Input type="date" name="endsAt" data-nullable="" /></Field>
                <Field label="Amount (₹)" hint="Blank = plan price"><Input type="number" name="amount" data-type="number" min={0} /></Field>
                <Field label="Payment mode"><Select name="paymentMode"><option value="">Not paid yet</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="cash">Cash</option><option value="online">Online</option></Select></Field>
                <Field label="Reference"><Input name="paymentRef" /></Field>
              </div>
              <Field label="Notes"><Input name="notes" /></Field>
            </ApiForm>}
          </CardBody>
          <Table><THead><tr><Th>Plan</Th><Th>Cycle</Th><Th>Period</Th><Th>Amount</Th><Th>Status</Th></tr></THead><tbody>
            {subs.map(({ s, p }) => <Tr key={s.id}><Td>{p.name}{s.isCurrent && <Badge tone="brand" className="ml-1">current</Badge>}</Td><Td>{s.cycle}</Td><Td>{fmtDate(s.startsAt)} – {fmtDate(s.endsAt)}</Td><Td>{inr(s.amount)}</Td><Td><StatusBadge status={s.status} /></Td></Tr>)}
          </tbody></Table>
          {payments.length > 0 && <div className="border-t border-line p-4 text-sm"><p className="mb-2 font-medium">Payments</p>{payments.map((p) => <p key={p.id} className="text-muted">{fmtDate(p.paidAt)} · {p.txnId} · {inr(p.amount)} · {p.mode}</p>)}</div>}
        </Card>
        <div className="space-y-6">
          <Card>
            <CardHeader title="Support access" description="Requires the library owner's explicit, time-limited approval. Every action is audited in both logs." />
            <CardBody className="space-y-4">
              <ApiForm action="/api/admin/support-access" submitLabel="Request access" successMessage="Request sent to owner" extra={{ tenantId: id }} resetOnSuccess>
                <Field label="Reason (visible to owner)"><Textarea name="reason" required minLength={10} className="min-h-16" /></Field>
              </ApiForm>
              {grants.map((g) => (
                <div key={g.id} className="flex items-center justify-between gap-3 rounded-lg border border-line p-3 text-sm">
                  <div><StatusBadge status={g.status} /> <span className="text-muted">{fmtDateTime(g.createdAt)}</span><p className="line-clamp-1">{g.reason}</p>{g.expiresAt && g.status === "approved" && <p className="text-xs text-muted">expires {fmtDateTime(g.expiresAt)}</p>}</div>
                  {g.status === "approved" && g.expiresAt && g.expiresAt > new Date() && <ActionButton url={`/api/admin/support-access/${g.id}/open`} variant="primary" successMessage="Opening library…" onDone={undefined} redirectTo={`/l/${tenant.slug}/dashboard`}>Open</ActionButton>}
                </div>))}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Platform activity for this library" />
            <div className="max-h-80 overflow-y-auto">{logs.map((l) => <div key={l.id} className="border-b border-line px-5 py-2 text-sm last:border-0"><p className="font-medium">{l.action}</p><p className="text-xs text-muted">{fmtDateTime(l.createdAt)} · {l.actorType}{l.ip ? ` · ${l.ip}` : ""}</p></div>)}</div>
          </Card>
        </div>
      </div>
    </>
  );
}
