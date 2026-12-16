import "server-only";
import { and, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { Router, RouteCtx, UUID } from "./router";
import { t } from "../db/tenant";
import { controlDb, c as cs } from "../db/control";
import { pickProvided, badRequest, clientIp, forbidden, notFound, parseBody } from "../http";
import { requireFeature, requireStaff, requireStudent, requireWritable, resolveTenant, invalidateTenantCache, hasFeature, type StaffContext } from "../auth/context";
import { destroyTenantSession } from "../auth/session";
import type { Permission } from "@/lib/permissions";
import * as auth from "../services/auth";
import * as students from "../services/students";
import * as fees from "../services/fees";
import * as att from "../services/attendance";
import * as seats from "../services/seats";
import * as books from "../services/books";
import * as staffSvc from "../services/staff";
import * as plans from "../services/plans";
import * as res from "../services/resources";
import * as gateway from "../services/gateway";
import { saveUpload, readStored, privUrl } from "../storage";
import { updateSettingsSection } from "../services/settings";
import { audit, studentAudit } from "../services/audit";
import { notifyStudent } from "../services/notify";
import { getReport } from "../services/reports";
import { exportAs } from "../exports";
import { receiptPdf, currentAffairsPdf } from "../services/documents";
import { publishedNews, quizWithQuestions } from "../services/news";
import { addDays, monthEnd, monthStart, today } from "@/lib/time";
import { fileResponse } from "../exports";
import { rateLimit } from "../rate-limit";

const r = new Router();
const ua = (c: RouteCtx) => c.req.headers.get("user-agent");

/** Staff endpoint helper: authenticates, authorises, and blocks writes on lapsed subscriptions. */
const staff = (perm: Permission | Permission[] | null, fn: (s: StaffContext, c: RouteCtx) => Promise<unknown>, opts: { write?: boolean } = {}) =>
  async (c: RouteCtx) => {
    const s = await requireStaff(c.slug, perm ?? undefined);
    if (opts.write ?? c.req.method !== "GET") requireWritable(s);
    return fn(s, c);
  };
const id = (c: RouteCtx, k = "id") => { const v = c.params[k]; if (!UUID.test(v)) throw notFound(); return v; };

// ======================================================================= AUTH
r.post("auth/login", async (c) => auth.staffLogin(c.slug, await c.req.json(), clientIp(c.req), ua(c)));
r.post("auth/logout", async (c) => { const ctx = await resolveTenant(c.slug); await destroyTenantSession(ctx.db, ctx.tenant.slug, "staff"); return { ok: true }; });
r.post("me/password", staff(null, async (s, c) => { await auth.changeStaffPassword(s, await c.req.json()); await audit(s, "staff.password_changed", "staff", s.staff.id); return { ok: true }; }, { write: false }));

r.post("student/auth/login", async (c) => auth.studentPasswordLogin(c.slug, await c.req.json(), clientIp(c.req), ua(c)));
r.post("student/auth/otp", async (c) => auth.requestStudentOtp(c.slug, await c.req.json(), clientIp(c.req)));
r.post("student/auth/verify", async (c) => auth.verifyStudentOtp(c.slug, await c.req.json(), clientIp(c.req), ua(c)));
r.post("student/auth/logout", async (c) => { const ctx = await resolveTenant(c.slug); await destroyTenantSession(ctx.db, ctx.tenant.slug, "student"); return { ok: true }; });
r.post("student/register", async (c) => {
  rateLimit(`register:${clientIp(c.req)}`, 5, 60 * 60e3);
  const ctx = await resolveTenant(c.slug);
  if (!ctx.settings.studentPortal.allowOnlineRegistration) throw forbidden("Online registration is closed. Please visit the library.");
  requireWritable(ctx);
  const body = await c.req.json();
  const s = await students.selfRegister(ctx, body);
  return { ok: true, studentCode: s.studentCode };
});

// ======================================================================= SEARCH / NOTIFICATIONS
r.get("search", staff(["students.basic", "students.view"], async (s, c) => {
  const q = (c.query.get("q") ?? "").trim();
  if (q.length < 2) return { students: [] };
  const rows = await s.db.select({ id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode, mobile: t.students.mobile, status: t.students.status, photoUrl: t.students.photoUrl })
    .from(t.students).where(or(ilike(t.students.fullName, `%${q}%`), ilike(t.students.mobile, `%${q}%`), ilike(t.students.studentCode, `%${q}%`))).limit(10);
  return { students: rows.map((x) => ({ ...x, photoUrl: privUrl(s.tenant.slug, x.photoUrl) })) };
}));
r.get("notifications", staff(null, async (s) => s.db.select().from(t.notifications).where(and(eq(t.notifications.recipientType, "staff"), eq(t.notifications.recipientId, s.staff.id))).orderBy(desc(t.notifications.createdAt)).limit(30)));
r.post("notifications/read", staff(null, async (s) => { await s.db.update(t.notifications).set({ readAt: new Date() }).where(and(eq(t.notifications.recipientType, "staff"), eq(t.notifications.recipientId, s.staff.id), isNull(t.notifications.readAt))); return { ok: true }; }, { write: false }));
r.post("notifications/send", staff("notifications.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ studentIds: z.array(z.string().uuid()).optional(), audience: z.enum(["selected", "active", "expiring", "dues"]).default("selected"), title: z.string().trim().min(2).max(150), body: z.string().trim().min(2).max(1000), channels: z.array(z.enum(["in_app", "email", "sms", "whatsapp"])).min(1) }));
  let ids = d.studentIds ?? [];
  if (d.audience === "active") ids = (await s.db.select({ id: t.students.id }).from(t.students).where(eq(t.students.status, "active"))).map((x) => x.id);
  if (d.audience === "expiring") ids = (await students.listStudents(s.db, { expiring: true, limit: 1000 })).rows.map((x) => x.student.id);
  if (d.audience === "dues") ids = [...new Set((await s.db.select({ id: t.charges.studentId }).from(t.charges).where(inArray(t.charges.status, ["unpaid", "partial"]))).map((x) => x.id))];
  if (!ids.length) throw badRequest("No recipients");
  let sent = 0;
  for (const sid of ids) { const out = await notifyStudent(s, { event: "announcement", studentId: sid, vars: { title: d.title, body: d.body }, channels: d.channels }); sent += out.filter((o) => o.status === "sent").length; }
  await audit(s, "notifications.broadcast", "notification", null, { recipients: ids.length, channels: d.channels, title: d.title });
  return { recipients: ids.length, delivered: sent };
}));
r.patch("templates/:id", staff("notifications.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ subject: z.string().max(200).nullable().optional(), body: z.string().min(2).max(1000), isEnabled: z.boolean(), providerTemplateId: z.string().max(120).nullable().optional() }));
  await s.db.update(t.notificationTemplates).set({ ...d, updatedAt: new Date() }).where(eq(t.notificationTemplates.id, id(c)));
  await audit(s, "template.updated", "notification_template", id(c));
  return { ok: true };
}));

