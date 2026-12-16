import Link from "next/link";
import { and, asc, desc, eq, gte, isNull, or, sql, gt } from "drizzle-orm";
import { CalendarClock, Clock, IdCard, Wallet, Megaphone, GraduationCap, Timer, Trophy, ScanLine, BookOpen, Quote } from "lucide-react";
import { studentPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { activeMembership, latestMembership } from "@/server/services/students";
import { currentSeat } from "@/server/services/seats";
import { studentBalance } from "@/server/services/fees";
import { publishedNews, NEWS_CATEGORIES } from "@/server/services/news";
import { Card, CardBody, Badge, Alert } from "@/components/ui";
import { fmtDate, fmtDuration, fmtTime, inr } from "@/lib/format";
import { monthStart, today } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function StudentHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const st = s.student;
  const d = today();
  const b = `/l/${slug}/student`;
  const news = hasFeature(s, "current_affairs") && s.settings.studentPortal.showCurrentAffairs;
  const [m, last, seat, bal, open, month, quotes, notices, exams, rank, headlines] = await Promise.all([
    activeMembership(s.db, st.id), latestMembership(s.db, st.id), currentSeat(s.db, st.id), studentBalance(s.db, st.id),
    s.db.select().from(t.attendanceSessions).where(and(eq(t.attendanceSessions.studentId, st.id), eq(t.attendanceSessions.status, "open"))).limit(1),
    s.db.select({ minutes: sql<number>`coalesce(sum(duration_minutes),0)::int`, days: sql<number>`count(distinct session_date)::int` }).from(t.attendanceSessions).where(and(eq(t.attendanceSessions.studentId, st.id), gte(t.attendanceSessions.sessionDate, monthStart()))),
    s.db.select().from(t.quotes),
    s.db.select().from(t.notices).where(or(isNull(t.notices.expiresAt), gt(t.notices.expiresAt, new Date()))).orderBy(desc(t.notices.isPinned), desc(t.notices.createdAt)).limit(3),
    s.db.select().from(t.examEvents).where(gte(t.examEvents.examDate, d)).orderBy(asc(t.examEvents.examDate)).limit(3),
    s.db.execute<{ rank: number; total: number }>(sql`with x as (select student_id, sum(duration_minutes) m from attendance_sessions where session_date >= ${monthStart()}::date group by student_id)
      select (select count(*) from x where m > coalesce((select m from x where student_id = ${st.id}), 0))::int + 1 as rank, (select count(*) from x)::int as total`),
    news ? publishedNews({ limit: 3, categories: s.settings.studentPortal.currentAffairsCategories }) : Promise.resolve([]),
  ]);
  const quote = quotes.length ? quotes[Number(d.replaceAll("-", "")) % quotes.length] : null;
  const daysLeft = m ? Math.round((Date.parse(m.endDate) - Date.parse(d)) / 864e5) : null;
  const r = rank.rows[0];
  const inside = open[0];
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">Hi, {st.fullName.split(" ")[0]} 👋</h1>
        <p className="text-sm text-muted">{st.studentCode}</p>
      </div>
      {st.status === "pending" && <Alert tone="amber" title="Registration pending">The library will verify your details and assign a plan. Visit the front desk to complete admission.</Alert>}

      <Card className="overflow-hidden">
        <div className="bg-brand p-4 text-white">
          <p className="text-xs uppercase tracking-wide opacity-80">Membership</p>
          {m ? <>
            <p className="mt-1 text-lg font-semibold">{m.planName}</p>
            <p className="text-sm opacity-90">Valid till {fmtDate(m.endDate)} · {daysLeft} day{daysLeft === 1 ? "" : "s"} left</p>
          </> : <p className="mt-1 text-lg font-semibold">{last ? `Expired on ${fmtDate(last.endDate)}` : "No active plan"}</p>}
        </div>
        <CardBody className="grid grid-cols-3 gap-2 text-center text-sm">
          <div><p className="text-xs text-muted">Seat</p><p className="font-semibold">{seat?.seat.code ?? "—"}</p></div>
          <div><p className="text-xs text-muted">This month</p><p className="font-semibold">{fmtDuration(month[0].minutes)}</p></div>
          <div><p className="text-xs text-muted">Days present</p><p className="font-semibold">{month[0].days}</p></div>
        </CardBody>
      </Card>

      {inside ? (
        <Alert tone="green" title="You're checked in">Since {fmtTime(inside.entryAt)}. Scan again when you leave.</Alert>
      ) : null}

      {bal.due > 0 && (
        <Link href={`${b}/fees`}><Card className={`flex items-center justify-between p-4 ${bal.overdue > 0 ? "border-red-300" : ""}`}>
          <div><p className="text-sm text-muted">{bal.overdue > 0 ? "Overdue fees" : "Fees due"}</p><p className="text-lg font-semibold">{inr(bal.due)}</p>{bal.nextDue && <p className="text-xs text-muted">Due {fmtDate(bal.nextDue)}</p>}</div>
          <Badge tone={bal.overdue > 0 ? "red" : "amber"}>Pay now</Badge>
        </Card></Link>
      )}

      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        {[
          { href: `${b}/attendance`, icon: ScanLine, label: "Check in" },
          { href: `${b}/id-card`, icon: IdCard, label: "ID card" },
          { href: `${b}/timer`, icon: Timer, label: "Focus timer" },
          { href: `${b}/library`, icon: BookOpen, label: "Library" },
        ].map((x) => <Link key={x.href} href={x.href} className="flex flex-col items-center gap-1.5 rounded-xl bg-surface p-3 shadow-sm"><x.icon className="h-6 w-6 text-brand" />{x.label}</Link>)}
      </div>

      {quote && <Card className="p-4"><Quote className="h-5 w-5 text-brand" /><p className="mt-1 italic">{quote.text}</p>{quote.author && <p className="mt-1 text-right text-sm text-muted">— {quote.author}</p>}</Card>}

      {r && r.total > 0 && month[0].minutes > 0 && (
        <Card className="flex items-center gap-3 p-4"><Trophy className="h-8 w-8 text-amber-500" /><div><p className="font-semibold">#{r.rank} of {r.total} this month</p><p className="text-sm text-muted">Based on study hours at the library. Keep going!</p></div></Card>
      )}

      {notices.length > 0 && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><Megaphone className="h-4 w-4" />Notices <Link href={`${b}/notices`} className="ml-auto text-sm font-normal text-brand">All</Link></h2>
          <div className="space-y-2">{notices.map((n) => <Card key={n.id} className="p-3"><p className="font-medium">{n.isPinned && "📌 "}{n.title}</p><p className="line-clamp-2 text-sm text-muted">{n.body}</p></Card>)}</div>
        </section>
      )}

      {headlines.length > 0 && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-semibold">Today&apos;s current affairs <Link href={`${b}/news`} className="ml-auto text-sm font-normal text-brand">More</Link></h2>
          <div className="space-y-2">{headlines.map((a) => <Link key={a.id} href={`${b}/news#${a.id}`}><Card className="p-3"><p className="text-xs text-muted">{NEWS_CATEGORIES[a.category as keyof typeof NEWS_CATEGORIES] ?? a.category} · {a.sourceName}</p><p className="font-medium leading-snug">{a.title}</p></Card></Link>)}</div>
        </section>
      )}

      {exams.length > 0 && (
        <section>
          <h2 className="mb-2 flex items-center gap-2 font-semibold"><GraduationCap className="h-4 w-4" />Upcoming exams</h2>
          <Card className="divide-y divide-line">{exams.map((e) => <div key={e.id} className="flex items-center justify-between p-3 text-sm"><span>{e.title}<span className="block text-xs text-muted">{e.organisation}</span></span><span className="text-right"><CalendarClock className="inline h-3.5 w-3.5" /> {fmtDate(e.examDate)}<span className="block text-xs text-muted">{Math.round((Date.parse(e.examDate) - Date.parse(d)) / 864e5)} days</span></span></div>)}</Card>
        </section>
      )}
      <p className="pt-2 text-center text-xs text-muted"><Clock className="inline h-3 w-3" /> {s.settings.hours.opening}–{s.settings.hours.closing} · {s.settings.contact.phone}</p>
    </div>
  );
}
