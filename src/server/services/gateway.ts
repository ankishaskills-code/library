import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { t, TenantDb } from "../db/tenant";
import { decryptSecret, encryptSecret, newTxnId } from "../crypto";
import { badRequest } from "../http";
import { razorpay, GatewayCreds } from "../adapters/payments";
import { hasFeature, type StaffContext, type StudentContext, type TenantContext } from "../auth/context";
import { audit } from "./audit";
import { confirmOnlinePayment, fromPaise, studentBalance, toPaise } from "./fees";

interface StoredGateway { provider: "razorpay"; keyId: string; keySecretEnc: string; webhookSecretEnc?: string; enabled: boolean }

export async function getGatewayConfig(db: TenantDb): Promise<StoredGateway | null> {
  const [row] = await db.select().from(t.settings).where(eq(t.settings.key, "gateway"));
  return (row?.value as StoredGateway) ?? null;
}

export async function gatewayFor(ctx: TenantContext) {
  const cfg = await getGatewayConfig(ctx.db);
  if (!cfg?.enabled || !hasFeature(ctx, "online_payments")) return null;
  const creds: GatewayCreds = { provider: "razorpay", keyId: cfg.keyId, keySecret: decryptSecret(cfg.keySecretEnc), webhookSecret: cfg.webhookSecretEnc ? decryptSecret(cfg.webhookSecretEnc) : undefined };
  return razorpay(creds);
}

export const gatewaySchema = z.object({
  enabled: z.boolean(), keyId: z.string().trim().max(100), keySecret: z.string().trim().max(200).optional(), webhookSecret: z.string().trim().max(200).optional(),
});

/** Secrets are encrypted at rest and never returned to the browser. */
export async function saveGatewayConfig(ctx: StaffContext, input: unknown) {
  const d = gatewaySchema.parse(input);
  const cur = await getGatewayConfig(ctx.db);
  if (d.enabled && !d.keyId) throw badRequest("Key ID is required");
  if (d.enabled && !d.keySecret && !cur?.keySecretEnc) throw badRequest("Key secret is required");
  const value: StoredGateway = {
    provider: "razorpay", keyId: d.keyId, enabled: d.enabled,
    keySecretEnc: d.keySecret ? encryptSecret(d.keySecret) : cur?.keySecretEnc ?? "",
    webhookSecretEnc: d.webhookSecret ? encryptSecret(d.webhookSecret) : cur?.webhookSecretEnc,
  };
  await ctx.db.insert(t.settings).values({ key: "gateway", value }).onConflictDoUpdate({ target: t.settings.key, set: { value, updatedAt: new Date() } });
  await audit(ctx, "settings.gateway_updated", "settings", "gateway", { enabled: d.enabled, keyId: d.keyId, secretChanged: !!d.keySecret });
}

/** Creates a PENDING payment + gateway order. Nothing is credited until verified. */
export async function createStudentOrder(ctx: StudentContext, input: unknown) {
  const { amount } = z.object({ amount: z.coerce.number().positive().max(500000) }).parse(input);
  const gw = await gatewayFor(ctx);
  if (!gw) throw badRequest("Online payment is not enabled by this library. Please pay at the front desk or via UPI.");
  const bal = await studentBalance(ctx.db, ctx.student.id);
  if (bal.due <= 0) throw badRequest("You have no pending dues");
  if (toPaise(amount) > toPaise(bal.due)) throw badRequest(`Maximum payable is ₹${bal.due}`);
  const txnId = newTxnId("ONL");
  const order = await gw.createOrder(toPaise(amount), txnId, { tenant: ctx.tenant.slug, student: ctx.student.studentCode });
  await ctx.db.insert(t.payments).values({ txnId, studentId: ctx.student.id, amount: fromPaise(toPaise(amount)), mode: "online", status: "pending", gateway: "razorpay", gatewayOrderId: order.orderId });
  return { ...order, txnId, name: ctx.tenant.name, prefill: { name: ctx.student.fullName, contact: ctx.student.mobile, email: ctx.student.email ?? undefined } };
}

/** Checkout callback: signature check + server-side fetch of the payment from the gateway. */
export async function verifyStudentPayment(ctx: StudentContext, input: unknown) {
  const d = z.object({ razorpay_order_id: z.string(), razorpay_payment_id: z.string(), razorpay_signature: z.string() }).parse(input);
  const gw = await gatewayFor(ctx);
  if (!gw) throw badRequest("Online payments disabled");
  const [p] = await ctx.db.select().from(t.payments).where(and(eq(t.payments.gatewayOrderId, d.razorpay_order_id), eq(t.payments.studentId, ctx.student.id)));
  if (!p) throw badRequest("Unknown order");
  if (!gw.verifyCheckout(d.razorpay_order_id, d.razorpay_payment_id, d.razorpay_signature)) throw badRequest("Payment signature verification failed");
  const remote = await gw.fetchPayment(d.razorpay_payment_id);
  if (remote.orderId !== d.razorpay_order_id || !["captured", "authorized"].includes(remote.status)) throw badRequest(`Payment not confirmed by gateway (status: ${remote.status})`);
  return confirmOnlinePayment(ctx, d.razorpay_order_id, d.razorpay_payment_id, remote.amountPaise);
}

export async function handleWebhook(ctx: TenantContext, rawBody: string, signature: string) {
  const gw = await gatewayFor(ctx);
  if (!gw || !gw.verifyWebhook(rawBody, signature)) throw badRequest("Invalid webhook signature");
  const evt = JSON.parse(rawBody) as { event: string; payload?: { payment?: { entity?: { id: string; order_id: string; amount: number; status: string } } } };
  const pay = evt.payload?.payment?.entity;
  if (!pay) return { ignored: true };
  if (evt.event === "payment.captured" && pay.status === "captured") {
    await confirmOnlinePayment(ctx, pay.order_id, pay.id, pay.amount);
    return { confirmed: true };
  }
  if (evt.event === "payment.failed") {
    await ctx.db.update(t.payments).set({ status: "failed", gatewayPaymentId: pay.id }).where(and(eq(t.payments.gatewayOrderId, pay.order_id), inArray(t.payments.status, ["pending"])));
  }
  return { ok: true };
}
