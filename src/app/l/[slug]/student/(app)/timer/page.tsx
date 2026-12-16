import { and, desc, eq, gte, sql } from "drizzle-orm";
import { studentPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Card, CardHeader } from "@/components/ui";
import { fmtDateTime, fmtDuration } from "@/lib/format";
import { addDays, today } from "@/lib/time";
import { Pomodoro } from "./pomodoro";

export const dynamic = "force-dynamic";

export default async function Timer({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const since = new Date(`${addDays(today(), -6)}T00:00:00+05:30`);
  const [recent, [week]] = await Promise.all([
    s.db.select().from(t.studySessions).where(eq(t.studySessions.studentId, s.student.id)).orderBy(desc(t.studySessions.createdAt)).limit(10),
    s.db.select({ m: sql<number>`coalesce(sum(minutes),0)::int` }).from(t.studySessions).where(and(eq(t.studySessions.studentId, s.student.id), gte(t.studySessions.createdAt, since))),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Focus timer</h1>
      <Pomodoro slug={slug} />
      <Card>
        <CardHeader title="Your focus log" description={`${fmtDuration(week.m)} in the last 7 days`} />
        <div className="divide-y divide-line">{recent.map((r) => <div key={r.id} className="flex justify-between px-4 py-2.5 text-sm"><span>{r.label ?? "Focus session"}</span><span className="text-muted">{r.minutes} min · {fmtDateTime(r.createdAt)}</span></div>)}</div>
      </Card>
    </div>
  );
}
