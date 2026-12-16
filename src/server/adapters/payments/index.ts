import "server-only";
import crypto from "node:crypto";
import { safeEqual } from "../../crypto";

/**
 * Payment gateway adapter. Razorpay is implemented; add others (Cashfree, PhonePe, Stripe)
 * by implementing the same interface. A payment is ONLY marked successful after:
 *   (a) the checkout signature verifies with the library's key secret, AND
 *   (b) the payment is fetched from the gateway API and is captured/authorized for the exact amount,
 * or a webhook with a valid signature reports it captured.
 */
export interface GatewayCreds { provider: "razorpay"; keyId: string; keySecret: string; webhookSecret?: string }
export interface GatewayOrder { orderId: string; amountPaise: number; currency: string; keyId: string }

export interface PaymentGateway {
  createOrder(amountPaise: number, receipt: string, notes: Record<string, string>): Promise<GatewayOrder>;
  verifyCheckout(orderId: string, paymentId: string, signature: string): boolean;
  fetchPayment(paymentId: string): Promise<{ id: string; orderId: string; amountPaise: number; status: string }>;
  verifyWebhook(rawBody: string, signature: string): boolean;
}

export function razorpay(creds: GatewayCreds): PaymentGateway {
  const auth = "Basic " + Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString("base64");
  return {
    async createOrder(amountPaise, receipt, notes) {
      const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST", headers: { authorization: auth, "content-type": "application/json" },
        body: JSON.stringify({ amount: amountPaise, currency: "INR", receipt: receipt.slice(0, 40), notes }),
      });
      const j = (await res.json()) as { id?: string; error?: { description: string } };
      if (!res.ok || !j.id) throw new Error(`Gateway error: ${j.error?.description ?? res.status}`);
      return { orderId: j.id, amountPaise, currency: "INR", keyId: creds.keyId };
    },
    verifyCheckout(orderId, paymentId, signature) {
      const expected = crypto.createHmac("sha256", creds.keySecret).update(`${orderId}|${paymentId}`).digest("hex");
      return safeEqual(expected, signature);
    },
    async fetchPayment(paymentId) {
      const res = await fetch(`https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`, { headers: { authorization: auth } });
      const j = (await res.json()) as { id: string; order_id: string; amount: number; status: string };
      if (!res.ok) throw new Error("Could not verify payment with gateway");
      return { id: j.id, orderId: j.order_id, amountPaise: j.amount, status: j.status };
    },
    verifyWebhook(rawBody, signature) {
      if (!creds.webhookSecret) return false;
      const expected = crypto.createHmac("sha256", creds.webhookSecret).update(rawBody).digest("hex");
      return safeEqual(expected, signature);
    },
  };
}
