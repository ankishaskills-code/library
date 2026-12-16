import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Check, LifeBuoy, ShieldAlert } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { t } from "@/server/db/tenant";
import { FEATURES } from "@/lib/features";
import { Card, CardBody, CardHeader, PageHeader, Badge, StatusBadge, EmptyState, Field, Input, Select, Textarea, Table, THead, Th, Tr, Td } from "@/components/ui";
import { ActionButton, ApiForm, ModalButton } from "@/components/ui/client";
import { fmtDate, fmtDateTime, inr } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Billing({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug, "settings.manage");
  const db = controlDb();
  const [plans, tickets, grants, usage] = await Promise.all([
    db.select().from(c.subscriptionPlans).where(eq(c.subscriptionPlans.isActive, true)).orderBy(asc(c.subscriptionPlans.sortOrder)),
    db.select().from(c.supportTickets).where(eq(c.supportTickets.tenantId, s.tenant.id)).orderBy(desc(c.supportTickets.updatedAt)).limit(30),
    db.select({ g: c.supportAccessGrants, admin: { name: c.platformAdmins.name } }).from(c.supportAccessGrants).innerJoin(c.platformAdmins, eq(c.platformAdmins.id, c.supportAccessGrants.adminId)).where(eq(c.supportAccessGrants.tenantId, s.tenant.id)).orderBy(desc(c.supportAccessGrants.createdAt)).limit(20),
    s.db.select({ students: sql<number>`(select count(*) from students where status in ('active','pending'))::int`, staff: sql<number>`(select count(*) from staff where is_active and not is_owner)::int`, branches: sql<number>`(select count(*) from branches)::int`, plans: sql<number>`(select count(*) from membership_plans where is_active)::int` }).from(sql`(select 1) x`),
  ]);
  const u = usage[0];
  const sub = s.sub;
  const api = `/api/t/${slug}`;
  const featureLabel: Record<string, string> = FEATURES;
  const meter = (label: string, used: number, max: number) => (
    <div><div className="flex justify-between text-sm"><span>{label}</span><span className="tabular-nums text-muted">{used} / {max}</span></div>
      <div className="mt-1 h-2 rounded-full bg-surface-2"><div className={`h-2 rounded-full ${used / max > 0.9 ? "bg-red-500" : "bg-brand"}`} style={{ width: `${Math.min(100, (used / Math.max(max, 1)) * 100)}%` }} /></div></div>
  );
  return (
    <>
      <PageHeader title="Subscription & support" />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title={`Current plan: ${sub.planName ?? "None"}`} description={sub.endsAt ? `${sub.status === "trial" ? "Trial ends" : sub.status === "expired" ? "Expired on" : "Renews / ends"} ${fmtDate(sub.endsAt)}` : undefined} action={<StatusBadge status={sub.status} />} />
          <CardBody className="space-y-4">
            {meter("Active students", u.students, sub.limits.maxStudents)}
            {meter("Staff accounts", u.staff, sub.limits.maxStaff)}
            {meter("Membership plans", u.plans, sub.limits.maxMembershipPlans)}
            {meter("Branches", u.branches, sub.limits.maxBranches)}
            <div className="flex flex-wrap gap-1.5 pt-2">{sub.features.map((f) => <Badge key={f} tone="green"><Check className="h-3 w-3" />{featureLabel[f] ?? f}</Badge>)}</div>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Need help or an upgrade?" />
          <CardBody>
            <ModalButton label="Raise a ticket" title="New support ticket" icon={<LifeBuoy className="h-4 w-4" />}>
              <ApiForm action={`${api}/support/tickets`} successMessage="Ticket created">
                <Field label="Subject" required><Input name="subject" required minLength={3} /></Field>
                <Field label="Priority"><Select name="priority" defaultValue="normal"><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option></Select></Field>
                <Field label="Message" required><Textarea name="body" required minLength={5} rows={5} /></Field>
              </ApiForm></ModalButton>
            <p className="mt-3 text-sm text-muted">To change plan, raise a ticket — the platform team will update your subscription and send an invoice.</p>
          </CardBody>
        </Card>
      </div>

      <h2 className="mb-3 mt-8 text-lg font-semibold">Available plans</h2>
      <div className="grid gap-4 md:grid-cols-3">
        {plans.map((p) => (
          <Card key={p.id} className={p.code === sub.planCode ? "ring-2 ring-brand" : ""}>
            <CardBody>
              <p className="font-semibold">{p.name} {p.code === sub.planCode && <Badge tone="brand">Current</Badge>}</p>
              <p className="mt-1 text-2xl font-bold">{inr(p.prices.monthly ?? 0)}<span className="text-sm font-normal text-muted">/month</span></p>
              {p.prices.yearly && <p className="text-xs text-muted">{inr(p.prices.yearly)}/year</p>}
              <p className="mt-2 text-sm text-muted">Up to {p.maxStudents} students · {p.maxStaff} staff · {p.maxBranches} branch{p.maxBranches > 1 ? "es" : ""}</p>
              <ul className="mt-3 space-y-1 text-sm">{p.features.map((f) => <li key={f} className="flex gap-1.5"><Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{featureLabel[f] ?? f}</li>)}</ul>
            </CardBody>
          </Card>
        ))}
      </div>

      <Card className="mt-8">
        <CardHeader title="Support access requests" description="Platform staff cannot see your students' data unless the owner approves a time-limited request here." />
        {grants.length === 0 ? <EmptyState icon={ShieldAlert} title="No requests" /> : (
          <Table><THead><tr><Th>Requested by</Th><Th>Reason</Th><Th>When</Th><Th>Status</Th><Th /></tr></THead><tbody>
            {grants.map(({ g, admin }) => {
              const live = g.status === "approved" && g.expiresAt && g.expiresAt > new Date();
              return (
                <Tr key={g.id}>
                  <Td>{admin.name}</Td><Td className="max-w-sm text-sm">{g.reason}</Td><Td>{fmtDateTime(g.createdAt)}</Td>
                  <Td><StatusBadge status={live ? "active" : g.status === "approved" ? "expired" : g.status} />{live && <p className="text-xs text-muted">until {fmtDateTime(g.expiresAt)}</p>}</Td>
                  <Td>{s.staff.isOwner && <div className="flex gap-1">
                    {g.status === "requested" && <><ActionButton url={`${api}/support/grants/${g.id}/approve`} body={{ hours: 4 }} confirm="Allow support access for 4 hours? All actions will be logged.">Approve 4h</ActionButton><ActionButton url={`${api}/support/grants/${g.id}/deny`}>Deny</ActionButton></>}
                    {live && <ActionButton url={`${api}/support/grants/${g.id}/revoke`} confirm="Revoke access now?">Revoke</ActionButton>}
                  </div>}</Td>
                </Tr>
              );
            })}
          </tbody></Table>)}
      </Card>

      <Card className="mt-6">
        <CardHeader title="Support tickets" />
        {tickets.length === 0 ? <EmptyState icon={LifeBuoy} title="No tickets" /> : (
          <div className="divide-y divide-line">
            {tickets.map((tk) => (
              <details key={tk.id} className="group px-5 py-3">
                <summary className="flex cursor-pointer items-center justify-between gap-3"><span className="font-medium">{tk.subject}</span><span className="flex items-center gap-2 text-xs text-muted">{fmtDateTime(tk.updatedAt)} <StatusBadge status={tk.status} /></span></summary>
                <div className="mt-3 space-y-2">
                  {tk.messages.map((m, i) => <div key={i} className={`rounded-lg p-3 text-sm ${m.by === "platform" ? "bg-brand-soft" : "bg-surface-2"}`}><p className="text-xs text-muted">{m.name} · {fmtDateTime(m.at)}</p><p className="whitespace-pre-wrap">{m.body}</p></div>)}
                  <ApiForm action={`${api}/support/tickets/${tk.id}/reply`} submitLabel="Reply" successMessage="Sent" resetOnSuccess><Textarea name="body" rows={2} required /></ApiForm>
                </div>
              </details>
            ))}
          </div>)}
      </Card>
    </>
  );
}
