"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Avatar, Card, CardBody, CardHeader } from "@/components/ui";
import { api } from "@/components/ui/client";
import { inr } from "@/lib/format";
import { PaymentForm, type OpenCharge } from "../../forms";

type Hit = { id: string; fullName: string; studentCode: string; mobile: string; photoUrl: string | null };
type Profile = { student: { id: string; fullName: string; studentCode: string }; charges: { id: string; description: string; amount: string; discount: string; paidAmount: string; status: string; dueDate: string }[]; balance: { due: number; overdue: number; credit: number } };

export function Collect({ slug }: { slug: string }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [p, setP] = useState<Profile | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<{ students: Hit[] }>(`/api/t/${slug}/search?q=${encodeURIComponent(q)}`).then((r) => setHits(r.students)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, slug]);
  const pick = async (id: string) => { setHits([]); setQ(""); setP(await api<Profile>(`/api/t/${slug}/students/${id}/dues`)); };
  const charges: OpenCharge[] = p ? p.charges.filter((c) => c.status === "unpaid" || c.status === "partial").map((c) => ({ id: c.id, description: c.description, outstanding: Number(c.amount) - Number(c.discount) - Number(c.paidAmount), dueDate: c.dueDate })) : [];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Card><CardBody>
        <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted" /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search student by name, mobile or ID" className="h-10 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm" /></div>
        {hits.length > 0 && <div className="mt-2 divide-y divide-line rounded-lg border border-line">{hits.map((h) => (
          <button key={h.id} onClick={() => pick(h.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-surface-2"><Avatar src={h.photoUrl} name={h.fullName} size={32} /><span>{h.fullName}<span className="block text-xs text-muted">{h.studentCode} · {h.mobile}</span></span></button>
        ))}</div>}
      </CardBody></Card>
      {p && (
        <Card>
          <CardHeader title={`${p.student.fullName} · ${p.student.studentCode}`} description={`Due ${inr(p.balance.due)}${p.balance.overdue ? ` · overdue ${inr(p.balance.overdue)}` : ""}${p.balance.credit ? ` · credit ${inr(p.balance.credit)}` : ""}`} />
          <CardBody><PaymentForm key={p.student.id} slug={slug} studentId={p.student.id} charges={charges} suggested={p.balance.due} onDone={() => setP(null)} /></CardBody>
        </Card>
      )}
    </div>
  );
}
