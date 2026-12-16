"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "@/components/ui";
import { api, toast } from "@/components/ui/client";

type Order = { orderId: string; amountPaise: number; currency: string; keyId: string; txnId: string; name: string; prefill: Record<string, string | undefined> };
declare global { interface Window { Razorpay?: new (o: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void } } }

function loadCheckout() {
  return new Promise<void>((res, rej) => {
    if (window.Razorpay) return res();
    const s = document.createElement("script");
    s.src = "https://checkout.razorpay.com/v1/checkout.js";
    s.onload = () => res(); s.onerror = () => rej(new Error("Could not load payment window"));
    document.body.appendChild(s);
  });
}

/** Razorpay Checkout. The payment is marked successful only after the SERVER verifies the signature and re-fetches it from Razorpay. */
export function PayOnline({ slug, due, color }: { slug: string; due: number; color: string }) {
  const [amount, setAmount] = useState(due);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  return (
    <div className="flex gap-2">
      <Input type="number" min={1} max={due} step="1" value={amount} onChange={(e) => setAmount(Number(e.target.value))} className="w-32" aria-label="Amount" />
      <Button className="flex-1" loading={busy} onClick={async () => {
        setBusy(true);
        try {
          await loadCheckout();
          const o = await api<Order>(`/api/t/${slug}/student/pay/order`, { body: { amount } });
          const rz = new window.Razorpay!({
            key: o.keyId, order_id: o.orderId, amount: o.amountPaise, currency: o.currency, name: o.name, description: `Fees · ${o.txnId}`, prefill: o.prefill, theme: { color },
            handler: async (r: Record<string, string>) => {
              try { const v = await api<{ txnId: string }>(`/api/t/${slug}/student/pay/verify`, { body: r }); toast.success(`Payment confirmed · ${v.txnId}`); router.refresh(); }
              catch (e) { toast.error(`${e instanceof Error ? e.message : "Verification failed"}. If money was deducted it will be confirmed automatically or refunded by the gateway.`); }
            },
            modal: { ondismiss: () => setBusy(false) },
          });
          rz.on("payment.failed", () => toast.error("Payment failed. No money was taken, or it will be auto-refunded by your bank."));
          rz.open();
        } catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); setBusy(false); }
      }}>Pay online</Button>
    </div>
  );
}
