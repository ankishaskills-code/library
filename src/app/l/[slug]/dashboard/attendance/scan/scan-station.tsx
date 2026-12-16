"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { LogIn, LogOut, AlertTriangle, XCircle, Search, Volume2, VolumeX } from "lucide-react";
import { QrScanner } from "@/components/qr-scanner";
import { Avatar, Badge, Button, Card, CardBody, CardHeader, Select } from "@/components/ui";
import { api, toast } from "@/components/ui/client";
import { fmtDate, fmtTime, inr } from "@/lib/format";

type ScanResult = { result: "entry" | "exit" | "duplicate" | "rejected"; message: string; warnings?: string[]; student?: { id: string; fullName: string; studentCode: string; photoUrl: string | null; planName: string | null; validTill: string | null; seat: string | null; due: number } };
type Live = { rows: { session: { id: string; entryAt: string; exitAt: string | null; status: string; isLate: boolean }; student: { id: string; fullName: string; studentCode: string; photoUrl: string | null } }[]; stats: { present: number; visits: number; late: number } };

const STYLE = {
  entry: { cls: "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50", icon: LogIn, tone: "text-emerald-700 dark:text-emerald-300", freq: 880 },
  exit: { cls: "border-blue-500 bg-blue-50 dark:bg-blue-950/50", icon: LogOut, tone: "text-blue-700 dark:text-blue-300", freq: 660 },
  duplicate: { cls: "border-amber-500 bg-amber-50 dark:bg-amber-950/50", icon: AlertTriangle, tone: "text-amber-700 dark:text-amber-300", freq: 440 },
  rejected: { cls: "border-red-500 bg-red-50 dark:bg-red-950/50", icon: XCircle, tone: "text-red-700 dark:text-red-300", freq: 220 },
};

function beep(freq: number) {
  try {
    const ctx = new AudioContext(); const o = ctx.createOscillator(); const g = ctx.createGain();
    o.frequency.value = freq; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(0.15, ctx.currentTime);
    o.start(); o.stop(ctx.currentTime + 0.18); o.onended = () => ctx.close();
  } catch { /* no audio */ }
}

