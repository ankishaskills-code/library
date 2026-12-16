import { NextRequest, NextResponse } from "next/server";
import { route, clientIp, forbidden } from "@/server/http";
import { registerLibrary, getPlatformConfig } from "@/server/services/tenants";
import { rateLimit } from "@/server/rate-limit";

/** Public self-service library registration. */
export const POST = route(async (req: NextRequest) => {
  const ip = clientIp(req);
  rateLimit(`lib-register:${ip}`, 3, 60 * 60e3);
  const cfg = await getPlatformConfig();
  if (!cfg.allowPublicRegistration) throw forbidden("Self-registration is currently closed. Please contact us.");
  const body = await req.json();
  for (const k of ["logoUrl", "coverUrl"]) if (body[k] && !String(body[k]).startsWith("/api/files/pub/_reg/")) body[k] = null;
  const out = await registerLibrary(body, { ip });
  return NextResponse.json({ slug: out.tenant.slug, libraryCode: out.tenant.libraryCode, status: out.tenant.status, loginUrl: out.loginUrl });
});
