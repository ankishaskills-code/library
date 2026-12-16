/**
 * Test helpers. Tests run against a RUNNING server (npm run build && npm start, or npm run dev)
 * seeded with the demo data (npm run db:seed with ENABLE_DEMO_SEED=true).
 *   TEST_BASE_URL defaults to http://localhost:3000
 */
export const BASE = process.env.TEST_BASE_URL ?? "http://localhost:3000";

import pg from "pg";
import { getTenantBySlug, tenantConnectionString } from "../src/server/db/tenant";

export class Client {
  cookies = new Map<string, string>();
  constructor(public origin = BASE) {}
  cookieHeader() { return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "); }
  async req<T = any>(method: string, path: string, body?: unknown, opts: { origin?: string | null; raw?: boolean } = {}): Promise<{ status: number; data: T; res: Response }> {
    const headers: Record<string, string> = { cookie: this.cookieHeader() };
    if (body !== undefined) headers["content-type"] = "application/json";
    const origin = opts.origin === undefined ? this.origin : opts.origin;
    if (origin) headers.origin = origin;
    const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: "manual" });
    for (const c of res.headers.getSetCookie()) {
      const [kv] = c.split(";");
      const i = kv.indexOf("=");
      const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (!v || /max-age=0/i.test(c)) this.cookies.delete(k); else this.cookies.set(k, v);
    }
    const ct = res.headers.get("content-type") ?? "";
    const data = opts.raw ? (null as T) : ct.includes("json") ? await res.json() : ((await res.text()) as T);
    return { status: res.status, data, res };
  }
  get<T = any>(p: string) { return this.req<T>("GET", p); }
  post<T = any>(p: string, b: unknown = {}) { return this.req<T>("POST", p, b); }
  patch<T = any>(p: string, b: unknown) { return this.req<T>("PATCH", p, b); }
}

export async function staffLogin(slug: string, identifier: string, password: string) {
  const c = new Client();
  const r = await c.post(`/api/t/${slug}/auth/login`, { identifier, password });
  if (r.status !== 200) throw new Error(`staff login ${slug}/${identifier} failed: ${r.status} ${JSON.stringify(r.data)}`);
  return c;
}
export async function studentLogin(slug: string, identifier: string, password: string) {
  const c = new Client();
  const r = await c.post(`/api/t/${slug}/student/auth/login`, { identifier, password });
  if (r.status !== 200) throw new Error(`student login failed: ${r.status} ${JSON.stringify(r.data)}`);
  return c;
}
export async function adminLogin() {
  const c = new Client();
  const r = await c.post(`/api/admin/auth/login`, { identifier: "admin@granth.local", password: "Admin@12345" });
  if (r.status !== 200) throw new Error(`admin login failed: ${r.status} ${JSON.stringify(r.data)}`);
  return c;
}
export const uniqMobile = () => `9${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;

/** Reads a student's QR secret directly from the tenant DB (test setup only). */
export async function qrTokenOf(slug: string, mobile: string) {
  const cli = new pg.Client({ connectionString: tenantConnectionString((await getTenantBySlug(slug))!) });
  await cli.connect();
  const r = await cli.query("select qr_token from students where mobile = $1 limit 1", [mobile]);
  await cli.end();
  return r.rows[0].qr_token as string;
}

/** Direct read-only query against one library's database (assertions on audit rows etc.). */
export async function tenantQuery(slug: string, text: string, params: unknown[] = []) {
  const cli = new pg.Client({ connectionString: tenantConnectionString((await getTenantBySlug(slug))!) });
  await cli.connect();
  try { return (await cli.query(text, params)).rows; } finally { await cli.end(); }
}
