import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { Building2, Users, IndianRupee, TrendingUp, AlertTriangle, Clock, UserCog, CalendarCheck } from "lucide-react";
import { adminPage } from "@/server/auth/context";
import { platformOverview } from "@/server/services/tenants";
import { controlDb, c } from "@/server/db/control";
import { Card, CardHeader, CardBody, PageHeader, Stat, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState } from "@/components/ui";
import { Bars, TrendArea } from "@/components/charts";
import { inr, fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function AdminHome() {
  const admin = await adminPage();
  const o = await platformOverview();
  const recent = await controlDb().select().from(c.tenants).orderBy(desc(c.tenants.createdAt)).limit(6);
  const openTickets = await controlDb().select({ id: c.supportTickets.id }).from(c.supportTickets).where(eq(c.supportTickets.status, "open"));
  const top = await controlDb().select({ t: c.tenants, s: c.tenantStats }).from(c.tenantStats).innerJoin(c.tenants, eq(c.tenants.id, c.tenantStats.tenantId)).orderBy(desc(c.tenantStats.activeStudents)).limit(8);
  return (
    <>
      <PageHeader title={`Welcome, ${admin.name.split(" ")[0]}`} description="Platform-wide overview. Tenant figures are aggregate counts only — no personal student data is shown here." />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Registered libraries" value={o.counts.total} sub={`${o.counts.newThisMonth} new this month`} icon={Building2} href="/admin/libraries" />
        <Stat label="Active libraries" value={o.counts.active} sub={`${o.counts.pending} pending · ${o.counts.suspended} inactive`} icon={TrendingUp} tone="green" href="/admin/libraries?status=active" />
        <Stat label="Enrolled students" value={o.stats.students.toLocaleString("en-IN")} sub={`${o.stats.activeStudents.toLocaleString("en-IN")} active`} icon={Users} tone="blue" />
        <Stat label="Monthly recurring revenue" value={inr(o.mrr)} sub={`${inr(o.revenue.thisMonth)} collected this month`} icon={IndianRupee} tone="violet" href="/admin/subscriptions" />
        <Stat label="Total staff" value={o.stats.staff} icon={UserCog} tone="gray" />
        <Stat label="Check-ins today" value={o.stats.attendanceToday} icon={CalendarCheck} tone="gray" />
        <Stat label="Open support tickets" value={openTickets.length} icon={Clock} tone={openTickets.length ? "amber" : "gray"} href="/admin/tickets" />
        <Stat label="Failed tenant DBs" value={o.counts.failedDbs} icon={AlertTriangle} tone={o.counts.failedDbs ? "red" : "gray"} href="/admin/libraries?status=failed" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Subscription revenue" description="Last 6 months (recorded subscription payments)" /><CardBody><TrendArea data={o.monthly} x="month" y="revenue" label="Revenue" money /></CardBody></Card>
        <Card><CardHeader title="New registrations" description="Libraries registered per month" /><CardBody><Bars data={o.monthly} x="month" series={[{ key: "signups", label: "Registrations" }]} /></CardBody></Card>
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Subscription expiry alerts" description="Ending within 7 days or already expired" />
          {o.expiring.length === 0 ? <EmptyState title="Nothing expiring soon" /> : (
            <Table><THead><tr><Th>Library</Th><Th>Plan</Th><Th>Ends</Th><Th>Status</Th></tr></THead><tbody>
              {o.expiring.map((x) => <Tr key={x.sub.id}><Td><Link className="font-medium hover:text-brand" href={`/admin/libraries/${x.tenant.id}`}>{x.tenant.name}</Link></Td><Td>{x.plan.name}</Td><Td>{fmtDate(x.sub.endsAt)}</Td><Td><StatusBadge status={x.sub.endsAt < new Date() ? "expired" : x.sub.status} /></Td></Tr>)}
            </tbody></Table>)}
        </Card>
        <Card>
          <CardHeader title="Library-wise performance" description="By active students (refreshed every 30 min)" />
          {top.length === 0 ? <EmptyState title="No data yet" /> : (
            <Table><THead><tr><Th>Library</Th><Th>Active</Th><Th>Today</Th><Th>Month collection</Th></tr></THead><tbody>
              {top.map((x) => <Tr key={x.t.id}><Td><Link className="font-medium hover:text-brand" href={`/admin/libraries/${x.t.id}`}>{x.t.name}</Link><p className="text-xs text-muted">{x.t.city}</p></Td><Td>{x.s.activeStudents}</Td><Td>{x.s.todayAttendance}</Td><Td>{inr(x.s.monthCollection)}</Td></Tr>)}
            </tbody></Table>)}
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="Recent registrations" action={<Link href="/admin/libraries" className="text-sm text-brand">View all</Link>} />
        <Table><THead><tr><Th>Library</Th><Th>ID</Th><Th>City</Th><Th>Registered</Th><Th>Status</Th><Th>Database</Th></tr></THead><tbody>
          {recent.map((t) => <Tr key={t.id}><Td><Link className="font-medium hover:text-brand" href={`/admin/libraries/${t.id}`}>{t.name}</Link></Td><Td><Badge>{t.libraryCode}</Badge></Td><Td>{t.city}</Td><Td>{fmtDate(t.createdAt)}</Td><Td><StatusBadge status={t.status} /></Td><Td><StatusBadge status={t.provisionStatus} /></Td></Tr>)}
        </tbody></Table>
      </Card>
    </>
  );
}
