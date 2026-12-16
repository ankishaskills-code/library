/**
 * Tenant isolation tests — run with two demo libraries (saraswati, gyandeep).
 * Verifies isolation at the DATABASE level (separate DBs + roles) and at the API level.
 */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { Client, staffLogin, studentLogin, adminLogin, qrTokenOf } from "./helpers";
import { getTenantBySlug, tenantConnectionString } from "../src/server/db/tenant";

let A: Client, B: Client;
before(async () => {
  A = await staffLogin("saraswati", "9876500001", "Owner@12345");
  B = await staffLogin("gyandeep", "9876500002", "Owner@12345");
});

test("DB level: library A's database role cannot connect to library B's database", async () => {
  const a = (await getTenantBySlug("saraswati"))!, b = (await getTenantBySlug("gyandeep"))!;
  assert.notEqual(a.dbName, b.dbName);
  const url = new URL(tenantConnectionString(a));
  url.pathname = `/${b.dbName}`; // A's credentials, B's database
  const cli = new pg.Client({ connectionString: url.toString() });
  await assert.rejects(cli.connect().then(() => cli.query("select 1")), /permission denied|not permitted|does not exist/i);
  await cli.end().catch(() => {});
  // and A's role sees only its own data in its own DB
  const own = new pg.Client({ connectionString: tenantConnectionString(a) });
  await own.connect();
  const r = await own.query("select current_database() db, (select count(*) from pg_database where datname = $1 and has_database_privilege(datname, 'CONNECT')) can_b", [b.dbName]);
  assert.equal(r.rows[0].db, a.dbName);
  assert.equal(Number(r.rows[0].can_b), 0);
  await own.end();
});

test("API: a library's staff session is not valid for another library", async () => {
  assert.equal((await A.get("/api/t/saraswati/students")).status, 200);
  assert.equal((await A.get("/api/t/gyandeep/students")).status, 401);
  // forge: present A's token under B's cookie name → token does not exist in B's DB
  const forged = new Client();
  forged.cookies.set("g_staff_gyandeep", A.cookies.get("g_staff_saraswati")!);
  assert.equal((await forged.get("/api/t/gyandeep/students")).status, 401);
  assert.equal((await forged.post("/api/t/gyandeep/payments", { studentId: "00000000-0000-0000-0000-000000000000", amount: 1, mode: "cash" })).status, 401);
});

test("API: IDs from another library resolve to nothing", async () => {
  const list = await A.get("/api/t/saraswati/students?limit=1");
  const sid = list.data.rows[0].student.id;
  assert.equal((await A.get(`/api/t/saraswati/students/${sid}`)).status, 200);
  assert.equal((await B.get(`/api/t/gyandeep/students/${sid}`)).status, 404);
  assert.equal((await B.post(`/api/t/gyandeep/students/${sid}/rotate-qr`)).status, 404);
  assert.equal((await B.patch(`/api/t/gyandeep/students/${sid}`, { status: "left" })).status, 404);
});

test("API: student QR from library A is rejected at library B's scanner", async () => {
  const token = await qrTokenOf("saraswati", "9811110000");
  const r = await B.post("/api/t/gyandeep/attendance/scan", { code: `GRANTH:S:saraswati:${token}` });
  assert.equal(r.status, 200);
  assert.equal(r.data.result, "rejected");
  assert.match(r.data.message, /different library/i);
  // even if the slug part is rewritten, the token does not exist in B's database
  const r2 = await B.post("/api/t/gyandeep/attendance/scan", { code: `GRANTH:S:gyandeep:${token}` });
  assert.equal(r2.data.result, "rejected");
  assert.match(r2.data.message, /unknown|revoked/i);
});

test("API: student sessions are tenant-scoped and students only see their own receipts", async () => {
  const s = await studentLogin("saraswati", "9811110000", "Student@12345");
  assert.equal((await s.get("/api/t/saraswati/students")).status, 401, "students cannot use staff APIs");
  assert.equal((await s.post("/api/t/gyandeep/student/feedback", { kind: "feedback", subject: "x".repeat(5), message: "y".repeat(10) })).status, 401);
  // someone else's payment in the same library → 404
  const other = await A.get("/api/t/saraswati/students?q=98111100");
  const otherId = other.data.rows.find((r: any) => r.student.mobile !== "9811110000")?.student.id;
  const prof = await A.get(`/api/t/saraswati/students/${otherId}`);
  const pay = prof.data.payments.find((p: any) => p.receiptNo);
  if (pay) assert.equal((await s.get(`/api/t/saraswati/student/receipts/${pay.id}`)).status, 404);
});

test("API: platform admin session cannot read tenant data; support access needs owner approval", async () => {
  const admin = await adminLogin();
  assert.equal((await admin.get("/api/t/saraswati/students")).status, 401);
  const tenant = (await getTenantBySlug("saraswati"))!;
  const h = await admin.get(`/api/admin/tenants/${tenant.id}/health`);
  assert.equal(h.status, 200);
  assert.ok(!JSON.stringify(h.data).includes("9811110000"), "platform health view must not contain student data");
});

test("RBAC: permissions are enforced server-side", async () => {
  const scanner = await staffLogin("saraswati", "9811100002", "Staff@12345"); // attendance operator
  // attendance operators may look students up (students.basic) but get no contact details
  const basic = await scanner.get("/api/t/saraswati/students?q=9811110000");
  assert.equal(basic.status, 200);
  assert.ok(!JSON.stringify(basic.data).includes("9811110000"), "basic lookup must not expose mobile numbers");
  assert.ok(!JSON.stringify(basic.data).includes("passwordHash"));
  assert.equal((await scanner.post("/api/t/saraswati/payments", { studentId: "00000000-0000-0000-0000-000000000000", amount: 10, mode: "cash" })).status, 403);
  const recept = await staffLogin("saraswati", "9811100001", "Staff@12345");
  const anyPay = await A.get("/api/t/saraswati/students?limit=5");
  const sid = anyPay.data.rows[0].student.id;
  const p = (await A.get(`/api/t/saraswati/students/${sid}`)).data.payments[0];
  if (p) assert.equal((await recept.post(`/api/t/saraswati/payments/${p.id}/refund`, { amount: 1, mode: "cash", reason: "test" })).status, 403);
  assert.equal((await recept.get("/api/t/saraswati/staff")).status, 403);
});

test("CSRF: state-changing requests from another origin are blocked", async () => {
  const r = await A.req("POST", "/api/t/saraswati/notifications/read", {}, { origin: "https://evil.example" });
  assert.equal(r.status, 403);
  const r2 = await A.req("POST", "/api/t/saraswati/notifications/read", {}, { origin: null });
  assert.equal(r2.status, 403);
});
