import "server-only";
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { t, TenantDb } from "../db/tenant";
import { conflict, notFound, badRequest } from "../http";
import { today } from "@/lib/time";
import type { StaffContext } from "../auth/context";
import { audit } from "./audit";

type Tx = Parameters<Parameters<TenantDb["transaction"]>[0]>[0];

/** Seat-sharing shifts: morning/evening/night can share a seat; everything else occupies the whole day. */
export const seatShift = (shift: string) => (["morning", "evening", "night"].includes(shift) ? shift : "full");

/**
 * Allocates (or reserves) a seat inside a transaction. Two layers of protection against double allocation:
 *  1. row lock on the seat + explicit overlap check (handles full-day vs partial-shift conflicts)
 *  2. a Postgres EXCLUDE constraint on (seat, shift, daterange) as the final guarantee
 */
export async function allocateSeatTx(tx: Tx, input: { seatId: string; studentId: string | null; membershipId?: string | null; shift: string; startDate: string; endDate: string; kind?: "allocated" | "reserved"; note?: string; createdBy?: string }) {
  const shift = seatShift(input.shift);
  if (input.endDate < input.startDate) throw badRequest("End date is before start date");
  const [seat] = await tx.select().from(t.seats).where(eq(t.seats.id, input.seatId)).for("update");
  if (!seat) throw notFound("Seat not found");
  if (seat.status !== "active") throw conflict(`Seat ${seat.code} is not available (${seat.status})`);
  const clashes = await tx.select({ id: t.seatAllocations.id, shift: t.seatAllocations.shift, studentId: t.seatAllocations.studentId })
    .from(t.seatAllocations)
    .where(and(
      eq(t.seatAllocations.seatId, input.seatId), eq(t.seatAllocations.status, "active"),
      lte(t.seatAllocations.startDate, input.endDate), gte(t.seatAllocations.endDate, input.startDate),
    ));
  const blocking = clashes.filter((c) => c.studentId !== input.studentId || input.studentId === null)
    .filter((c) => shift === "full" || c.shift === "full" || c.shift === shift);
  if (blocking.length) throw conflict(`Seat ${seat.code} is already allocated for overlapping dates/shift`);
  const [a] = await tx.insert(t.seatAllocations).values({
    seatId: input.seatId, studentId: input.studentId, membershipId: input.membershipId ?? null, shift, startDate: input.startDate,
    endDate: input.endDate, kind: input.kind ?? "allocated", note: input.note, createdBy: input.createdBy,
  }).returning();
  return { allocation: a, seat };
}

export async function releaseStudentSeats(db: TenantDb | Tx, studentId: string, fromDate = today()) {
  await db.update(t.seatAllocations).set({ status: "released" })
    .where(and(eq(t.seatAllocations.studentId, studentId), eq(t.seatAllocations.status, "active"), gte(t.seatAllocations.endDate, fromDate)));
}

export async function currentSeat(db: TenantDb, studentId: string, date = today()) {
  const [r] = await db.select({ seat: t.seats, allocation: t.seatAllocations, floor: t.floors }).from(t.seatAllocations)
    .innerJoin(t.seats, eq(t.seats.id, t.seatAllocations.seatId)).innerJoin(t.floors, eq(t.floors.id, t.seats.floorId))
    .where(and(eq(t.seatAllocations.studentId, studentId), eq(t.seatAllocations.status, "active"), lte(t.seatAllocations.startDate, date), gte(t.seatAllocations.endDate, date)))
    .limit(1);
  return r ?? null;
}

export async function seatMap(db: TenantDb, date = today()) {
  const floors = await db.select().from(t.floors).orderBy(asc(t.floors.sortOrder), asc(t.floors.createdAt));
  const seats = await db.select().from(t.seats).orderBy(asc(t.seats.posY), asc(t.seats.posX), asc(t.seats.code));
  const allocs = await db.select({ a: t.seatAllocations, s: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode } })
    .from(t.seatAllocations).leftJoin(t.students, eq(t.students.id, t.seatAllocations.studentId))
    .where(and(eq(t.seatAllocations.status, "active"), lte(t.seatAllocations.startDate, date), gte(t.seatAllocations.endDate, date)));
  const present = await db.select({ studentId: t.attendanceSessions.studentId }).from(t.attendanceSessions).where(eq(t.attendanceSessions.status, "open"));
  const presentSet = new Set(present.map((p) => p.studentId));
  const bySeat = new Map<string, typeof allocs>();
  for (const a of allocs) bySeat.set(a.a.seatId, [...(bySeat.get(a.a.seatId) ?? []), a]);
  const mapped = seats.map((s) => {
    const list = bySeat.get(s.id) ?? [];
    const status = s.status !== "active" ? s.status : list.some((l) => l.a.kind === "allocated") ? "occupied" : list.length ? "reserved" : "available";
    return {
      ...s, state: status,
      allocations: list.map((l) => ({ id: l.a.id, shift: l.a.shift, kind: l.a.kind, endDate: l.a.endDate, student: l.s?.id ? l.s : null, present: l.s?.id ? presentSet.has(l.s.id) : false })),
    };
  });
  const counts = { total: mapped.length, available: 0, occupied: 0, reserved: 0, maintenance: 0, disabled: 0 } as Record<string, number>;
  for (const s of mapped) counts[s.state] = (counts[s.state] ?? 0) + 1;
  return { floors, seats: mapped, counts };
}