// ======================================================================= UPLOADS & FILES
const UPLOADS: Record<string, { area: "pub" | "priv"; kind: "image" | "document" | "pdf"; perm: Permission[] }> = {
  logo: { area: "pub", kind: "image", perm: ["settings.manage"] }, cover: { area: "pub", kind: "image", perm: ["settings.manage"] },
  student_photo: { area: "priv", kind: "image", perm: ["students.manage"] }, student_doc: { area: "priv", kind: "document", perm: ["students.manage"] },
  book_image: { area: "pub", kind: "image", perm: ["books.manage"] }, material: { area: "priv", kind: "pdf", perm: ["engagement.manage"] },
  floor_layout: { area: "pub", kind: "image", perm: ["seats.manage"] }, payment_qr: { area: "pub", kind: "image", perm: ["settings.manage"] },
};
r.post("upload/:purpose", async (c) => {
  const u = UPLOADS[c.params.purpose];
  if (!u) throw notFound();
  const s = await requireStaff(c.slug, u.perm);
  requireWritable(s);
  rateLimit(`upload:${s.staff.id}`, 60, 10 * 60e3);
  const file = (await c.req.formData()).get("file");
  if (!(file instanceof File)) throw badRequest("No file");
  const saved = await saveUpload(file, { area: u.area, tenantId: s.tenant.id, folder: c.params.purpose, kind: u.kind });
  return { url: saved.url, displayUrl: privUrl(s.tenant.slug, saved.url), fileName: saved.fileName };
});
/** Private files: only staff of THIS tenant, or the student who owns the photo/doc, or students for study material. */
r.get("files/:folder/:file", async (c) => {
  const ctx = await resolveTenant(c.slug);
  const ref = `priv:${ctx.tenant.id}/${c.params.folder}/${c.params.file}`;
  const s = await requireStaff(c.slug).catch(() => null);
  if (!s) {
    const st = await requireStudent(c.slug);
    const own = st.student.photoUrl === ref || (await st.db.select({ id: t.studentDocuments.id }).from(t.studentDocuments).where(and(eq(t.studentDocuments.studentId, st.student.id), eq(t.studentDocuments.fileUrl, ref)))).length > 0;
    if (!own && c.params.folder !== "material") throw forbidden();
  }
  const f = await readStored("priv", [ctx.tenant.id, c.params.folder, c.params.file]);
  if (!f) throw notFound();
  return new Response(new Uint8Array(f.data), { headers: { "content-type": f.mime, "cache-control": "private, max-age=300", "x-content-type-options": "nosniff" } });
});

