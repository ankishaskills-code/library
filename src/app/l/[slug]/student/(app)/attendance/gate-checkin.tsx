"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { QrScanner } from "@/components/qr-scanner";
import { Alert, Button } from "@/components/ui";
import { api } from "@/components/ui/client";

type R = { result: "entry" | "exit" | "duplicate" | "rejected"; message: string; warnings?: string[] };

export function GateCheckin({ slug }: { slug: string }) {
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<R | null>(null);
  const router = useRouter();
  if (!on) return <Button size="lg" className="w-full" onClick={() => { setOn(true); setRes(null); }}>Scan entrance QR to check in / out</Button>;
  return (
    <div className="space-y-3">
      <QrScanner compact paused={busy} onCode={async (code) => {
        setBusy(true);
        try {
          const r = await api<R>(`/api/t/${slug}/student/attendance/gate`, { body: { code } });
          setRes(r);
          if (r.result === "entry" || r.result === "exit") { setOn(false); navigator.vibrate?.(80); router.refresh(); }
        } catch (e) { setRes({ result: "rejected", message: e instanceof Error ? e.message : "Failed" }); } finally { setBusy(false); }
      }} />
      {res && <Alert tone={res.result === "entry" ? "green" : res.result === "exit" ? "blue" : res.result === "duplicate" ? "amber" : "red"} title={res.result.toUpperCase()}>{res.message}{res.warnings?.map((w) => <span key={w} className="block">{w}</span>)}</Alert>}
      <Button variant="ghost" className="w-full" onClick={() => setOn(false)}>Cancel</Button>
    </div>
  );
}
