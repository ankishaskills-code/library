import Link from "next/link";
import { redirect } from "next/navigation";
import { and, eq, inArray, sql } from "drizzle-orm";
import { Users, UserCheck, IndianRupee, AlertCircle, CalendarClock, Armchair, Plus, ScanLine, Receipt, Sparkles } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { feeSummary } from "@/server/services/fees";
import { attendanceToday } from "@/server/services/attendance";
import { listStudents } from "@/server/services/students";
import { dashboardSeries } from "@/server/services/reports";
import { Card, CardHeader, CardBody, PageHeader, Stat, LinkButton, Table, THead, Th, Tr, Td, EmptyState, Badge, Alert } from "@/components/ui";
import { Bars, TrendArea } from "@/components/charts";
import { fmtDate, inr } from "@/lib/format";
import { today } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Dashboard({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ denied?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug);
  const b = `/l/${slug}/dashboard`;
  if (!s.permissions.has("dashboard.view")) {
    if (s.permissions.has("attendance.scan")) redirect(`${b}/attendance/scan`);
    if (s.permissions.has("books.view") || s.permissions.has("books.issue")) redirect(`${b}/books`);
  }
  const finance = s.permissions.has("fees.view") || s.permissions.has("reports.finance");
  const [att, fees, expiring, series, counts, seatCounts] = await Promise.all([
    attendanceToday(s.db),
    finance ? feeSummary(s.db) : null,
    listStudents(s.db, { expiring: true, limit: 8 }),
    dashboardSeries(s.db, today()),
    s.db.select({ total: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where status='active')::int`, pending: sql<number>`count(*) filter (where status='pending')::int`, newMonth: sql<number>`count(*) filter (where enrollment_date >= date_trunc('month', ${today()}::date))::int` }).from(t.students),
    hasFeature(s, "seats") ? s.db.execute<{ total: number; occupied: number }>(sql`select (select count(*) from seats where status='active')::int as total, (select count(distinct seat_id) from seat_allocations where status='active' and ${today()}::date between start_date and end_date)::int as occupied`) : null,
  ]);
  const c = counts[0];
  const seats = seatCounts?.rows[0];
  const pendingFeedback = await s.db.select({ n: sql<number>`count(*)::int` }).from(t.feedback).where(eq(t.feedback.status, "open"));
  const lowStock = hasFeature(s, "books") ? await s.db.select({ n: sql<number>`count(*)::int` }).from(t.books).where(and(sql`available <= low_stock_threshold`, sql`low_stock_threshold > 0`)) : [{ n: 0 }];
  const openIssues = await s.db.select({ n: sql<number>`count(*)::int` }).from(t.charges).where(inArray(t.charges.status, ["unpaid", "partial"]));
  const totalStudents = c.total;

  return (
    <>
      {sp.denied && <div className="mb-4"><Alert tone="amber">You don&apos;t have permission to open that page.</Alert></div>}
      <PageHeader title={`Namaste, ${s.staff.name.split(" ")[0]} 👋`} description={new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}
        actions={<>
          {s.permissions.has("attendance.scan") && <LinkButton href={`${b}/attendance/scan`} variant="outline"><ScanLine className="h-4 w-4" />Scan</LinkButton>}
          {s.permissions.has("fees.collect") && <LinkButton href={`${b}/fees/collect`} variant="outline"><Receipt className="h-4 w-4" />Collect fee</LinkButton>}
          {s.permissions.has("students.manage") && <LinkButton href={`${b}/students/new`}><Plus className="h-4 w-4" />New admission</LinkButton>}
        </>} />

      {totalStudents === 0 && (
        <Card className="mb-6 p-6">
          <div className="flex items-start gap-4">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><Sparkles className="h-6 w-6" /></span>
            <div>
              <h2 className="text-lg font-semibold">Let&apos;s set up {s.tenant.name}</h2>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-muted">
                <li><Link className="text-brand" href={`${b}/settings`}>Upload your logo, colours and UPI ID</Link></li>
                <li><Link className="text-brand" href={`${b}/plans`}>Review membership plans & prices</Link> (defaults are pre-created)</li>
                {hasFeature(s, "seats") && <li><Link className="text-brand" href={`${b}/seats`}>Arrange your seat layout</Link></li>}
                <li><Link className="text-brand" href={`${b}/students/new`}>Enrol your first student</Link> and print their QR ID card</li>
                {hasFeature(s, "staff_roles") && <li><Link className="text-brand" href={`${b}/staff`}>Add staff accounts</Link></li>}
              </ol>
              <p className="mt-3 text-sm">Student app link to share: <code className="rounded bg-surface-2 px-1.5 py-0.5">/l/{slug}/student</code></p>
            </div>
          </div>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Active students" value={c.active} sub={`${c.newMonth} new this month${c.pending ? ` · ${c.pending} pending approval` : ""}`} icon={Users} href={`${b}/students`} />
        <Stat label="Present now" value={att.present} sub={`${att.visits} visited today · ${att.late} late`} icon={UserCheck} tone="green" href={`${b}/attendance`} />
        {fees && <Stat label="Collection today" value={inr(fees.collectionToday)} sub={`${inr(fees.collectionMonth)} this month`} icon={IndianRupee} tone="violet" href={`${b}/fees`} />}
        {fees && <Stat label="Pending fees" value={inr(fees.pending)} sub={`${inr(fees.overdue)} overdue · ${fees.overdueStudents} students`} icon={AlertCircle} tone={fees.overdue > 0 ? "red" : "gray"} href={`${b}/fees/dues`} />}
        {!fees && <Stat label="Expiring this week" value={expiring.rows.length} icon={CalendarClock} tone="amber" />}
        {seats && !fees && <Stat label="Seats occupied" value={`${seats.occupied}/${seats.total}`} icon={Armchair} tone="blue" href={`${b}/seats`} />}
      </div>
      {fees && seats && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Stat label="Seat occupancy" value={`${seats.total ? Math.round((seats.occupied / seats.total) * 100) : 0}%`} sub={`${seats.occupied} of ${seats.total} seats allocated`} icon={Armchair} tone="blue" href={`${b}/seats`} />
          <Stat label="Expiring in 7 days" value={expiring.rows.length} icon={CalendarClock} tone="amber" href={`${b}/reports?r=membership_expiry`} />
          <Stat label="Open feedback" value={pendingFeedback[0].n} icon={AlertCircle} tone="gray" href={`${b}/engagement`} />
          <Stat label="Unpaid charges" value={openIssues[0].n} sub={lowStock[0].n ? `${lowStock[0].n} books low on stock` : undefined} icon={Receipt} tone="gray" href={`${b}/fees/dues`} />
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card><CardHeader title="Daily visits" description="Unique students per day, last 14 days" /><CardBody><TrendArea data={series.attendance} x="day" y="visits" label="Students" /></CardBody></Card>
        {fees ? <Card><CardHeader title="Collection vs expenses" description="Last 6 months" /><CardBody><Bars data={series.revenue} x="month" series={[{ key: "collection", label: "Collection" }, { key: "expenses", label: "Expenses" }]} money /></CardBody></Card>
          : <Card><CardHeader title="Busiest entry hours" description="Last 30 days" /><CardBody><Bars data={series.hourly} x="hour" series={[{ key: "entries", label: "Entries" }]} /></CardBody></Card>}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Memberships expiring this week" action={<Link href={`${b}/reports?r=membership_expiry`} className="text-sm text-brand">Report</Link>} />
          {expiring.rows.length === 0 ? <EmptyState icon={CalendarClock} title="No memberships expiring in the next 7 days" /> : (
            <Table><THead><tr><Th>Student</Th><Th>Plan</Th><Th>Expires</Th><Th>Due</Th></tr></THead><tbody>
              {expiring.rows.map((r) => <Tr key={r.student.id}><Td><Link href={`${b}/students/${r.student.id}`} className="font-medium hover:text-brand">{r.student.fullName}</Link><p className="text-xs text-muted">{r.student.mobile}</p></Td><Td className="text-sm">{r.planName}</Td><Td>{fmtDate(r.endDate)}</Td><Td>{r.due > 0 ? <Badge tone="red">{inr(r.due)}</Badge> : "—"}</Td></Tr>)}
            </tbody></Table>)}
        </Card>
        {fees ? (
          <Card>
            <CardHeader title="Upcoming dues (7 days)" action={<Link href={`${b}/fees/dues`} className="text-sm text-brand">All dues</Link>} />
            {fees.upcoming.length === 0 ? <EmptyState icon={IndianRupee} title="No dues in the next 7 days" /> : (
              <Table><THead><tr><Th>Student</Th><Th>For</Th><Th>Due</Th><Th>Amount</Th></tr></THead><tbody>
                {fees.upcoming.map((u) => <Tr key={u.charge.id}><Td><Link href={`${b}/students/${u.student.id}`} className="font-medium hover:text-brand">{u.student.fullName}</Link></Td><Td className="max-w-48 truncate text-sm">{u.charge.description}</Td><Td>{fmtDate(u.charge.dueDate)}</Td><Td>{inr(Number(u.charge.amount) - Number(u.charge.discount) - Number(u.charge.paidAmount))}</Td></Tr>)}
              </tbody></Table>)}
          </Card>
        ) : (
          <Card><CardHeader title="Active plans" /><CardBody><Bars data={series.plans} x="name" series={[{ key: "count", label: "Members" }]} layout="vertical" /></CardBody></Card>
        )}
      </div>
    </>
  );
}
