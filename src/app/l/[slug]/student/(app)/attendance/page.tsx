import { and, desc, eq, gte, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { studentPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { studentQrPayload } from "@/server/services/attendance";
import { Card, CardBody, CardHeader, Badge, Alert, EmptyState } from "@/components/ui";
import { fmtDate, fmtDuration, fmtTime } from "@/lib/format";
import { addDays, today } from "@/lib/time";
import { GateCheckin } from "./gate-checkin";

export const dynamic = "force-dynamic";

export default async function StudentAttendance({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const d = today();
  const from = addDays(d, -34);
  const [rows, open] = await Promise.all([
    s.db.select().from(t.attendanceSessions).where(and(eq(t.attendanceSessions.studentId, s.student.id), gte(t.attendanceSessions.sessionDate, from))).orderBy(desc(t.attendanceSessions.entryAt)),
    s.db.select().from(t.attendanceSessions).where(and(eq(t.attendanceSessions.studentId, s.student.id), eq(t.attendanceSessions.status, "open"))).limit(1),
  ]);
  const byDay = new Map<string, number>();
  for (const r of rows) byDay.set(r.sessionDate, (byDay.get(r.sessionDate) ?? 0) + (r.durationMinutes ?? 0));
  const days = Array.from({ length: 35 }, (_, i) => addDays(from, i));
  const gate = hasFeature(s, "gate_qr") && s.settings.attendance.gateQrEnabled;
  const qr = await QRCode.toString(studentQrPayload(slug, s.student.qrToken), { type: "svg", margin: 1 });
  const total = rows.reduce((a, r) => a + (r.durationMinutes ?? 0), 0);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Attendance</h1>
      {open[0] ? <Alert tone="green" title="Checked in">Since {fmtTime(open[0].entryAt)}</Alert> : <Alert tone="gray">You are not checked in.</Alert>}
      <Card><CardBody className="space-y-4">
        {gate && <GateCheckin slug={slug} />}
        <div className="text-center">
          <p className="mb-2 text-sm text-muted">{gate ? "Or show" : "Show"} this QR to the staff scanner</p>
          <div className="mx-auto w-52 rounded-xl bg-white p-2 [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
          <p className="mt-2 font-mono text-xs text-muted">{s.student.studentCode}</p>
        </div>
      </CardBody></Card>
      <Card>
        <CardHeader title="Last 5 weeks" description={`${byDay.size} days · ${fmtDuration(total)}`} />
        <CardBody>
          <div className="grid grid-cols-7 gap-1.5">
            {["S", "M", "T", "W", "T", "F", "S"].map((x, i) => <span key={i} className="text-center text-[10px] text-muted">{x}</span>)}
            {Array.from({ length: new Date(`${from}T00:00:00Z`).getUTCDay() }, (_, i) => <span key={`p${i}`} />)}
            {days.map((day) => {
              const m = byDay.get(day);
              const lvl = m === undefined ? 0 : m >= 360 ? 4 : m >= 180 ? 3 : m >= 60 ? 2 : 1;
              return <span key={day} title={`${fmtDate(day)}${m !== undefined ? ` · ${fmtDuration(m)}` : ""}`} className={`flex aspect-square items-center justify-center rounded-md text-[10px] ${["bg-surface-2 text-muted", "bg-brand/20", "bg-brand/40", "bg-brand/70 text-white", "bg-brand text-white"][lvl]} ${day === d ? "ring-2 ring-ink" : ""}`}>{Number(day.slice(8))}</span>;
            })}
          </div>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Sessions" />
        {rows.length === 0 ? <EmptyState title="No visits yet" /> : (
          <div className="divide-y divide-line">
            {rows.slice(0, 40).map((r) => (
              <div key={r.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span>{fmtDate(r.sessionDate)}<span className="block text-xs text-muted">{fmtTime(r.entryAt)} – {r.exitAt ? fmtTime(r.exitAt) : "now"}</span></span>
                <span className="text-right">{fmtDuration(r.durationMinutes)}{r.isLate && <Badge tone="amber" className="ml-1">Late</Badge>}{r.status === "auto_closed" && <Badge className="ml-1">Auto</Badge>}</span>
              </div>
            ))}
          </div>)}
      </Card>
    </div>
  );
}
