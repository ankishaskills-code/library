import "server-only";
import { and, asc, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { t, TenantDb } from "../db/tenant";
import { newTxnId } from "../crypto";
import { badRequest, notFound } from "../http";
import { today } from "@/lib/time";
import type { StaffContext, TenantContext } from "../auth/context";
import { audit } from "./audit";
import { notifyStudent } from "./notify";

export const toPaise = (v: string | number) => Math.round(Number(v) * 100);
export const fromPaise = (p: number) => (p / 100).toFixed(2);

type Tx = Parameters<Parameters<TenantDb["transaction"]>[0]>[0];
type DbOrTx = TenantDb | Tx;

export const chargeSchema = z.object({
  studentId: z.string().uuid(),
  type: z.enum(["admission", "membership", "monthly", "deposit", "additional", "late_fee"]),
  description: z.string().trim().min(2).max(200),
  amount: z.coerce.number().min(0).max(1_000_000),
  discount: z.coerce.number().min(0).max(1_000_000).default(0),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  membershipId: z.string().uuid().optional().nullable(),
});

export const paymentSchema = z.object({
  studentId: z.string().uuid(),
  amount: z.coerce.number().positive().max(1_000_000),
  mode: z.enum(["cash", "upi", "bank_transfer", "card"]),
  reference: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  chargeIds: z.array(z.string().uuid()).optional(),
  paidAt: z.string().optional(),
});

function chargeStatus(amountP: number, discountP: number, paidP: number) {
  const net = amountP - discountP;
  if (net <= 0) return "paid";
  if (paidP >= net) return "paid";
  if (paidP > 0) return "partial";
  return "unpaid";
}

export async function createCharge(db: DbOrTx, input: z.infer<typeof chargeSchema>, createdBy?: string) {
  const d = chargeSchema.parse(input);
  if (d.discount > d.amount) throw badRequest("Discount cannot exceed amount");
  const [ch] = await db.insert(t.charges).values({
    studentId: d.studentId, type: d.type, description: d.description, amount: fromPaise(toPaise(d.amount)),
    discount: fromPaise(toPaise(d.discount)), dueDate: d.dueDate ?? today(), membershipId: d.membershipId ?? null,
    status: chargeStatus(toPaise(d.amount), toPaise(d.discount), 0), createdBy,
  }).returning();
  return ch;
}

/**
 * Allocates `amountP` paise to unpaid charges of the student (explicit list first, then oldest due first).
 * Returns remaining unallocated paise.
 */
async function allocate(tx: Tx, paymentId: string, studentId: string, amountP: number, chargeIds?: string[]) {
  let remaining = amountP;
  const open = await tx.select().from(t.charges)
    .where(and(eq(t.charges.studentId, studentId), inArray(t.charges.status, ["unpaid", "partial"])))
    .orderBy(asc(t.charges.dueDate), asc(t.charges.createdAt))
    .for("update");
  const ordered = chargeIds?.length ? [...open.filter((c) => chargeIds.includes(c.id)), ...open.filter((c) => !chargeIds.includes(c.id))] : open;
  for (const ch of ordered) {
    if (remaining <= 0) break;
    const due = toPaise(ch.amount) - toPaise(ch.discount) - toPaise(ch.paidAmount);
    if (due <= 0) continue;
    const take = Math.min(due, remaining);
    remaining -= take;
    const newPaid = toPaise(ch.paidAmount) + take;
    await tx.update(t.charges).set({ paidAmount: fromPaise(newPaid), status: chargeStatus(toPaise(ch.amount), toPaise(ch.discount), newPaid) }).where(eq(t.charges.id, ch.id));
    await tx.insert(t.paymentAllocations).values({ paymentId, chargeId: ch.id, amount: fromPaise(take) });
  }
  return remaining;
}

/** Apply any advance credit (unallocated amounts of successful payments) to newly created charges. */
export async function applyCredit(tx: Tx, studentId: string) {
  const credits = await tx.select().from(t.payments)
    .where(and(eq(t.payments.studentId, studentId), inArray(t.payments.status, ["success", "partially_refunded"]), gt(t.payments.unallocated, "0")))
    .orderBy(asc(t.payments.paidAt)).for("update");
  for (const p of credits) {
    const left = await allocate(tx, p.id, studentId, toPaise(p.unallocated));
    await tx.update(t.payments).set({ unallocated: fromPaise(left) }).where(eq(t.payments.id, p.id));
  }
}

/** Offline payment (cash / UPI / bank / card) recorded by staff. Generates unique txn id & receipt no. */
export async function recordPayment(ctx: StaffContext, input: z.infer<typeof paymentSchema>) {
  const d = paymentSchema.parse(input);
  const [student] = await ctx.db.select().from(t.students).where(eq(t.students.id, d.studentId));
  if (!student) throw notFound("Student not found");
  const payment = await ctx.db.transaction(async (tx) => {
    const [{ n }] = (await tx.execute<{ n: string }>(sql`select nextval('receipt_no_seq')::text as n`)).rows;
    const [p] = await tx.insert(t.payments).values({
      txnId: newTxnId("TXN"), receiptNo: Number(n), studentId: d.studentId, amount: fromPaise(toPaise(d.amount)), mode: d.mode,
      reference: d.reference ?? null, notes: d.notes ?? null, status: "success", receivedBy: ctx.staff.id,
      paidAt: d.paidAt ? new Date(d.paidAt) : new Date(),
    }).returning();
    const left = await allocate(tx, p.id, d.studentId, toPaise(d.amount), d.chargeIds);
    const [updated] = await tx.update(t.payments).set({ unallocated: fromPaise(left) }).where(eq(t.payments.id, p.id)).returning();
    return updated;
  });
  await audit(ctx, "payment.recorded", "payment", payment.id, { txnId: payment.txnId, amount: payment.amount, mode: payment.mode, studentId: d.studentId });
  await notifyStudent(ctx, { event: "payment_received", studentId: d.studentId, vars: { amount: payment.amount, txn_id: payment.txnId, mode: payment.mode.toUpperCase() }, dedupeKey: `payment:${payment.id}` });
  return payment;
}

/**
 * Called ONLY after the payment gateway confirmed the payment via a signature-verified webhook
 * or verified checkout callback. Idempotent.
 */
export async function confirmOnlinePayment(ctx: Pick<TenantContext, "db" | "tenant" | "sub" | "settings">, gatewayOrderId: string, gatewayPaymentId: string, paidAmountP: number) {
  const result = await ctx.db.transaction(async (tx) => {
    const [p] = await tx.select().from(t.payments).where(eq(t.payments.gatewayOrderId, gatewayOrderId)).for("update");
    if (!p) throw notFound("Unknown order");
    if (p.status === "success") return { payment: p, fresh: false };
    if (toPaise(p.amount) !== paidAmountP) throw badRequest("Amount mismatch — refusing to confirm");
    const [{ n }] = (await tx.execute<{ n: string }>(sql`select nextval('receipt_no_seq')::text as n`)).rows;
    await tx.update(t.payments).set({ status: "success", gatewayPaymentId, paidAt: new Date(), receiptNo: Number(n) }).where(eq(t.payments.id, p.id));
    const left = await allocate(tx, p.id, p.studentId, toPaise(p.amount));
    const [u] = await tx.update(t.payments).set({ unallocated: fromPaise(left) }).where(eq(t.payments.id, p.id)).returning();
    return { payment: u, fresh: true };
  });
  if (result.fresh) {
    await audit({ db: ctx.db }, "payment.online_confirmed", "payment", result.payment.id, { gatewayOrderId, gatewayPaymentId });
    await notifyStudent(ctx, { event: "payment_received", studentId: result.payment.studentId, vars: { amount: result.payment.amount, txn_id: result.payment.txnId, mode: "ONLINE" }, dedupeKey: `payment:${result.payment.id}` });
  }
  return result.payment;
}

export const refundSchema = z.object({
  paymentId: z.string().uuid(),
  amount: z.coerce.number().positive(),
  mode: z.enum(["cash", "upi", "bank_transfer", "card", "online"]),
  reason: z.string().trim().min(3).max(300),
});

/** Refund: consumes unallocated credit first, then reverses allocations newest-first. */
export async function refundPayment(ctx: StaffContext, input: z.infer<typeof refundSchema>) {
  const d = refundSchema.parse(input);
  const refund = await ctx.db.transaction(async (tx) => {
    const [p] = await tx.select().from(t.payments).where(eq(t.payments.id, d.paymentId)).for("update");
    if (!p) throw notFound("Payment not found");
    if (p.status !== "success" && p.status !== "partially_refunded") throw badRequest("Only successful payments can be refunded");
    const refundable = toPaise(p.amount) - toPaise(p.refundedAmount);
    const amt = toPaise(d.amount);
    if (amt > refundable) throw badRequest(`Maximum refundable is ₹${fromPaise(refundable)}`);
    let toReverse = amt;
    const fromCredit = Math.min(toPaise(p.unallocated), toReverse);
    toReverse -= fromCredit;
    if (toReverse > 0) {
      const allocs = await tx.select().from(t.paymentAllocations).where(eq(t.paymentAllocations.paymentId, p.id)).orderBy(desc(t.paymentAllocations.createdAt));
      for (const a of allocs) {
        if (toReverse <= 0) break;
        const take = Math.min(toPaise(a.amount), toReverse);
        toReverse -= take;
        const [ch] = await tx.select().from(t.charges).where(eq(t.charges.id, a.chargeId)).for("update");
        const newPaid = toPaise(ch.paidAmount) - take;
        await tx.update(t.charges).set({ paidAmount: fromPaise(newPaid), status: chargeStatus(toPaise(ch.amount), toPaise(ch.discount), newPaid) }).where(eq(t.charges.id, ch.id));
        const remain = toPaise(a.amount) - take;
        if (remain === 0) await tx.delete(t.paymentAllocations).where(eq(t.paymentAllocations.id, a.id));
        else await tx.update(t.paymentAllocations).set({ amount: fromPaise(remain) }).where(eq(t.paymentAllocations.id, a.id));
      }
    }
    const refunded = toPaise(p.refundedAmount) + amt;
    await tx.update(t.payments).set({
      refundedAmount: fromPaise(refunded), unallocated: fromPaise(toPaise(p.unallocated) - fromCredit),
      status: refunded >= toPaise(p.amount) ? "refunded" : "partially_refunded",
    }).where(eq(t.payments.id, p.id));
    const [r] = await tx.insert(t.refunds).values({ paymentId: p.id, amount: fromPaise(amt), mode: d.mode, reason: d.reason, refundedBy: ctx.staff.id }).returning();
    return r;
  });
  await audit(ctx, "payment.refunded", "payment", d.paymentId, { amount: d.amount, reason: d.reason });
  return refund;
}

const chargeUpdateSchema = z.object({ discount: z.coerce.number().min(0).optional(), status: z.enum(["waived", "cancelled"]).optional(), dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
export async function updateCharge(ctx: StaffContext, id: string, raw: unknown) {
  const input = chargeUpdateSchema.parse(raw);
  const [ch] = await ctx.db.select().from(t.charges).where(eq(t.charges.id, id));
  if (!ch) throw notFound("Charge not found");
  const set: Partial<typeof t.charges.$inferInsert> = {};
  if (input.dueDate) set.dueDate = input.dueDate;
  if (input.discount != null) {
    if (toPaise(input.discount) > toPaise(ch.amount) - toPaise(ch.paidAmount)) throw badRequest("Discount exceeds outstanding amount");
    set.discount = fromPaise(toPaise(input.discount));
    set.status = chargeStatus(toPaise(ch.amount), toPaise(input.discount), toPaise(ch.paidAmount));
  }
  if (input.status) {
    if (toPaise(ch.paidAmount) > 0 && input.status === "cancelled") throw badRequest("Charge has payments; refund first or waive the remainder");
    set.status = input.status;
  }
  await ctx.db.update(t.charges).set(set).where(eq(t.charges.id, id));
  await audit(ctx, "charge.updated", "charge", id, { before: { discount: ch.discount, status: ch.status, dueDate: ch.dueDate }, after: input });
}

export async function studentBalance(db: DbOrTx, studentId: string) {
  const [r] = await db.select({
    due: sql<string>`coalesce(sum(amount - discount - paid_amount) filter (where status in ('unpaid','partial')),0)::text`,
    overdue: sql<string>`coalesce(sum(amount - discount - paid_amount) filter (where status in ('unpaid','partial') and due_date < ${today()}),0)::text`,
    nextDue: sql<string | null>`min(due_date) filter (where status in ('unpaid','partial'))`,
  }).from(t.charges).where(eq(t.charges.studentId, studentId));
  const [c] = await db.select({ credit: sql<string>`coalesce(sum(unallocated),0)::text` }).from(t.payments)
    .where(and(eq(t.payments.studentId, studentId), inArray(t.payments.status, ["success", "partially_refunded"])));
  return { due: Number(r.due), overdue: Number(r.overdue), nextDue: r.nextDue, credit: Number(c.credit) };
}

export async function feeSummary(db: TenantDb) {
  const d = today();
  const [col] = await db.select({
    today: sql<string>`coalesce(sum(amount - refunded_amount) filter (where (paid_at at time zone 'Asia/Kolkata')::date = ${d}::date),0)::text`,
    month: sql<string>`coalesce(sum(amount - refunded_amount) filter (where date_trunc('month', paid_at at time zone 'Asia/Kolkata') = date_trunc('month', ${d}::date)),0)::text`,
  }).from(t.payments).where(inArray(t.payments.status, ["success", "partially_refunded"]));
  const [dues] = await db.select({
    pending: sql<string>`coalesce(sum(amount - discount - paid_amount),0)::text`,
    overdue: sql<string>`coalesce(sum(amount - discount - paid_amount) filter (where due_date < ${d}),0)::text`,
    overdueCount: sql<number>`count(distinct student_id) filter (where due_date < ${d})::int`,
  }).from(t.charges).where(inArray(t.charges.status, ["unpaid", "partial"]));
  const byMode = await db.select({ mode: t.payments.mode, total: sql<string>`sum(amount - refunded_amount)::text`, count: sql<number>`count(*)::int` })
    .from(t.payments)
    .where(and(inArray(t.payments.status, ["success", "partially_refunded"]), sql`date_trunc('month', paid_at at time zone 'Asia/Kolkata') = date_trunc('month', ${d}::date)`))
    .groupBy(t.payments.mode);
  const upcoming = await db.select({ charge: t.charges, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode, mobile: t.students.mobile } })
    .from(t.charges).innerJoin(t.students, eq(t.students.id, t.charges.studentId))
    .where(and(inArray(t.charges.status, ["unpaid", "partial"]), sql`${t.charges.dueDate} >= ${d}`, sql`${t.charges.dueDate} <= (${d}::date + 7)`))
    .orderBy(asc(t.charges.dueDate)).limit(20);
  return { collectionToday: Number(col.today), collectionMonth: Number(col.month), pending: Number(dues.pending), overdue: Number(dues.overdue), overdueStudents: dues.overdueCount, byMode, upcoming };
}

export async function overdueCharges(db: TenantDb) {
  return db.select({ charge: t.charges, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode, mobile: t.students.mobile } })
    .from(t.charges).innerJoin(t.students, eq(t.students.id, t.charges.studentId))
    .where(and(inArray(t.charges.status, ["unpaid", "partial"]), lt(t.charges.dueDate, today())))
    .orderBy(asc(t.charges.dueDate)).limit(500);
}

export async function getReceipt(db: TenantDb, paymentId: string) {
  const [row] = await db.select({ payment: t.payments, student: t.students }).from(t.payments)
    .innerJoin(t.students, eq(t.students.id, t.payments.studentId)).where(eq(t.payments.id, paymentId));
  if (!row) return null;
  const items = await db.select({ amount: t.paymentAllocations.amount, description: t.charges.description, type: t.charges.type })
    .from(t.paymentAllocations).innerJoin(t.charges, eq(t.charges.id, t.paymentAllocations.chargeId))
    .where(eq(t.paymentAllocations.paymentId, paymentId));
  const [staff] = row.payment.receivedBy ? await db.select({ name: t.staff.name }).from(t.staff).where(eq(t.staff.id, row.payment.receivedBy)) : [];
  return { ...row, items, receivedByName: staff?.name ?? null, balance: await studentBalance(db, row.student.id) };
}
