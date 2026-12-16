import { NextRequest, NextResponse } from "next/server";

/**
 * CSRF defence-in-depth: session cookies are SameSite=Lax + HttpOnly, and additionally every
 * state-changing API request must come from our own origin (Origin/Referer check).
 * Webhooks and cron endpoints are exempt (they authenticate with signatures / bearer secrets).
 */
const EXEMPT = [/^\/api\/webhooks\//, /^\/api\/cron\//];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/api/") && !["GET", "HEAD", "OPTIONS"].includes(req.method) && !EXEMPT.some((r) => r.test(pathname))) {
    const origin = req.headers.get("origin") ?? (req.headers.get("referer") ? new URL(req.headers.get("referer")!).origin : null);
    const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
    const allowed = new Set([`https://${host}`, `http://${host}`]);
    if (process.env.APP_URL) allowed.add(new URL(process.env.APP_URL).origin);
    if (!origin || !allowed.has(origin)) {
      return NextResponse.json({ error: "Cross-site request blocked", code: "csrf" }, { status: 403 });
    }
  }
  return NextResponse.next();
}

export const config = { matcher: ["/api/:path*"] };
