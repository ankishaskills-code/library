import { NextRequest, NextResponse } from "next/server";
import { readStored } from "@/server/storage";

/** Public assets: library logos, covers, book images. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const f = await readStored("pub", (await params).path);
  if (!f) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return new Response(new Uint8Array(f.data), { headers: { "content-type": f.mime, "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" } });
}