// ======================================================================= STUDENTS
/** Never return credential material; staff with only `students.basic` get name/code/status/photo. */
function safeStudent(st: typeof t.students.$inferSelect, full: boolean) {
  const { passwordHash: _ph, ...rest } = st;
  if (full) return rest;
  return { id: st.id, fullName: st.fullName, studentCode: st.studentCode, photoUrl: st.photoUrl, status: st.status };
}
r.get("students", staff(["students.view", "students.basic"], async (s, c) => {
  const out = await students.listStudents(s.db, { q: c.query.get("q") ?? undefined, status: c.query.get("status") ?? undefined, limit: Math.min(Number(c.query.get("limit") ?? 50) || 50, 200), offset: Number(c.query.get("offset") ?? 0) || 0 });
  const full = s.permissions.has("students.view");
  return { total: out.total, rows: out.rows.map((r) => full ? { ...r, student: safeStudent(r.student, true) } : { student: safeStudent(r.student, false) }) };
}));
r.post("students", staff("students.manage", async (s, c) => {
  const out = await students.enrollStudent(s, await c.req.json());
  return { id: out.student.id, studentCode: out.student.studentCode };
}));
r.get("students/:id", staff(["students.view", "students.basic"], async (s, c) => {
  const p = await students.studentProfile(s.db, id(c));
  if (!p) throw notFound();
  if (!s.permissions.has("students.view")) return { student: { id: p.student.id, fullName: p.student.fullName, studentCode: p.student.studentCode, photoUrl: privUrl(s.tenant.slug, p.student.photoUrl), status: p.student.status } };
  return { ...p, student: safeStudent(p.student, true) };
}));
r.get("students/:id/dues", staff(["fees.collect", "fees.view"], async (s, c) => {
  const [student] = await s.db.select({ id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode }).from(t.students).where(eq(t.students.id, id(c)));
  if (!student) throw notFound();
  const charges = await s.db.select().from(t.charges).where(and(eq(t.charges.studentId, student.id), inArray(t.charges.status, ["unpaid", "partial"]))).orderBy(t.charges.dueDate);
  return { student, charges, balance: await fees.studentBalance(s.db, student.id) };
}));
r.patch("students/:id", staff("students.manage", async (s, c) => students.updateStudent(s, id(c), await c.req.json())));
r.post("students/:id/renew", staff("memberships.manage", async (s, c) => {
  const out = await students.renewMembership(s, id(c), await c.req.json());
  return { membershipId: out.membership.id, endDate: out.membership.endDate };
}));
r.post("students/:id/portal-password", staff("students.manage", async (s, c) => { await auth.staffSetStudentPassword(s, id(c), await c.req.json()); return { ok: true }; }));
r.post("students/:id/rotate-qr", staff("students.manage", async (s, c) => { await students.rotateQr(s, id(c)); return { ok: true }; }));
r.post("students/:id/documents", staff("students.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ kind: z.enum(["aadhaar", "photo_id", "admission_form", "other"]), fileUrl: z.string().startsWith(`priv:${s.tenant.id}/`), fileName: z.string().max(200) }));
  const [doc] = await s.db.insert(t.studentDocuments).values({ studentId: id(c), ...d, uploadedBy: s.staff.id }).returning();
  await audit(s, "student.document_added", "student", id(c), { kind: d.kind });
  return doc;
}));
r.delete("students/:id/documents/:docId", staff("students.manage", async (s, c) => {
  await s.db.delete(t.studentDocuments).where(and(eq(t.studentDocuments.id, id(c, "docId")), eq(t.studentDocuments.studentId, id(c))));
  await audit(s, "student.document_deleted", "student", id(c));
  return { ok: true };
}));
r.post("memberships/:id/cancel", staff("memberships.manage", async (s, c) => { const { reason } = await parseBody(c.req, z.object({ reason: z.string().min(3) })); await students.cancelMembership(s, id(c), reason); return { ok: true }; }));
r.patch("memberships/:id", staff("memberships.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ autoRenew: z.boolean() }));
  await s.db.update(t.memberships).set(d).where(eq(t.memberships.id, id(c)));
  await audit(s, "membership.updated", "membership", id(c), d);
  return { ok: true };
}));