export function ScanStation({ slug, devices, canOverride }: { slug: string; devices: string[]; canOverride: boolean }) {
  const [device, setDevice] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<ScanResult | null>(null);
  const [live, setLive] = useState<Live | null>(null);
  const [sound, setSound] = useState(true);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; fullName: string; studentCode: string; photoUrl: string | null }[]>([]);
  const clearTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => { setDevice(localStorage.getItem(`scan-device:${slug}`) ?? devices[0] ?? ""); }, [slug, devices]);
  const loadLive = useCallback(() => api<Live>(`/api/t/${slug}/attendance/live`).then(setLive).catch(() => {}), [slug]);
  useEffect(() => { loadLive(); const t = setInterval(loadLive, 15000); return () => clearInterval(t); }, [loadLive]);

  const show = (r: ScanResult) => {
    setRes(r);
    if (sound) beep(STYLE[r.result].freq);
    if (navigator.vibrate) navigator.vibrate(r.result === "rejected" ? [80, 60, 80] : 60);
    clearTimeout(clearTimer.current);
    clearTimer.current = setTimeout(() => setRes(null), 8000);
    if (r.result === "entry" || r.result === "exit") loadLive();
  };

  const onCode = async (code: string) => {
    if (busy) return;
    setBusy(true);
    try { show(await api<ScanResult>(`/api/t/${slug}/attendance/scan`, { body: { code, device: device || null } })); }
    catch (e) { show({ result: "rejected", message: e instanceof Error ? e.message : "Scan failed" }); }
    finally { setBusy(false); }
  };

  const manual = async (studentId: string, override = false) => {
    let reason: string | undefined;
    if (override) { const r = window.prompt("Reason for override?"); if (!r) return; reason = r; }
    try { show(await api<ScanResult>(`/api/t/${slug}/attendance/manual`, { body: { studentId, override, reason } })); setQ(""); setHits([]); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); }
  };

  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<{ students: typeof hits }>(`/api/t/${slug}/search?q=${encodeURIComponent(q)}`).then((r) => setHits(r.students)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, slug]);

  const S = res ? STYLE[res.result] : null;
  return (
    <div className="grid gap-6 lg:grid-cols-5">
      <div className="space-y-4 lg:col-span-2">
        <div className="flex items-center gap-2">
          {devices.length > 0 && (
            <Select value={device} onChange={(e) => { setDevice(e.target.value); localStorage.setItem(`scan-device:${slug}`, e.target.value); }} className="flex-1" aria-label="Scanner device">
              {devices.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
          )}
          <Button variant="ghost" size="icon" onClick={() => setSound(!sound)} aria-label="Toggle sound">{sound ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}</Button>
        </div>
        <QrScanner onCode={onCode} paused={busy} />
        <Card>
          <CardHeader title="Manual check-in / out" description="For students without their card. Logged with your name." />
          <CardBody className="space-y-2">
            <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile or ID" className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm" /></div>
            {hits.map((h) => (
              <div key={h.id} className="flex items-center justify-between gap-2 rounded-lg border border-line p-2">
                <span className="flex items-center gap-2 text-sm"><Avatar src={h.photoUrl} name={h.fullName} size={32} /><span>{h.fullName}<span className="block text-xs text-muted">{h.studentCode}</span></span></span>
                <span className="flex gap-1"><Button size="sm" onClick={() => manual(h.id)}>Toggle</Button>{canOverride && <Button size="sm" variant="ghost" onClick={() => manual(h.id, true)} title="Bypass membership/time checks">Override</Button>}</span>
              </div>
            ))}
          </CardBody>
        </Card>
      </div>
      <div className="space-y-4 lg:col-span-3">
        <div aria-live="assertive" className={`min-h-[220px] rounded-2xl border-2 p-5 transition ${S ? S.cls : "border-dashed border-line"}`}>
          {!res ? <div className="flex h-full min-h-[180px] items-center justify-center text-center text-muted">Scan a student ID card.<br />First scan = ENTRY, next scan = EXIT.</div> : (
            <div className="flex gap-5">
              {res.student && <Avatar src={res.student.photoUrl} name={res.student.fullName} size={112} className="shrink-0 rounded-2xl" />}
              <div className="min-w-0 flex-1">
                <p className={`flex items-center gap-2 text-2xl font-bold ${S!.tone}`}>{(() => { const I = S!.icon; return <I className="h-7 w-7" />; })()}{res.result === "entry" ? "ENTRY" : res.result === "exit" ? "EXIT" : res.result === "duplicate" ? "ALREADY SCANNED" : "DENIED"}</p>
                {res.student && <p className="mt-1 text-xl font-semibold">{res.student.fullName} <span className="text-sm font-normal text-muted">{res.student.studentCode}</span></p>}
                <p className="mt-1 text-sm">{res.message}</p>
                {res.student && (
                  <div className="mt-3 flex flex-wrap gap-2 text-sm">
                    <Badge tone={res.student.planName ? "green" : "red"}>{res.student.planName ? `${res.student.planName} · till ${fmtDate(res.student.validTill)}` : "No active plan"}</Badge>
                    {res.student.seat && <Badge tone="violet">Seat {res.student.seat}</Badge>}
                    {res.student.due > 0 && <Badge tone="red">Due {inr(res.student.due)}</Badge>}
                  </div>
                )}
                {res.warnings?.map((w) => <p key={w} className="mt-2 flex items-center gap-1 text-sm text-amber-700 dark:text-amber-300"><AlertTriangle className="h-4 w-4" />{w}</p>)}
                {res.result === "rejected" && res.student && canOverride && <Button size="sm" variant="outline" className="mt-3" onClick={() => manual(res.student!.id, true)}>Allow entry (override)</Button>}
              </div>
            </div>
          )}
        </div>
        <Card>
          <CardHeader title="Today" description={live ? `${live.stats.present} inside now · ${live.stats.visits} visited · ${live.stats.late} late` : "Loading…"} />
          <div className="max-h-[420px] divide-y divide-line overflow-y-auto">
            {live?.rows.length === 0 && <p className="p-5 text-sm text-muted">No scans yet today.</p>}
            {live?.rows.map((r) => (
              <div key={r.session.id} className="flex items-center justify-between gap-3 px-5 py-2.5 text-sm">
                <span className="flex items-center gap-3"><Avatar src={r.student.photoUrl} name={r.student.fullName} size={32} /><span>{r.student.fullName}<span className="block text-xs text-muted">{r.student.studentCode}</span></span></span>
                <span className="text-right">{fmtTime(r.session.entryAt)} → {r.session.exitAt ? fmtTime(r.session.exitAt) : <Badge tone="green">Inside</Badge>}{r.session.isLate && <span className="block text-xs text-amber-600">late</span>}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
