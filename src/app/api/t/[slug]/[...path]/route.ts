import { NextRequest } from "next/server";
import { tenantRouter } from "@/server/api/tenant-routes";

export const dynamic = "force-dynamic";
type P = { params: Promise<{ slug: string; path: string[] }> };
const handle = async (req: NextRequest, { params }: P) => {
  const { slug, path } = await params;
  return tenantRouter.handle(req, slug.toLowerCase(), path);
};
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE, handle as PUT };