// ======================================================================= ATTENDANCE
r.post("attendance/scan", staff("attendance.scan", async (s, c) => {
  const d = await parseBody(c.req, z.object({ code: z.string().min(5).max(300), device: z.string().max(60).optional().nullable() }));
  rateLimit(`scan:${s.staff.id}`, 120, 60e3);
  return att.scanStudentQr(s, d.code, d.device);
}));
r.post("attendance/manual", staff("attendance.scan", async (s, c) => {
  const d = await parseBody(c.req, z.object({ studentId: z.string().uuid(), override: z.boolean().default(false), reason: z.string().max(200).optional() }));
  if (d.override && !s.permissions.has("attendance.correct")) throw forbidden("Override requires attendance correction permission");
  return att.manualToggle(s, d.studentId, d.override, d.reason);
}));
r.patch("attendance/:id", staff("attendance.correct", async (s, c) => att.correctSession(s, id(c), await c.req.json())));
r.get("attendance/live", staff(["attendance.scan", "attendance.view"], async (s) => {
  const rows = await s.db.select({ session: t.attendanceSessions, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode, photoUrl: t.students.photoUrl } })
    .from(t.attendanceSessions).innerJoin(t.students, eq(t.students.id, t.attendanceSessions.studentId))
    .where(eq(t.attendanceSessions.sessionDate, today())).orderBy(desc(t.attendanceSessions.entryAt)).limit(200);
  return { rows: rows.map((x) => ({ ...x, student: { ...x.student, photoUrl: privUrl(s.tenant.slug, x.student.photoUrl) } })), stats: await att.attendanceToday(s.db) };
}));
r.get("gate/code", staff("attendance.scan", async (s) => {
  requireFeature(s, "gate_qr");
  if (!s.settings.attendance.gateQrEnabled) throw badRequest("Enable entrance QR in Settings → Attendance first");
  return att.gateQrPayload(s.tenant.id, s.tenant.slug, s.settings.attendance.gateQrRotateSeconds);
}, { write: false }));

// ======================================================================= PLANS
r.get("plans", staff(null, async (s) => plans.listPlans(s)));
r.post("plans", staff("plans.manage", async (s, c) => plans.savePlan(s, null, await c.req.json())));
r.patch("plans/:id", staff("plans.manage", async (s, c) => plans.savePlan(s, id(c), await c.req.json())));

// ======================================================================= FEES
r.post("payments", staff("fees.collect", async (s, c) => fees.recordPayment(s, await c.req.json())));
r.post("payments/:id/refund", staff("fees.refund", async (s, c) => fees.refundPayment(s, { ...(await c.req.json()), paymentId: id(c) })));
r.get("payments/:id/receipt", staff(["fees.view", "fees.collect"], async (s, c) => {
  const rec = await fees.getReceipt(s.db, id(c));
  if (!rec || !rec.payment.receiptNo) throw notFound("Receipt not available");
  return fileResponse(await receiptPdf(s.tenant, s.settings, rec), `receipt-${rec.payment.receiptNo}.pdf`, "application/pdf", true);
}));
r.post("charges", staff("fees.manage", async (s, c) => {
  const ch = await s.db.transaction(async (tx) => { const x = await fees.createCharge(tx, await c.req.json(), s.staff.id); await fees.applyCredit(tx, x.studentId); return x; });
  await audit(s, "charge.created", "charge", ch.id, { amount: ch.amount, type: ch.type });
  return ch;
}));
r.patch("charges/:id", staff("fees.manage", async (s, c) => { await fees.updateCharge(s, id(c), await c.req.json()); return { ok: true }; }));

// ======================================================================= SEATS
r.get("seats", staff(["seats.view", "seats.manage"], async (s, c) => { requireFeature(s, "seats"); return seats.seatMap(s.db, c.query.get("date") ?? today()); }));
r.get("seats/free", staff(["seats.view", "seats.manage", "students.manage"], async (s, c) => {
  if (!hasFeature(s, "seats")) return [];
  const start = c.query.get("start") ?? today();
  return seats.freeSeats(s.db, { category: c.query.get("category") ?? undefined, shift: c.query.get("shift") ?? "full", startDate: start, endDate: c.query.get("end") ?? addDays(start, 29) });
}));
r.get("seats/calendar", staff(["seats.view"], async (s, c) => seats.availabilityCalendar(s.db, c.query.get("from") ?? today(), 30)));
r.post("floors", staff("seats.manage", async (s, c) => { requireFeature(s, "seats"); const d = seats.floorSchema.parse(await c.req.json()); const [f] = await s.db.insert(t.floors).values(d).returning(); await audit(s, "floor.created", "floor", f.id); return f; }));
r.patch("floors/:id", staff("seats.manage", async (s, c) => { const raw = await c.req.json(); const d = pickProvided(seats.floorSchema.partial().parse(raw), raw); await s.db.update(t.floors).set(d).where(eq(t.floors.id, id(c))); return { ok: true }; }));
r.delete("floors/:id", staff("seats.manage", async (s, c) => {
  const [busy] = await s.db.select({ id: t.seatAllocations.id }).from(t.seatAllocations).innerJoin(t.seats, eq(t.seats.id, t.seatAllocations.seatId)).where(and(eq(t.seats.floorId, id(c)), eq(t.seatAllocations.status, "active"))).limit(1);
  if (busy) throw badRequest("Floor has active seat allocations");
  await s.db.delete(t.floors).where(eq(t.floors.id, id(c))); await audit(s, "floor.deleted", "floor", id(c)); return { ok: true };
}));
r.post("seats/bulk", staff("seats.manage", async (s, c) => { requireFeature(s, "seats"); return { added: (await seats.addSeats(s, await c.req.json())).length }; }));
r.patch("seats/:id", staff("seats.manage", async (s, c) => { const d = seats.seatUpdateSchema.parse(await c.req.json()); await s.db.update(t.seats).set(d).where(eq(t.seats.id, id(c))); await audit(s, "seat.updated", "seat", id(c), d); return { ok: true }; }));
r.delete("seats/:id", staff("seats.manage", async (s, c) => {
  const [busy] = await s.db.select({ id: t.seatAllocations.id }).from(t.seatAllocations).where(and(eq(t.seatAllocations.seatId, id(c)), eq(t.seatAllocations.status, "active"))).limit(1);
  if (busy) throw badRequest("Seat has an active allocation"); await s.db.delete(t.seats).where(eq(t.seats.id, id(c))); return { ok: true };
}));
r.post("seats/allocate", staff("seats.manage", async (s, c) => { requireFeature(s, "seats"); return seats.allocateSeat(s, await c.req.json()); }));
r.post("seats/transfer", staff("seats.manage", async (s, c) => { const d = await parseBody(c.req, z.object({ studentId: z.string().uuid(), seatId: z.string().uuid() })); return seats.transferSeat(s, d.studentId, d.seatId); }));
r.post("allocations/:id/release", staff("seats.manage", async (s, c) => { await seats.releaseAllocation(s, id(c)); return { ok: true }; }));

