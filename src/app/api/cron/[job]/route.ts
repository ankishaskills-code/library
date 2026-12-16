import { NextRequest, NextResponse } from "next/server";
import { env } from "@/server/env";
import { safeEqual } from "@/server/crypto";
import { JOBS } from "@/worker/jobs";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
/** Optional HTTP trigger for jobs (if you prefer system cron over the worker): Authorization: Bearer <CRON_SECRET>. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const secret = env().CRON_SECRET;
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /, "");
  if (!secret || !safeEqual(secret, given)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const job = JOBS[(await params).job];
  if (!job) return NextResponse.json({ error: "Unknown job" }, { status: 404 });
  return NextResponse.json(await job());
}
