import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { errorResponse, notFound } from "../http";

export type RouteCtx = { req: NextRequest; params: Record<string, string>; query: URLSearchParams; slug: string };
export type RouteHandler = (c: RouteCtx) => Promise<unknown>;
interface Def { method: string; parts: string[]; handler: RouteHandler }

/** Minimal path router: "students/:id/renew" style patterns. */
export class Router {
  private defs: Def[] = [];
  add(method: string, pattern: string, handler: RouteHandler) { this.defs.push({ method, parts: pattern.split("/").filter(Boolean), handler }); return this; }
  get(p: string, h: RouteHandler) { return this.add("GET", p, h); }
  post(p: string, h: RouteHandler) { return this.add("POST", p, h); }
  patch(p: string, h: RouteHandler) { return this.add("PATCH", p, h); }
  delete(p: string, h: RouteHandler) { return this.add("DELETE", p, h); }

  match(method: string, path: string[]) {
    for (const d of this.defs) {
      if (d.method !== method || d.parts.length !== path.length) continue;
      const params: Record<string, string> = {};
      let ok = true;
      for (let i = 0; i < d.parts.length; i++) {
        if (d.parts[i].startsWith(":")) params[d.parts[i].slice(1)] = decodeURIComponent(path[i]);
        else if (d.parts[i] !== path[i]) { ok = false; break; }
      }
      if (ok) return { handler: d.handler, params };
    }
    return null;
  }

  async handle(req: NextRequest, slug: string, path: string[]) {
    try {
      const m = this.match(req.method, path);
      if (!m) throw notFound("Endpoint not found");
      const out = await m.handler({ req, params: m.params, query: req.nextUrl.searchParams, slug });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  }
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
