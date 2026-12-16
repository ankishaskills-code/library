import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { ZodError, ZodType } from "zod";

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}
export const badRequest = (m: string) => new ApiError(400, m, "bad_request");
export const unauthorized = (m = "Not authenticated") => new ApiError(401, m, "unauthorized");
export const forbidden = (m = "You do not have permission to do this") => new ApiError(403, m, "forbidden");
export const notFound = (m = "Not found") => new ApiError(404, m, "not_found");
export const conflict = (m: string) => new ApiError(409, m, "conflict");
export const paymentRequired = (m: string) => new ApiError(402, m, "subscription");

export function clientIp(req: Request): string {
  const xf = req.headers.get("x-forwarded-for");
  return (xf?.split(",")[0] ?? req.headers.get("x-real-ip") ?? "unknown").trim();
}

export async function parseBody<T>(req: Request, schema: ZodType<T>): Promise<T> {
  let json: unknown;
  try { json = await req.json(); } catch { throw badRequest("Invalid JSON body"); }
  return schema.parse(json);
}

export function errorResponse(e: unknown) {
  if (e instanceof ApiError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status });
  if (e instanceof ZodError) {
    return NextResponse.json({ error: e.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; "), code: "validation", issues: e.issues }, { status: 422 });
  }
  const pgCode = (e as { code?: string })?.code;
  if (pgCode === "23505") return NextResponse.json({ error: "A record with these details already exists", code: "duplicate" }, { status: 409 });
  if (pgCode === "23P01") return NextResponse.json({ error: "This conflicts with an existing allocation (overlap)", code: "overlap" }, { status: 409 });
  if (pgCode === "23514") return NextResponse.json({ error: "Value violates a business rule", code: "check" }, { status: 422 });
  console.error("[api] unhandled error", e);
  return NextResponse.json({ error: "Something went wrong. Please try again.", code: "internal" }, { status: 500 });
}

type Handler<P> = (req: NextRequest, ctx: { params: P }) => Promise<Response | unknown>;

/** Wraps a route handler: awaits params, converts thrown errors to JSON, plain objects to JSON responses. */
export function route<P = Record<string, string>>(fn: Handler<P>) {
  return async (req: NextRequest, ctx: { params: Promise<P> }) => {
    try {
      const params = await ctx.params;
      const out = await fn(req, { params });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

/**
 * For PATCH: keep only keys the client actually sent. (zod `.partial()` still runs defaults/transforms
 * for missing keys, which would otherwise overwrite stored values with null/defaults.)
 */
export function pickProvided<T extends Record<string, unknown>>(parsed: T, input: unknown): Partial<T> {
  const sent = input && typeof input === "object" ? Object.keys(input) : [];
  return Object.fromEntries(Object.entries(parsed).filter(([k]) => sent.includes(k))) as Partial<T>;
}
