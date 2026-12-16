import { Plus, Armchair } from "lucide-react";
import { staffPage, requireFeature } from "@/server/auth/context";
import { seatMap, availabilityCalendar } from "@/server/services/seats";
import { Card, CardBody, CardHeader, PageHeader, Stat, EmptyState, Field, Input, Select, Tabs } from "@/components/ui";
import { ApiForm, ModalButton } from "@/components/ui/client";
import { today } from "@/lib/time";
import { SeatBoard } from "./seat-board";

export const dynamic = "force-dynamic";

export default async function Seats({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const { tab = "map" } = await searchParams;
  const s = await staffPage(slug, ["seats.view", "seats.manage"]);
  requireFeature(s, "seats");
  const d = today();
  const map = await seatMap(s.db, d);
  const can = s.permissions.has("seats.manage");
  const api = `/api/t/${slug}`;
  const cal = tab === "calendar" ? await availabilityCalendar(s.db, d, 30) : null;
  return (
    <>
      <PageHeader title="Seats" description="Live seat map. Green dot = student is inside right now." actions={can && <>
        <ModalButton variant="outline" label="Add floor / room" title="Add floor or room" icon={<Plus className="h-4 w-4" />}>
          <ApiForm action={`${api}/floors`} successMessage="Floor added">
            <Field label="Name" required><Input name="name" required placeholder="e.g. First floor – AC hall" /></Field>
          </ApiForm></ModalButton>
        {map.floors.length > 0 && <ModalButton label="Add seats" title="Add seats in bulk" icon={<Plus className="h-4 w-4" />}>
          <ApiForm action={`${api}/seats/bulk`} successMessage="Seats added">
            <Field label="Floor / room"><Select name="floorId">{map.floors.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</Select></Field>
            <div className="grid grid-cols-3 gap-3">
              <Field label="Prefix"><Input name="prefix" defaultValue="S" maxLength={5} /></Field>
              <Field label="Start no."><Input name="from" type="number" data-type="number" min={1} defaultValue={map.counts.total + 1} /></Field>
              <Field label="How many"><Input name="count" type="number" data-type="number" min={1} max={500} defaultValue={10} /></Field>
            </div>
            <Field label="Category"><Select name="category" defaultValue="non_ac"><option value="non_ac">Non-AC</option><option value="ac">AC</option></Select></Field>
          </ApiForm></ModalButton>}
      </>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Total seats" value={map.counts.total} icon={Armchair} />
        <Stat label="Available" value={map.counts.available ?? 0} tone="green" />
        <Stat label="Occupied" value={map.counts.occupied ?? 0} sub={map.counts.total ? `${Math.round(((map.counts.occupied ?? 0) / map.counts.total) * 100)}% occupancy` : undefined} tone="brand" />
        <Stat label="Reserved / maintenance" value={(map.counts.reserved ?? 0) + (map.counts.maintenance ?? 0)} tone="amber" />
      </div>
      <Tabs active={tab} tabs={[{ key: "map", label: "Seat map", href: "?tab=map" }, { key: "calendar", label: "Availability (30 days)", href: "?tab=calendar" }]} />
      {tab === "map" ? (
        <Card><CardBody>
          {map.floors.length === 0 ? <EmptyState icon={Armchair} title="No floors yet" description="Add a floor or room, then add seats to it." /> :
            <SeatBoard slug={slug} floors={map.floors} seats={map.seats.map((x) => ({ ...x, allocations: x.allocations.map((a) => ({ ...a })) }))} canManage={can} today={d} />}
        </CardBody></Card>
      ) : (
        <Card><CardHeader title="Free seats per day" description="Full-day availability for the next 30 days — useful when quoting start dates to new students." />
          <CardBody>
            <div className="grid grid-cols-5 gap-2 sm:grid-cols-10">
              {cal!.map((c) => {
                const pct = c.total ? c.available / c.total : 0;
                return <div key={c.day} className="rounded-lg border border-line p-2 text-center" title={`${c.available} of ${c.total} free`}>
                  <p className="text-[10px] text-muted">{new Date(`${c.day}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</p>
                  <p className={`text-lg font-semibold tabular-nums ${pct < 0.1 ? "text-red-600" : pct < 0.3 ? "text-amber-600" : "text-emerald-600"}`}>{c.available}</p>
                </div>;
              })}
            </div>
          </CardBody></Card>
      )}
    </>
  );
}
