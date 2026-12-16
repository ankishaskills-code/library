import { NextRequest } from "next/server";
import { adminRouter } from "@/server/api/admin-routes";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
type P = { params: Promise<{ path: string[] }> };
const handle = async (req: NextRequest, { params }: P) => adminRouter.handle(req, "", (await params).path);
export { handle as GET, handle as POST, handle as PATCH, handle as DELETE };
