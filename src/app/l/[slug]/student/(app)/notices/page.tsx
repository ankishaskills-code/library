import { asc, desc, gt, gte, isNull, or } from "drizzle-orm";
import { studentPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Card, CardHeader, Badge, EmptyState } from "@/components/ui";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { today } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function Notices({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const d = today();
  const [notices, exams, holidays] = await Promise.all([
    s.db.select().from(t.notices).where(or(isNull(t.notices.expiresAt), gt(t.notices.expiresAt, new Date()))).orderBy(desc(t.notices.isPinned), desc(t.notices.createdAt)).limit(50),
    s.db.select().from(t.examEvents).where(gte(t.examEvents.examDate, d)).orderBy(asc(t.examEvents.examDate)).limit(30),
    s.db.select().from(t.holidays).where(gte(t.holidays.date, d)).orderBy(asc(t.holidays.date)).limit(20),
  ]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Notices</h1>
      {notices.length === 0 ? <EmptyState title="No notices" /> : notices.map((n) => (
        <Card key={n.id} className="p-4">
          <div className="mb-1 flex items-center gap-2 text-xs text-muted">{n.isPinned && <Badge tone="amber">Pinned</Badge>}<Badge tone={n.category === "urgent" ? "red" : "blue"}>{n.category}</Badge>{fmtDateTime(n.createdAt)}</div>
          <p className="font-semibold">{n.title}</p><p className="mt-1 whitespace-pre-wrap text-sm">{n.body}</p>
        </Card>
      ))}
      <Card>
        <CardHeader title="Exam calendar" />
        {exams.length === 0 ? <EmptyState title="No upcoming exams added" /> : <div className="divide-y divide-line">{exams.map((e) => (
          <div key={e.id} className="px-4 py-3 text-sm"><p className="font-medium">{e.title}</p><p className="text-muted">{e.organisation} · Exam {fmtDate(e.examDate)}{e.applicationDeadline ? ` · Apply by ${fmtDate(e.applicationDeadline)}` : ""}</p>{e.link && <a href={e.link} target="_blank" rel="noopener noreferrer" className="text-brand">Official notice</a>}</div>
        ))}</div>}
      </Card>
      {holidays.length > 0 && <Card><CardHeader title="Upcoming holidays" /><div className="divide-y divide-line">{holidays.map((h) => <div key={h.id} className="flex justify-between px-4 py-2.5 text-sm"><span>{h.name}</span><span>{fmtDate(h.date)}{h.isClosed && <Badge tone="red" className="ml-2">Closed</Badge>}</span></div>)}</div></Card>}
    </div>
  );
}
