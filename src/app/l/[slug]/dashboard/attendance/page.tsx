import Link from "next/link";
import { ScanLine, Download, Clock, UserX } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { attendanceList, attendanceToday, absentees } from "@/server/services/attendance";
import { Card, CardHeader, PageHeader, Table, THead, Th, Tr, Td, Badge, EmptyState, LinkButton, Input, Button, Stat, Tabs } from "@/components/ui";
import { ModalButton } from "@/components/ui/client";
import { fmtDate, fmtDuration, fmtTime } from "@/lib/format";
import { today } from "@/lib/time";
import { CorrectionForm } from "../forms";

export const dynamic = "force-dynamic";

export default async function Attendance({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ from?: string; to?: string; q?: string; tab?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug, ["attendance.view", "attendance.scan"]);
  const d = today();
  const valid = (x?: string) => (x && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : undefined);
  const from = valid(sp.from) ?? d, to = valid(sp.to) ?? from;
  const tab = sp.tab ?? "sessions";
  const [rows, stats, absent] = await Promise.all([
    tab === "sessions" ? attendanceList(s.db, { from, to: to < from ? from : to, q: sp.q?.slice(0, 60) }) : [],
    attendanceToday(s.db),
    tab === "absent" ? absentees(s.db, 3) : [],
  ]);
  const b = `/l/${slug}/dashboard`;
  const canCorrect = s.permissions.has("attendance.correct");
  const total = rows.reduce((a, r) => a + (r.session.durationMinutes ?? 0), 0);
  return (
    <>
      <PageHeader title="Attendance" actions={<>
        {s.permissions.has("reports.view") && <LinkButton variant="outline" href={`/api/t/${slug}/reports/daily_attendance?format=csv&from=${from}&to=${to}`} prefetch={false}><Download className="h-4 w-4" />CSV</LinkButton>}
        {s.permissions.has("attendance.scan") && <LinkButton href={`${b}/attendance/scan`}><ScanLine className="h-4 w-4" />Open scanner</LinkButton>}
      </>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Inside now" value={stats.present} tone="green" />
        <Stat label="Visited today" value={stats.visits} />
        <Stat label="Late today" value={stats.late} tone="amber" />
        <Stat label="Avg session today" value={fmtDuration(stats.avgMinutes)} icon={Clock} tone="blue" />
      </div>
      <Tabs active={tab} tabs={[{ key: "sessions", label: "Sessions", href: "?tab=sessions" }, { key: "absent", label: "Absent 3+ days", href: "?tab=absent" }]} />
      {tab === "sessions" ? (
        <Card>
          <form className="flex flex-wrap items-end gap-2 border-b border-line p-4">
            <input type="hidden" name="tab" value="sessions" />
            <label className="text-xs text-muted">From<Input type="date" name="from" defaultValue={from} max={d} /></label>
            <label className="text-xs text-muted">To<Input type="date" name="to" defaultValue={to} max={d} /></label>
            <Input name="q" defaultValue={sp.q} placeholder="Student name or ID" className="max-w-xs" />
            <Button variant="outline">Show</Button>
            <span className="ml-auto text-sm text-muted">{rows.length} sessions · {fmtDuration(total)} total</span>
          </form>
          {rows.length === 0 ? <EmptyState icon={Clock} title="No attendance for this period" /> : (
            <Table><THead><tr><Th>Student</Th><Th>Date</Th><Th>Entry</Th><Th>Exit</Th><Th>Duration</Th><Th>Flags</Th>{canCorrect && <Th />}</tr></THead><tbody>
              {rows.map(({ session: a, student }) => (
                <Tr key={a.id}>
                  <Td><Link href={`${b}/students/${student.id}?tab=attendance`} className="font-medium hover:text-brand">{student.fullName}</Link><p className="text-xs text-muted">{student.studentCode}</p></Td>
                  <Td>{fmtDate(a.sessionDate)}</Td>
                  <Td>{fmtTime(a.entryAt)} <span className="text-xs text-muted">{a.entryMethod.replace("_", " ")}</span></Td>
                  <Td>{a.exitAt ? fmtTime(a.exitAt) : <Badge tone="green">Inside</Badge>}</Td>
                  <Td>{fmtDuration(a.durationMinutes)}</Td>
                  <Td className="space-x-1">{a.isLate && <Badge tone="amber">Late</Badge>}{a.isEarlyExit && <Badge tone="amber">Early</Badge>}{a.status === "auto_closed" && <Badge>Auto</Badge>}{a.status === "corrected" && <Badge tone="blue">Corrected</Badge>}</Td>
                  {canCorrect && <Td><ModalButton size="sm" variant="ghost" label="Correct" title={`Correct · ${student.fullName}`}><CorrectionForm slug={slug} session={a} /></ModalButton></Td>}
                </Tr>
              ))}
            </tbody></Table>)}
        </Card>
      ) : (
        <Card>
          <CardHeader title="Active members absent for 3+ days" description="Reach out — long absences often precede drop-outs." />
          {absent.length === 0 ? <EmptyState icon={UserX} title="Everyone has visited recently" /> : (
            <Table><THead><tr><Th>Student</Th><Th>Mobile</Th><Th>Last visit</Th></tr></THead><tbody>
              {absent.map((r) => <Tr key={r.id}><Td><Link href={`${b}/students/${r.id}`} className="font-medium hover:text-brand">{r.full_name}</Link><p className="text-xs text-muted">{r.student_code}</p></Td><Td><a href={`tel:${r.mobile}`}>{r.mobile}</a></Td><Td>{r.last_visit ? fmtDate(r.last_visit) : "Never"}</Td></Tr>)}
            </tbody></Table>)}
        </Card>
      )}
    </>
  );
}