// ======================================================================= BOOKS
r.get("books", staff(["books.view", "books.manage", "books.issue"], async (s, c) => { requireFeature(s, "books"); return books.listBooks(s.db, c.query.get("q") ?? undefined, c.query.get("filter") ?? undefined); }));
r.post("books", staff("books.manage", async (s, c) => { requireFeature(s, "books"); return books.createBook(s, await c.req.json()); }));
r.patch("books/:id", staff("books.manage", async (s, c) => books.updateBook(s, id(c), await c.req.json())));
r.delete("books/:id", staff("books.manage", async (s, c) => { await books.deleteBook(s, id(c)); return { ok: true }; }));
r.post("books/issue", staff("books.issue", async (s, c) => { requireFeature(s, "books"); return books.issueBook(s, await c.req.json()); }));
r.post("issues/:id/return", staff("books.issue", async (s, c) => { await books.returnBook(s, id(c)); return { ok: true }; }));

// ======================================================================= GENERIC RESOURCES
r.get("resources/:key", staff(null, async (s, c) => res.listResource(s, c.params.key, c.query.get("q") ?? undefined)));
r.post("resources/:key", staff(null, async (s, c) => res.createResource(s, c.params.key, await c.req.json())));
r.patch("resources/:key/:id", staff(null, async (s, c) => res.updateResource(s, c.params.key, id(c), await c.req.json())));
r.delete("resources/:key/:id", staff(null, async (s, c) => res.deleteResource(s, c.params.key, id(c))));

r.patch("feedback/:id", staff("engagement.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ status: z.enum(["open", "in_progress", "resolved", "closed"]), response: z.string().max(2000).optional().nullable() }));
  const [f] = await s.db.update(t.feedback).set({ ...d, respondedBy: s.staff.id, updatedAt: new Date() }).where(eq(t.feedback.id, id(c))).returning();
  if (f?.studentId && d.response) await s.db.insert(t.notifications).values({ recipientType: "student", recipientId: f.studentId, title: `Update on: ${f.subject}`, body: d.response, link: `/l/${s.tenant.slug}/student/feedback` });
  await audit(s, "feedback.updated", "feedback", id(c), { status: d.status });
  return { ok: true };
}));

// ======================================================================= STAFF & ROLES
r.get("staff", staff("staff.manage", async (s) => staffSvc.listStaff(s)));
r.post("staff", staff("staff.manage", async (s, c) => staffSvc.createStaff(s, await c.req.json())));
r.patch("staff/:id", staff("staff.manage", async (s, c) => { await staffSvc.updateStaff(s, id(c), await c.req.json()); return { ok: true }; }));
r.post("roles", staff("staff.manage", async (s, c) => staffSvc.saveRole(s, null, await c.req.json())));
r.patch("roles/:id", staff("staff.manage", async (s, c) => staffSvc.saveRole(s, id(c), await c.req.json())));
r.delete("roles/:id", staff("staff.manage", async (s, c) => { await staffSvc.deleteRole(s, id(c)); return { ok: true }; }));

