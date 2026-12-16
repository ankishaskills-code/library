import { NextRequest, NextResponse } from "next/server";
import { resolveTenant } from "@/server/auth/context";
import { handleWebhook } from "@/server/services/gateway";
import { errorResponse } from "@/server/http";

/** Razorpay webhook (configure per library: https://<host>/api/webhooks/razorpay/<slug>, event payment.captured & payment.failed). */
export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  try {
    const raw = await req.text();
    const ctx = await resolveTenant((await params).slug);
    return NextResponse.json(await handleWebhook(ctx, raw, req.headers.get("x-razorpay-signature") ?? ""));
  } catch (e) { return errorResponse(e); }
}
