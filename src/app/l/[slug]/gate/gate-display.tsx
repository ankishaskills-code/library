"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";

/** Full-screen rotating entrance QR. Students scan it from the logged-in student app to check in/out. */
export function GateDisplay({ slug, name, color }: { slug: string; name: string; color: string }) {
  const [svg, setSvg] = useState("");
  const [left, setLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [clock, setClock] = useState("");
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let expiresAt = 0;
    const load = async () => {
      try {
        const res = await fetch(`/api/t/${slug}/gate/code`, { credentials: "same-origin" });
        const d = await res.json();
        if (!res.ok) throw new Error(d.error ?? "Failed");
        setSvg(await QRCode.toString(d.payload, { type: "svg", margin: 1, errorCorrectionLevel: "M" }));
        setError(null);
        expiresAt = Date.now() + d.expiresInMs;
        timer = setTimeout(load, Math.max(1000, d.expiresInMs + 300));
      } catch (e) { setError(e instanceof Error ? e.message : "Failed"); timer = setTimeout(load, 10000); }
    };
    load();
    const tick = setInterval(() => {
      setLeft(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
      setClock(new Date().toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }));
    }, 500);
    return () => { clearTimeout(timer); clearInterval(tick); };
  }, [slug]);
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-white p-6 text-slate-900" style={{ borderTop: `12px solid ${color}` }}>
      <h1 className="text-center text-3xl font-bold sm:text-4xl">{name}</h1>
      <p className="text-lg text-slate-600">Open the student app → <b>Check in</b> → scan this code</p>
      {error ? <p className="rounded-xl bg-red-50 p-6 text-red-700">{error}</p> : (
        <div className="w-[min(70vh,80vw)] rounded-3xl border-4 p-4 [&_svg]:h-auto [&_svg]:w-full" style={{ borderColor: color }} dangerouslySetInnerHTML={{ __html: svg }} />
      )}
      <div className="flex items-center gap-6 text-slate-500"><span className="text-2xl tabular-nums">{clock}</span><span>Code refreshes in {left}s</span></div>
      <p className="max-w-md text-center text-xs text-slate-400">The code changes automatically, so a photo of it cannot be reused later. Keep this screen visible at the entrance.</p>
    </div>
  );
}