// ======================================================================= SETTINGS
const SECTIONS = ["branding", "contact", "hours", "attendance", "fees", "reminders", "idCard", "studentPortal", "support"] as const;
r.patch("settings/:section", staff("settings.manage", async (s, c) => {
  const section = c.params.section as (typeof SECTIONS)[number];
  if (!SECTIONS.includes(section)) throw notFound();
  const body = await c.req.json();
  if (section === "branding" && !hasFeature(s, "custom_branding")) throw badRequest("Custom branding is not included in your plan");
  const hm = z.string().regex(/^\d{2}:\d{2}$/);
  const schemas: Record<string, z.ZodTypeAny> = {
    branding: z.object({ primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/), accentColor: z.string().regex(/^#[0-9a-fA-F]{6}$/), tagline: z.string().max(120) }).partial(),
    contact: z.object({ phone: z.string().max(20), email: z.string().max(120), whatsapp: z.string().max(20), address: z.string().max(300), mapUrl: z.string().max(500) }).partial(),
    hours: z.object({ opening: hm, closing: hm, workingDays: z.array(z.number().int().min(0).max(6)), lateAfterMinutes: z.number().int().min(0).max(600), earlyExitBeforeMinutes: z.number().int().min(0).max(600) }).partial(),
    attendance: z.object({ duplicateScanSeconds: z.number().int().min(10).max(3600), requireActiveMembership: z.boolean(), gateQrEnabled: z.boolean(), gateQrRotateSeconds: z.number().int().min(10).max(600), autoCloseAtClosing: z.boolean(), minSessionMinutes: z.number().int().min(0) }).partial(),
    fees: z.object({ lateFeeAmount: z.number().min(0).max(10000), lateFeeGraceDays: z.number().int().min(0).max(60), receiptPrefix: z.string().max(10), receiptFooter: z.string().max(300), showGst: z.boolean(), gstNumber: z.string().max(15), upiId: z.string().max(80).refine((v) => !v || /^[\w.-]+@[\w.-]+$/.test(v), "Invalid UPI ID"), upiPayeeName: z.string().max(80), paymentQrUrl: z.string().max(300) }).partial(),
    reminders: z.object({ expiryDaysBefore: z.array(z.number().int().min(0).max(30)).max(5), feeDueReminder: z.boolean(), overdueReminder: z.boolean(), birthday: z.boolean(), channels: z.array(z.enum(["in_app", "email", "sms", "whatsapp"])) }).partial(),
    idCard: z.object({ showDob: z.boolean(), showMobile: z.boolean(), showAddress: z.boolean(), footerText: z.string().max(200) }).partial(),
    studentPortal: z.object({ allowOnlineRegistration: z.boolean(), otpLogin: z.boolean(), showCurrentAffairs: z.boolean(), currentAffairsCategories: z.array(z.string()), currentAffairsLanguage: z.enum(["en", "hi", "both"]) }).partial(),
    support: z.object({ allowSupportAccess: z.boolean() }).partial(),
  };
  const value = await updateSettingsSection(s.db, section, schemas[section].parse(body) as never);
  await audit(s, `settings.${section}_updated`, "settings", section);
  return value;
}));
r.patch("profile", staff("settings.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ name: z.string().trim().min(3).max(120), address: z.string().trim().min(5).max(300), city: z.string().trim().min(2), state: z.string().trim().min(2), pinCode: z.string().regex(/^\d{6}$/), mobile: z.string().regex(/^[6-9]\d{9}$/), email: z.string().email(), logoUrl: z.string().nullable().optional(), coverUrl: z.string().nullable().optional(), gstNumber: z.string().max(15).nullable().optional(), openingTime: z.string().regex(/^\d{2}:\d{2}$/), closingTime: z.string().regex(/^\d{2}:\d{2}$/) }).partial());
  for (const u of [d.logoUrl, d.coverUrl]) if (u && !u.startsWith(`/api/files/pub/${s.tenant.id}/`)) throw badRequest("Invalid image");
  await controlDb().update(cs.tenants).set(d).where(eq(cs.tenants.id, s.tenant.id));
  if (d.openingTime || d.closingTime) await updateSettingsSection(s.db, "hours", { ...(d.openingTime ? { opening: d.openingTime } : {}), ...(d.closingTime ? { closing: d.closingTime } : {}) });
  invalidateTenantCache(s.tenant.slug);
  await audit(s, "settings.profile_updated", "tenant", s.tenant.id, { fields: Object.keys(d) });
  return { ok: true };
}));
r.post("settings/gateway", staff("settings.manage", async (s, c) => { await gateway.saveGatewayConfig(s, await c.req.json()); return { ok: true }; }));

// ======================================================================= REPORTS
r.get("reports/:key", staff(null, async (s, c) => {
  const rep = getReport(c.params.key);
  if (!rep) throw notFound();
  if (!s.permissions.has(rep.perm) && !s.permissions.has("reports.view")) throw forbidden();
  if (rep.perm === "reports.finance" && !s.permissions.has("reports.finance")) throw forbidden();
  const format = c.query.get("format") ?? "json";
  if (format !== "json" && !hasFeature(s, "advanced_reports") && format !== "csv") throw badRequest("PDF/Excel exports need a plan with Advanced Reports (CSV is available)");
  const from = c.query.get("from") ?? monthStart(), to = c.query.get("to") ?? today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw badRequest("Invalid dates");
  const rows = await rep.run(s.db, from, to);
  await audit(s, "report.generated", "report", rep.key, { from, to, format });
  if (format === "json") return { columns: rep.columns, rows };
  return exportAs(format, rep.title, `${from} to ${to}`, rep.columns, rows, s.tenant.name, `${rep.key}_${from}_${to}`);
}, { write: false }));

// ======================================================================= SUPPORT (tenant side)
r.post("support/tickets", staff("settings.manage", async (s, c) => {
  const d = await parseBody(c.req, z.object({ subject: z.string().trim().min(3).max(150), body: z.string().trim().min(5).max(4000), priority: z.enum(["low", "normal", "high"]).default("normal") }));
  const [tk] = await controlDb().insert(cs.supportTickets).values({ tenantId: s.tenant.id, subject: d.subject, priority: d.priority, messages: [{ by: "tenant", name: s.staff.name, body: d.body, at: new Date().toISOString() }] }).returning();
  return tk;
}, { write: false }));
r.post("support/tickets/:id/reply", staff("settings.manage", async (s, c) => {
  const { body } = await parseBody(c.req, z.object({ body: z.string().trim().min(1).max(4000) }));
  const [tk] = await controlDb().select().from(cs.supportTickets).where(and(eq(cs.supportTickets.id, id(c)), eq(cs.supportTickets.tenantId, s.tenant.id)));
  if (!tk) throw notFound();
  await controlDb().update(cs.supportTickets).set({ messages: [...tk.messages, { by: "tenant", name: s.staff.name, body, at: new Date().toISOString() }], status: "open", updatedAt: new Date() }).where(eq(cs.supportTickets.id, tk.id));
  return { ok: true };
}, { write: false }));
r.post("support/grants/:id/:decision", staff("settings.manage", async (s, c) => {
  if (!s.staff.isOwner) throw forbidden("Only the owner can approve support access");
  const decision = c.params.decision;
  if (!["approve", "deny", "revoke"].includes(decision)) throw notFound();
  const { hours } = z.object({ hours: z.coerce.number().int().min(1).max(72).default(4) }).parse(await c.req.json().catch(() => ({})));
  const [g] = await controlDb().select().from(cs.supportAccessGrants).where(and(eq(cs.supportAccessGrants.id, id(c)), eq(cs.supportAccessGrants.tenantId, s.tenant.id)));
  if (!g) throw notFound();
  await controlDb().update(cs.supportAccessGrants).set({
    status: decision === "approve" ? "approved" : decision === "deny" ? "denied" : "revoked", decidedAt: new Date(), expiresAt: decision === "approve" ? new Date(Date.now() + hours * 3600e3) : new Date(),
  }).where(eq(cs.supportAccessGrants.id, g.id));
  await audit(s, `support_access.${decision}`, "support_grant", g.id, { hours });
  return { ok: true };
}, { write: false }));

// ======================================================================= CURRENT AFFAIRS (library side)
r.get("current-affairs/monthly.pdf", async (c) => {
  const ctx = await requireStaff(c.slug).catch(() => null) ?? await requireStudent(c.slug);
  requireFeature(ctx, "current_affairs");
  const month = c.query.get("month") ?? today().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) throw badRequest("month=YYYY-MM");
  const from = `${month}-01`, to = monthEnd(from);
  const all = await publishedNews({ limit: 400, categories: ctx.settings.studentPortal.currentAffairsCategories });
  const items = all.filter((a) => { const d = a.publishedAt.toISOString().slice(0, 10); return d >= addDays(from, -1) && d <= to; }).reverse();
  const pdf = await currentAffairsPdf(`Current Affairs – ${new Date(`${from}T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}`, items, ctx.settings.studentPortal.currentAffairsLanguage);
  return fileResponse(pdf, `current-affairs-${month}.pdf`, "application/pdf", true);
});

// ======================================================================= STUDENT PORTAL
r.post("student/attendance/gate", async (c) => {
  const s = await requireStudent(c.slug);
  rateLimit(`gate:${s.student.id}`, 10, 60e3);
  const { code } = await parseBody(c.req, z.object({ code: z.string().min(5).max(300) }));
  return att.scanGateQr(s, code);
});
r.post("student/articles/:id/save", async (c) => {
  const s = await requireStudent(c.slug);
  const aid = id(c);
  const [ex] = await s.db.select().from(t.savedArticles).where(and(eq(t.savedArticles.studentId, s.student.id), eq(t.savedArticles.articleId, aid)));
  if (ex) { await s.db.delete(t.savedArticles).where(eq(t.savedArticles.id, ex.id)); return { saved: false }; }
  const [a] = await controlDb().select({ id: cs.newsArticles.id }).from(cs.newsArticles).where(and(eq(cs.newsArticles.id, aid), eq(cs.newsArticles.status, "approved")));
  if (!a) throw notFound();
  await s.db.insert(t.savedArticles).values({ studentId: s.student.id, articleId: aid });
  return { saved: true };
});
r.post("student/quiz/:id/submit", async (c) => {
  const s = await requireStudent(c.slug);
  requireFeature(s, "current_affairs");
  const { answers } = await parseBody(c.req, z.object({ answers: z.record(z.string(), z.number().int().min(0).max(3)) }));
  const qz = await quizWithQuestions(id(c), true);
  if (!qz) throw notFound();
  const [prev] = await s.db.select().from(t.quizAttempts).where(and(eq(t.quizAttempts.studentId, s.student.id), eq(t.quizAttempts.quizId, qz.quiz.id)));
  const score = qz.questions.filter((q) => answers[q.id] === q.correctIndex).length;
  if (!prev) await s.db.insert(t.quizAttempts).values({ studentId: s.student.id, quizId: qz.quiz.id, quizTitle: qz.quiz.title, score, total: qz.questions.length, answers });
  return { score: prev?.score ?? score, total: qz.questions.length, firstAttempt: !prev, questions: qz.questions.map((q) => ({ id: q.id, correctIndex: q.correctIndex, explanation: q.explanation, explanationHi: q.explanationHi })) };
});
r.post("student/feedback", async (c) => {
  const s = await requireStudent(c.slug);
  rateLimit(`fb:${s.student.id}`, 10, 60 * 60e3);
  const d = await parseBody(c.req, z.object({ kind: z.enum(["feedback", "complaint"]), category: z.string().max(40).optional(), subject: z.string().trim().min(3).max(150), message: z.string().trim().min(5).max(3000), rating: z.coerce.number().int().min(1).max(5).optional().nullable() }));
  const [f] = await s.db.insert(t.feedback).values({ ...d, studentId: s.student.id }).returning();
  const managers = await s.db.select({ id: t.staff.id }).from(t.staff).innerJoin(t.roles, eq(t.roles.id, t.staff.roleId)).where(and(eq(t.staff.isActive, true), sql`${t.roles.permissions} ? 'engagement.manage' or ${t.staff.isOwner}`));
  if (managers.length) await s.db.insert(t.notifications).values(managers.map((m) => ({ recipientType: "staff", recipientId: m.id, title: `New ${d.kind}: ${d.subject}`, body: `${s.student.fullName}: ${d.message.slice(0, 140)}`, link: `/l/${s.tenant.slug}/dashboard/engagement?tab=feedback` })));
  return f;
});
r.post("student/pay/order", async (c) => { const s = await requireStudent(c.slug); rateLimit(`pay:${s.student.id}`, 10, 10 * 60e3); return gateway.createStudentOrder(s, await c.req.json()); });
r.post("student/pay/verify", async (c) => { const s = await requireStudent(c.slug); const p = await gateway.verifyStudentPayment(s, await c.req.json()); return { ok: true, paymentId: p.id, txnId: p.txnId }; });
r.post("student/password", async (c) => { const s = await requireStudent(c.slug); await auth.setStudentPassword(s, await c.req.json()); return { ok: true }; });
r.patch("student/prefs", async (c) => {
  const s = await requireStudent(c.slug);
  const d = await parseBody(c.req, z.object({ email: z.boolean(), sms: z.boolean(), whatsapp: z.boolean(), inApp: z.boolean(), messagingConsent: z.boolean() }));
  await s.db.update(t.students).set({ notifyPrefs: { email: d.email, sms: d.sms, whatsapp: d.whatsapp, inApp: d.inApp }, messagingConsentAt: d.messagingConsent ? (s.student.messagingConsentAt ?? new Date()) : null }).where(eq(t.students.id, s.student.id));
  await studentAudit(s.db, s.student.id, "student.prefs_updated", d, s.ip);
  return { ok: true };
});
r.post("student/study-session", async (c) => {
  const s = await requireStudent(c.slug);
  const d = await parseBody(c.req, z.object({ minutes: z.coerce.number().int().min(1).max(240), label: z.string().max(60).optional() }));
  await s.db.insert(t.studySessions).values({ studentId: s.student.id, ...d });
  return { ok: true };
});
r.post("student/notifications/read", async (c) => {
  const s = await requireStudent(c.slug);
  await s.db.update(t.notifications).set({ readAt: new Date() }).where(and(eq(t.notifications.recipientType, "student"), eq(t.notifications.recipientId, s.student.id), isNull(t.notifications.readAt)));
  return { ok: true };
});
r.get("student/receipts/:id", async (c) => {
  const s = await requireStudent(c.slug);
  const rec = await fees.getReceipt(s.db, id(c));
  if (!rec || rec.student.id !== s.student.id || !rec.payment.receiptNo) throw notFound(); // students only see their own receipts
  return fileResponse(await receiptPdf(s.tenant, s.settings, rec), `receipt-${rec.payment.receiptNo}.pdf`, "application/pdf", true);
});

export const tenantRouter = r;