export const floorSchema = z.object({ name: z.string().trim().min(1).max(60), gridCols: z.coerce.number().int().min(2).max(40).default(10), layoutImageUrl: z.string().optional().nullable(), branchId: z.string().uuid().optional().nullable() });
export const bulkSeatSchema = z.object({ floorId: z.string().uuid(), prefix: z.string().trim().max(5).default("S"), from: z.coerce.number().int().min(1), count: z.coerce.number().int().min(1).max(500), category: z.enum(["ac", "non_ac"]), room: z.string().max(40).optional() });
export const seatUpdateSchema = z.object({ code: z.string().trim().min(1).max(12).optional(), category: z.enum(["ac", "non_ac"]).optional(), status: z.enum(["active", "maintenance", "disabled"]).optional(), room: z.string().max(40).optional().nullable(), posX: z.coerce.number().int().min(0).optional(), posY: z.coerce.number().int().min(0).optional() });

export async function addSeats(ctx: StaffContext, input: z.infer<typeof bulkSeatSchema>) {
  const d = bulkSeatSchema.parse(input);
  const [floor] = await ctx.db.select().from(t.floors).where(eq(t.floors.id, d.floorId));
  if (!floor) throw notFound("Floor not found");
  const [{ n }] = await ctx.db.select({ n: sql<number>`count(*)::int` }).from(t.seats).where(eq(t.seats.floorId, d.floorId));
  const rows = Array.from({ length: d.count }, (_, i) => {
    const idx = n + i;
    return { floorId: d.floorId, code: `${d.prefix}${String(d.from + i).padStart(3, "0")}`, category: d.category, room: d.room, posX: idx % floor.gridCols, posY: Math.floor(idx / floor.gridCols) };
  });
  const inserted = await ctx.db.insert(t.seats).values(rows).onConflictDoNothing().returning();
  await audit(ctx, "seats.added", "floor", d.floorId, { count: inserted.length });
  return inserted;
}

export const allocationSchema = z.object({
  seatId: z.string().uuid(), studentId: z.string().uuid().nullable(), shift: z.enum(["full", "morning", "evening", "night"]).default("full"),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  kind: z.enum(["allocated", "reserved"]).default("allocated"), note: z.string().max(200).optional(),
});

export async function allocateSeat(ctx: StaffContext, input: z.infer<typeof allocationSchema>) {
  const d = allocationSchema.parse(input);
  const r = await ctx.db.transaction((tx) => allocateSeatTx(tx, { ...d, createdBy: ctx.staff.id }));
  await audit(ctx, `seat.${d.kind}`, "seat", d.seatId, { studentId: d.studentId, from: d.startDate, to: d.endDate, shift: d.shift });
  return r.allocation;
}

/** Transfer: releases the student's current allocation(s) from today and allocates the new seat for the remaining period. */
export async function transferSeat(ctx: StaffContext, studentId: string, newSeatId: string) {
  const cur = await currentSeat(ctx.db, studentId);
  if (!cur) throw badRequest("Student has no active seat to transfer");
  const r = await ctx.db.transaction(async (tx) => {
    await tx.update(t.seatAllocations).set({ status: "released" }).where(eq(t.seatAllocations.id, cur.allocation.id));
    return allocateSeatTx(tx, {
      seatId: newSeatId, studentId, membershipId: cur.allocation.membershipId, shift: cur.allocation.shift,
      startDate: today() > cur.allocation.startDate ? today() : cur.allocation.startDate, endDate: cur.allocation.endDate, createdBy: ctx.staff.id,
    });
  });
  await audit(ctx, "seat.transferred", "student", studentId, { from: cur.seat.code, to: r.seat.code });
  return r.allocation;
}

export async function releaseAllocation(ctx: StaffContext, allocationId: string) {
  await ctx.db.update(t.seatAllocations).set({ status: "released" }).where(eq(t.seatAllocations.id, allocationId));
  await audit(ctx, "seat.released", "seat_allocation", allocationId);
}

/** Availability calendar: per day count of free seats over a range. */
export async function availabilityCalendar(db: TenantDb, from: string, days: number) {
  const r = await db.execute<{ day: string; occupied: number }>(sql`
    with d as (select generate_series(${from}::date, ${from}::date + (${days}::int - 1), interval '1 day')::date as day)
    select d.day::text as day, (select count(distinct seat_id) from seat_allocations a where a.status='active' and a.start_date <= d.day and a.end_date >= d.day)::int as occupied
    from d order by d.day`);
  const [{ total }] = await db.select({ total: sql<number>`count(*)::int` }).from(t.seats).where(eq(t.seats.status, "active"));
  return r.rows.map((x) => ({ day: x.day, occupied: x.occupied, available: Math.max(total - x.occupied, 0), total }));
}

export async function freeSeats(db: TenantDb, opts: { category?: string; shift: string; startDate: string; endDate: string }) {
  const shift = seatShift(opts.shift);
  const rows = await db.execute<{ id: string; code: string; category: string; floor: string }>(sql`
    select s.id, s.code, s.category, f.name as floor from seats s join floors f on f.id = s.floor_id
    where s.status = 'active' ${opts.category && opts.category !== "any" ? sql`and s.category = ${opts.category}` : sql``}
      and not exists (select 1 from seat_allocations a where a.seat_id = s.id and a.status = 'active'
        and a.start_date <= ${opts.endDate}::date and a.end_date >= ${opts.startDate}::date
        and (${shift} = 'full' or a.shift = 'full' or a.shift = ${shift}))
    order by f.sort_order, s.code limit 500`);
  return rows.rows;
}

export { inArray };
