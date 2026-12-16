"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { Avatar, Badge, Button, Field, Input, Select, cn } from "@/components/ui";
import { api, ActionButton, Modal, toast } from "@/components/ui/client";
import { fmtDate, titleCase } from "@/lib/format";

type Alloc = { id: string; shift: string; kind: string; endDate: string; student: { id: string; fullName: string; studentCode: string } | null; present: boolean };
type Seat = { id: string; floorId: string; code: string; room: string | null; category: string; status: string; state: string; allocations: Alloc[] };
type Floor = { id: string; name: string; gridCols: number };

const STATE: Record<string, string> = {
  available: "border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  occupied: "border-brand/40 bg-brand-soft text-brand",
  reserved: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  maintenance: "border-slate-300 bg-slate-100 text-slate-500 line-through dark:border-slate-700 dark:bg-slate-800",
  disabled: "border-dashed border-slate-300 bg-transparent text-slate-400 dark:border-slate-700",
};

export function SeatBoard({ slug, floors, seats, canManage, today }: { slug: string; floors: Floor[]; seats: Seat[]; canManage: boolean; today: string }) {
  const [floorId, setFloorId] = useState(floors[0]?.id ?? "");
  const [sel, setSel] = useState<Seat | null>(null);
  const [filter, setFilter] = useState("");
  const floor = floors.find((f) => f.id === floorId);
  const list = seats.filter((s) => s.floorId === floorId && (!filter || s.state === filter));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {floors.map((f) => <button key={f.id} onClick={() => setFloorId(f.id)} className={cn("rounded-lg px-3 py-1.5 text-sm font-medium", f.id === floorId ? "bg-brand text-white" : "bg-surface-2 text-muted hover:text-ink")}>{f.name} <span className="opacity-70">({seats.filter((s) => s.floorId === f.id).length})</span></button>)}
        <div className="ml-auto flex flex-wrap gap-2 text-xs">
          {["available", "occupied", "reserved", "maintenance"].map((k) => (
            <button key={k} onClick={() => setFilter(filter === k ? "" : k)} className={cn("flex items-center gap-1.5 rounded-full border px-2.5 py-1", filter === k ? "border-ink" : "border-line")}>
              <span className={cn("h-3 w-3 rounded border", STATE[k])} />{titleCase(k)}
            </button>
          ))}
        </div>
      </div>
      {floor && (
        <div className="grid gap-2" style={{ gridTemplateColumns: `repeat(auto-fill, minmax(64px, 1fr))` }}>
          {list.map((s) => {
            const a = s.allocations[0];
            return (
              <button key={s.id} onClick={() => setSel(s)} title={a?.student ? `${a.student.fullName} · till ${a.endDate}` : titleCase(s.state)}
                className={cn("relative flex aspect-square flex-col items-center justify-center rounded-xl border-2 text-xs font-semibold transition", STATE[s.state])}>
                {s.code}
                {s.category === "ac" && <span className="text-[9px] font-normal opacity-70">AC</span>}
                {s.allocations.length > 1 && <span className="text-[9px] font-normal">{s.allocations.length} shifts</span>}
                {s.allocations.some((x) => x.present) && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-emerald-500" aria-label="Student present" />}
              </button>
            );
          })}
          {list.length === 0 && <p className="col-span-full py-10 text-center text-sm text-muted">No seats {filter ? `that are ${filter}` : "on this floor yet"}.</p>}
        </div>
      )}
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? `Seat ${sel.code}` : ""}>
        {sel && <SeatDetail slug={slug} seat={sel} canManage={canManage} today={today} onDone={() => setSel(null)} />}
      </Modal>
    </div>
  );
}

