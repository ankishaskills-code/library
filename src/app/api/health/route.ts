import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { controlDb } from "@/server/db/control";

export const dynamic = "force-dynamic";
export async function GET() {
  try {
    await controlDb().execute(sql`select 1`);
    return NextResponse.json({ ok: true, time: new Date().toISOString() });
  } catch {
    return NextResponse.json({ ok: false }, { status: 503 });
  }
}
