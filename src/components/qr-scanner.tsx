"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Camera, CameraOff } from "lucide-react";
import { Button } from "./ui";

/**
 * Camera QR scanner (html5-qrcode, loaded lazily on the client). Calls onCode once per distinct code
 * within `cooldownMs` so a code held in front of the camera isn't submitted repeatedly.
 * Also works without a camera: USB/Bluetooth handheld scanners type into the fallback input + Enter.
 */
export function QrScanner({ onCode, cooldownMs = 3000, paused, autoStart = true, compact }: { onCode: (code: string) => void; cooldownMs?: number; paused?: boolean; autoStart?: boolean; compact?: boolean }) {
  const id = useId().replace(/:/g, "");
  const ref = useRef<{ stop: () => Promise<void>; isScanning: boolean } | null>(null);
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const cb = useRef(onCode);
  const pausedRef = useRef(paused);
  cb.current = onCode;
  pausedRef.current = paused;
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manual, setManual] = useState("");

  const emit = (code: string) => {
    const now = Date.now();
    if (pausedRef.current) return;
    if (code === last.current.code && now - last.current.at < cooldownMs) return;
    last.current = { code, at: now };
    cb.current(code);
  };

  const start = async () => {
    setError(null);
    try {
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode(`qr-${id}`, { verbose: false });
      await scanner.start({ facingMode: "environment" }, { fps: 10, qrbox: (w: number, h: number) => { const s = Math.floor(Math.min(w, h) * 0.7); return { width: s, height: s }; } }, (text: string) => emit(text), () => {});
      ref.current = scanner as unknown as { stop: () => Promise<void>; isScanning: boolean };
      setRunning(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e).includes("Permission") ? "Camera permission denied" : "Camera not available. Use a handheld scanner or manual entry.");
    }
  };
  const stop = async () => { try { if (ref.current?.isScanning) await ref.current.stop(); } catch { /* ignore */ } setRunning(false); };

  useEffect(() => {
    if (autoStart) void start();
    return () => { void stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden rounded-2xl bg-black ${compact ? "aspect-square" : "aspect-[4/3]"}`}>
        <div id={`qr-${id}`} className="h-full w-full [&_video]:h-full [&_video]:w-full [&_video]:object-cover" />
        {!running && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center text-white">
            <CameraOff className="h-10 w-10 opacity-60" />
            <p className="text-sm opacity-80">{error ?? "Camera is off"}</p>
            <Button type="button" onClick={start}><Camera className="h-4 w-4" />Start camera</Button>
          </div>
        )}
      </div>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (manual.trim()) { last.current = { code: "", at: 0 }; emit(manual.trim()); setManual(""); } }}>
        <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Handheld scanner / paste code" className="h-10 flex-1 rounded-lg border border-line bg-surface px-3 text-sm" aria-label="QR code text" />
        {running ? <Button type="button" variant="outline" onClick={stop}>Stop camera</Button> : null}
      </form>
    </div>
  );
}
