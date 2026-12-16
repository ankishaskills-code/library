/**
 * End-to-end business workflows against the running server (demo library "saraswati"):
 * enrolment → QR attendance entry/exit → fee payment (partial, advance, refund) → renewal,
 * plus seat double-allocation and online-payment safety.
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { Client, staffLogin, studentLogin, uniqMobile, qrTokenOf, tenantQuery } from "./helpers";

const S = "/api/t/saraswati";
let A: Client;
let hoursBefore: { opening: string; closing: string } | null = null;
let planId: string, planFee: number, studentId: string, mobile: string;

before(async () => {
  A = await staffLogin("saraswati", "9876500001", "Owner@12345");
  // make the test independent of the wall clock: open 00:00–23:59 for the duration of the run
  const prof = await A.get(`${S}/plans`);
  const monthly = prof.data.find((p: any) => p.isActive && p.durationDays === 30 && p.shift === "full" && !p.dailyHours) ?? prof.data.find((p: any) => p.isActive);
  planId = monthly.id; planFee = Number(monthly.fee);
  hoursBefore = (await A.patch(`${S}/settings/hours`, { opening: "00:00", closing: "23:59" })).data;
  await A.patch(`${S}/settings/attendance`, { duplicateScanSeconds: 10 });
});
after(async () => {
  await A.patch(`${S}/settings/attendance`, { duplicateScanSeconds: 120 });
  if (hoursBefore) await A.patch(`${S}/settings/hours`, { opening: "06:00", closing: "22:00" });
});

test("enrolment creates student, membership, charges and a free seat", async () => {
  mobile = uniqMobile();
  const seats = await A.get(`${S}/seats/free?shift=full`);
  const r = await A.post(`${S}/students`, { fullName: "Test Student", mobile, membership: { planId, seatId: seats.data[0]?.id ?? null, discount: 0, chargeAdmission: false, chargeDeposit: false } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.match(r.data.studentCode, /^STU\d+$/);
  studentId = r.data.id;
  const p = await A.get(`${S}/students/${studentId}`);
  assert.equal(p.data.memberships.length, 1);
  assert.equal(p.data.memberships[0].status, "active");
  assert.equal(p.data.balance.due, planFee);
  if (seats.data[0]) assert.equal(p.data.seat.seat.id, seats.data[0].id);
  // duplicate enrolment is refused
  assert.equal((await A.post(`${S}/students`, { fullName: "Test Student", mobile })).status, 409);
});

test("staff can set a student's portal password; student logs in; other library cannot", async () => {
  assert.equal((await A.post(`${S}/students/${studentId}/portal-password`, { newPassword: "short" })).status, 422);
  assert.equal((await A.post(`${S}/students/${studentId}/portal-password`, { newPassword: "Portal@2026x" })).status, 200);
  const stu = await studentLogin("saraswati", mobile, "Portal@2026x");
  assert.equal((await stu.post(`${S}/student/notifications/read`, {})).status, 200);
  const B = await staffLogin("gyandeep", "9876500002", "Owner@12345");
  assert.equal((await B.post(`/api/t/gyandeep/students/${studentId}/portal-password`, { newPassword: "Hijack@2026x" })).status, 404);
  const log = await tenantQuery("saraswati", "select 1 from audit_logs where action = 'student.portal_password_set' and entity_id = $1", [studentId]);
  assert.equal(log.length, 1);
});

test("QR attendance: entry, duplicate protection, exit", async () => {
  const code = `GRANTH:S:saraswati:${await qrTokenOf("saraswati", mobile)}`;
  const e = await A.post(`${S}/attendance/scan`, { code, device: "Front Desk" });
  assert.equal(e.data.result, "entry", JSON.stringify(e.data));
  assert.equal(e.data.student.fullName, "Test Student");
  const dup = await A.post(`${S}/attendance/scan`, { code });
  assert.equal(dup.data.result, "duplicate");
  await new Promise((r) => setTimeout(r, 10_500));
  const x = await A.post(`${S}/attendance/scan`, { code });
  assert.equal(x.data.result, "exit", JSON.stringify(x.data));
  assert.equal(typeof x.data.session.durationMinutes, "number");
  // forged/garbage codes are rejected and logged
  assert.equal((await A.post(`${S}/attendance/scan`, { code: "GRANTH:S:saraswati:not-a-real-token" })).data.result, "rejected");
});

test("attendance correction is audited", async () => {
  const p = await A.get(`${S}/students/${studentId}`);
  const sess = p.data.attendance[0];
  const entry = new Date(Date.now() - 3 * 3600e3).toISOString();
  const r = await A.patch(`${S}/attendance/${sess.id}`, { entryAt: entry, exitAt: new Date().toISOString(), note: "Forgot to scan at entry" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const after = await A.get(`${S}/students/${studentId}`);
  assert.equal(after.data.attendance[0].status, "corrected");
  assert.ok(after.data.attendance[0].durationMinutes >= 179);
  assert.equal((await A.patch(`${S}/attendance/${sess.id}`, { note: "" })).status, 422, "reason is mandatory");
});

test("fees: partial payment, advance credit, receipt, refund", async () => {
  const half = Math.round(planFee / 2);
  const p1 = await A.post(`${S}/payments`, { studentId, amount: half, mode: "cash" });
  assert.equal(p1.status, 200, JSON.stringify(p1.data));
  assert.ok(p1.data.txnId && p1.data.receiptNo);
  let prof = (await A.get(`${S}/students/${studentId}`)).data;
  assert.equal(prof.balance.due, planFee - half);
  assert.equal(prof.charges.find((c: any) => c.type === "membership").status, "partial");
  // overpay by 500 → dues cleared, 500 advance credit
  const p2 = await A.post(`${S}/payments`, { studentId, amount: planFee - half + 500, mode: "upi", reference: "UTR123" });
  assert.equal(p2.status, 200);
  prof = (await A.get(`${S}/students/${studentId}`)).data;
  assert.equal(prof.balance.due, 0);
  assert.equal(prof.balance.credit, 500);
  // receipt PDF
  const rec = await A.req("GET", `${S}/payments/${p1.data.id}/receipt`, undefined, { raw: true });
  assert.equal(rec.status, 200);
  assert.equal(rec.res.headers.get("content-type"), "application/pdf");
  // refund 300 → consumes advance credit first
  const rf = await A.post(`${S}/payments/${p2.data.id}/refund`, { amount: 300, mode: "upi", reason: "Overpaid" });
  assert.equal(rf.status, 200, JSON.stringify(rf.data));
  prof = (await A.get(`${S}/students/${studentId}`)).data;
  assert.equal(prof.balance.credit, 200);
  assert.equal(prof.balance.due, 0);
  // cannot refund more than remains
  assert.equal((await A.post(`${S}/payments/${p2.data.id}/refund`, { amount: 1e6, mode: "upi", reason: "too much" })).status, 400);
});

test("renewal starts after the current membership and uses advance credit", async () => {
  const before = (await A.get(`${S}/students/${studentId}`)).data;
  const cur = before.memberships[0];
  const r = await A.post(`${S}/students/${studentId}/renew`, { planId });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  const after = (await A.get(`${S}/students/${studentId}`)).data;
  const next = after.memberships.find((m: any) => m.id === r.data.membershipId);
  const day = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
  assert.equal(next.startDate, day(cur.endDate, 1));
  assert.equal(next.status, "upcoming");
  assert.equal(after.balance.due, planFee - 200, "200 advance credit applied to the renewal charge");
});

test("a seat can never be double-allocated", async () => {
  const free = (await A.get(`${S}/seats/free?shift=full`)).data;
  assert.ok(free.length >= 1);
  const seatId = free[0].id;
  const today = new Date(Date.now() + 330 * 60e3).toISOString().slice(0, 10);
  const end = new Date(Date.now() + 330 * 60e3 + 10 * 864e5).toISOString().slice(0, 10);
  const first = await A.post(`${S}/seats/allocate`, { seatId, studentId: null, shift: "full", startDate: today, endDate: end, kind: "reserved" });
  assert.equal(first.status, 200, JSON.stringify(first.data));
  // concurrent attempts for overlapping dates: all must fail
  const tries = await Promise.all([1, 2, 3].map(() => A.post(`${S}/seats/allocate`, { seatId, studentId: null, shift: "morning", startDate: today, endDate: today, kind: "reserved" })));
  for (const t of tries) assert.equal(t.status, 409, JSON.stringify(t.data));
  await A.post(`/api/t/saraswati/allocations/${first.data.id ?? first.data.allocation?.id}/release`);
});

test("online payments are never marked paid without gateway verification", async () => {
  const s = new Client();
  // student logs in (demo student) and tries to verify a fabricated payment
  const login = await s.post(`${S}/student/auth/login`, { identifier: "9811110000", password: "Student@12345" });
  assert.equal(login.status, 200);
  const order = await s.post(`${S}/student/pay/order`, { amount: 100 });
  assert.equal(order.status, 400, "no gateway configured → refuses instead of pretending");
  const v = await s.post(`${S}/student/pay/verify`, { razorpay_order_id: "order_fake", razorpay_payment_id: "pay_fake", razorpay_signature: "deadbeef" });
  assert.equal(v.status, 400);
  const wh = await new Client().req("POST", "/api/webhooks/razorpay/saraswati", { event: "payment.captured" }, { origin: null });
  assert.ok([400, 401].includes(wh.status));
});
