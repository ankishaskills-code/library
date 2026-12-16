"use client";
import { useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import { Button, Input, cn } from "@/components/ui";
import { api, toast } from "@/components/ui/client";

const PRESETS = [{ label: "25 / 5", focus: 25, rest: 5 }, { label: "50 / 10", focus: 50, rest: 10 }, { label: "90 / 15", focus: 90, rest: 15 }];

export function Pomodoro({ slug }: { slug: string }) {
  const [preset, setPreset] = useState(PRESETS[0]);
  const [phase, setPhase] = useState<"focus" | "rest">("focus");
  const [left, setLeft] = useState(PRESETS[0].focus * 60);
  const [running, setRunning] = useState(false);
  const [label, setLabel] = useState("");
  const endAt = useRef(0);
  useEffect(() => {
    if (!running) return;
    endAt.current = Date.now() + left * 1000;
    const t = setInterval(async () => {
      const l = Math.max(0, Math.round((endAt.current - Date.now()) / 1000));
      setLeft(l);
      if (l === 0) {
        clearInterval(t); setRunning(false);
        navigator.vibrate?.([200, 100, 200]);
        if (phase === "focus") {
          await api(`/api/t/${slug}/student/study-session`, { body: { minutes: preset.focus, label: label || undefined } }).catch(() => {});
          toast.success(`Focus session done (${preset.focus} min). Take a break!`);
          setPhase("rest"); setLeft(preset.rest * 60);
        } else { toast.success("Break over — ready for the next session?"); setPhase("focus"); setLeft(preset.focus * 60); }
      }
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running]);
  const total = (phase === "focus" ? preset.focus : preset.rest) * 60;
  const pct = 1 - left / total;
  const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");
  return (
    <div className="space-y-5 text-center">
      <div className="flex justify-center gap-2">{PRESETS.map((p) => <button key={p.label} disabled={running} onClick={() => { setPreset(p); setPhase("focus"); setLeft(p.focus * 60); }} className={cn("rounded-full px-3 py-1 text-sm", p === preset ? "bg-brand text-white" : "bg-surface")}>{p.label}</button>)}</div>
      <div className="relative mx-auto h-64 w-64">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90"><circle cx="50" cy="50" r="45" fill="none" stroke="var(--line)" strokeWidth="4" /><circle cx="50" cy="50" r="45" fill="none" stroke={phase === "focus" ? "var(--brand)" : "#10b981"} strokeWidth="4" strokeLinecap="round" strokeDasharray={`${pct * 282.7} 282.7`} /></svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center"><p className="text-5xl font-bold tabular-nums">{mm}:{ss}</p><p className="text-sm uppercase tracking-wide text-muted">{phase === "focus" ? "Focus" : "Break"}</p></div>
      </div>
      <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="What are you studying? (optional)" maxLength={60} className="mx-auto max-w-xs" />
      <div className="flex justify-center gap-3">
        <Button size="lg" onClick={() => setRunning(!running)}>{running ? <><Pause className="h-5 w-5" />Pause</> : <><Play className="h-5 w-5" />Start</>}</Button>
        <Button size="lg" variant="outline" onClick={() => { setRunning(false); setPhase("focus"); setLeft(preset.focus * 60); }}><RotateCcw className="h-5 w-5" /></Button>
      </div>
      <p className="text-xs text-muted">Keep this screen open. Completed focus sessions are added to your study log.</p>
    </div>
  );
}
