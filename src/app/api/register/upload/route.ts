import { NextRequest } from "next/server";
import { route, clientIp, badRequest } from "@/server/http";
import { saveUpload } from "@/server/storage";
import { rateLimit } from "@/server/rate-limit";

/** Logo/cover upload during registration (before the tenant exists). */
export const POST = route(async (req: NextRequest) => {
  rateLimit(`reg-upload:${clientIp(req)}`, 10, 60 * 60e3);
  const file = (await req.formData()).get("file");
  if (!(file instanceof File)) throw badRequest("No file");
  const folder = req.nextUrl.searchParams.get("kind") === "cover" ? "cover" : "logo";
  return saveUpload(file, { area: "pub", tenantId: "_reg", folder, kind: "image" });
});
