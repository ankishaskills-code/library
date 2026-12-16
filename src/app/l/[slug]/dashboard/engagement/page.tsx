import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { MessageSquare, Star, Trophy } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Card, CardHeader, PageHeader, Tabs, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState } from "@/components/ui";
import { ModalButton } from "@/components/ui/client";
import { ResourceSection } from "@/components/resource-section";
import { fmtDateTime, fmtDuration, titleCase } from "@/lib/format";
import { monthStart } from "@/lib/time";
import { FeedbackReply } from "./feedback-reply";

export const dynamic = "force-dynamic";
const TABS = [["feedback", "Feedback & complaints"], ["leaderboard", "Study leaderboard"], ["exam_events", "Exam calendar"], ["study_materials", "Study material"], ["quotes", "Quotes"]] as const;

export default async function Engagement({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "feedback";
  const s = await staffPage(slug, "engagement.manage");
  const b = `/l/${slug}/dashboard`;
  let body: React.ReactNode;
  if (tab === "feedback") {
    const rows = await s.db.select({ f: t.feedback, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode } })
      .from(t.feedback).leftJoin(t.students, eq(t.students.id, t.feedback.studentId)).orderBy(sql`case when ${t.feedback.status} in ('open','in_progress') then 0 else 1 end`, desc(t.feedback.createdAt)).limit(300);
    const ratings = rows.filter((r) => r.f.rating);
    const avg = ratings.length ? (ratings.reduce((a, r) => a + r.f.rating!, 0) / ratings.length).toFixed(1) : null;
    body = (
      <Card>
        <CardHeader title="Inbox" description={avg ? `Average rating ${avg}/5 from ${ratings.length} reviews` : "Students submit these from their app"} />
        {rows.length === 0 ? <EmptyState icon={MessageSquare} title="No feedback yet" /> : (
          <Table><THead><tr><Th>Subject</Th><Th>From</Th><Th>Type</Th><Th>Received</Th><Th>Status</Th><Th /></tr></THead><tbody>
            {rows.map(({ f, student }) => (
              <Tr key={f.id}>
                <Td className="max-w-md"><p className="font-medium">{f.subject}</p><p className="line-clamp-2 text-xs text-muted">{f.message}</p>{f.response && <p className="mt-1 text-xs text-brand">↳ {f.response}</p>}</Td>
                <Td>{student?.id ? <Link href={`${b}/students/${student.id}`} className="hover:text-brand">{student.fullName}</Link> : "—"}</Td>
                <Td><Badge tone={f.kind === "complaint" ? "red" : "blue"}>{titleCase(f.kind)}</Badge>{f.category && <p className="text-xs text-muted">{f.category}</p>}{f.rating && <p className="flex items-center gap-0.5 text-xs text-amber-600"><Star className="h-3 w-3 fill-current" />{f.rating}</p>}</Td>
                <Td>{fmtDateTime(f.createdAt)}</Td>
                <Td><StatusBadge status={f.status} /></Td>
                <Td><ModalButton size="sm" variant="outline" label="Respond" title={f.subject}><FeedbackReply slug={slug} id={f.id} status={f.status} response={f.response} /></ModalButton></Td>
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
    );
  } else if (tab === "leaderboard") {
    const rows = (await s.db.execute<{ id: string; full_name: string; student_code: string; minutes: number; days: number }>(sql`
      select s.id, s.full_name, s.student_code, coalesce(sum(a.duration_minutes),0)::int minutes, count(distinct a.session_date)::int days
      from attendance_sessions a join students s on s.id = a.student_id where a.session_date >= ${monthStart()}::date group by s.id order by minutes desc limit 25`)).rows;
    body = (
      <Card>
        <CardHeader title="Top students this month" description="By total study time recorded via attendance. Students see their own rank (names of others are shown only as initials)." />
        {rows.length === 0 ? <EmptyState icon={Trophy} title="No attendance this month yet" /> : (
          <Table><THead><tr><Th>#</Th><Th>Student</Th><Th>Study time</Th><Th>Days</Th></tr></THead><tbody>
            {rows.map((r, i) => <Tr key={r.id}><Td className="font-semibold">{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</Td><Td><Link href={`${b}/students/${r.id}`} className="hover:text-brand">{r.full_name}</Link> <span className="text-xs text-muted">{r.student_code}</span></Td><Td>{fmtDuration(r.minutes)}</Td><Td>{r.days}</Td></Tr>)}
          </tbody></Table>)}
      </Card>
    );
  } else body = <ResourceSection s={s} resource={tab} />;
  return (
    <>
      <PageHeader title="Student engagement" description="Feedback, leaderboards, exam calendar, study material and daily motivation" />
      <Tabs active={tab} tabs={TABS.map(([k, l]) => ({ key: k, label: l, href: `?tab=${k}` }))} />
      {body}
    </>
  );
}