function SeatDetail({ slug, seat, canManage, today, onDone }: { slug: string; seat: Seat; canManage: boolean; today: string; onDone: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; fullName: string; studentCode: string; photoUrl: string | null }[]>([]);
  const [student, setStudent] = useState<{ id: string; fullName: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<{ students: typeof hits }>(`/api/t/${slug}/search?q=${encodeURIComponent(q)}`).then((r) => setHits(r.students)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, slug]);
  const done = () => { onDone(); router.refresh(); };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2"><Badge tone={seat.state === "available" ? "green" : seat.state === "occupied" ? "brand" : "amber"}>{titleCase(seat.state)}</Badge><Badge>{seat.category === "ac" ? "AC" : "Non-AC"}</Badge>{seat.room && <Badge>{seat.room}</Badge>}</div>
      {seat.allocations.length > 0 && (
        <div className="space-y-2">
          {seat.allocations.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 rounded-lg border border-line p-3 text-sm">
              <div>{a.student ? <a className="font-medium hover:text-brand" href={`/l/${slug}/dashboard/students/${a.student.id}`}>{a.student.fullName}</a> : <span className="font-medium">Reserved</span>}
                <p className="text-xs text-muted">{titleCase(a.shift)} · {a.kind} · till {fmtDate(a.endDate)} {a.present && "· inside now"}</p></div>
              {canManage && <ActionButton url={`/api/t/${slug}/allocations/${a.id}/release`} confirm="Release this seat?" onDone={done}>Release</ActionButton>}
            </div>
          ))}
        </div>
      )}
      {canManage && seat.status === "active" && (
        <form className="space-y-3 rounded-lg border border-line p-4" onSubmit={async (e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          setBusy(true);
          try {
            await api(`/api/t/${slug}/seats/allocate`, { body: { seatId: seat.id, studentId: student?.id ?? null, shift: f.get("shift"), startDate: f.get("startDate"), endDate: f.get("endDate"), kind: student ? "allocated" : "reserved" } });
            toast.success(student ? "Seat allocated" : "Seat reserved"); done();
          } catch (err) { toast.error(err instanceof Error ? err.message : "Failed"); } finally { setBusy(false); }
        }}>
          <p className="text-sm font-medium">Allocate / reserve</p>
          {student ? <p className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm">{student.fullName}<button type="button" className="text-xs text-muted" onClick={() => setStudent(null)}>change</button></p> : (
            <div>
              <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search student (leave empty to just reserve)" className="h-9 w-full rounded-lg border border-line bg-surface pl-9 pr-3 text-sm" /></div>
              {hits.map((h) => <button type="button" key={h.id} onClick={() => { setStudent(h); setHits([]); setQ(""); }} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-surface-2"><Avatar src={h.photoUrl} name={h.fullName} size={28} />{h.fullName} <span className="text-xs text-muted">{h.studentCode}</span></button>)}
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Field label="Shift"><Select name="shift" defaultValue="full"><option value="full">Full day</option><option value="morning">Morning</option><option value="evening">Evening</option><option value="night">Night</option></Select></Field>
            <Field label="From"><Input type="date" name="startDate" defaultValue={today} required /></Field>
            <Field label="To"><Input type="date" name="endDate" defaultValue={new Date(Date.parse(today) + 29 * 864e5).toISOString().slice(0, 10)} required /></Field>
          </div>
          <Button type="submit" loading={busy} size="sm">{student ? "Allocate seat" : "Reserve seat"}</Button>
          <p className="text-xs text-muted">Overlapping bookings for the same shift are rejected by the database, so a seat can never be double-allocated.</p>
        </form>
      )}
      {canManage && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {seat.status !== "maintenance" && <ActionButton url={`/api/t/${slug}/seats/${seat.id}`} method="PATCH" body={{ status: "maintenance" }} onDone={done}>Mark under maintenance</ActionButton>}
          {seat.status !== "active" && <ActionButton url={`/api/t/${slug}/seats/${seat.id}`} method="PATCH" body={{ status: "active" }} onDone={done}>Mark active</ActionButton>}
          <ActionButton url={`/api/t/${slug}/seats/${seat.id}`} method="PATCH" body={{ category: seat.category === "ac" ? "non_ac" : "ac" }} onDone={done}>Make {seat.category === "ac" ? "Non-AC" : "AC"}</ActionButton>
          {seat.allocations.length === 0 && <ActionButton url={`/api/t/${slug}/seats/${seat.id}`} method="DELETE" confirm="Delete this seat?" onDone={done}>Delete</ActionButton>}
        </div>
      )}
    </div>
  );
}
