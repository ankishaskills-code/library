import "server-only";
import nodemailer from "nodemailer";
import { env } from "../../env";

export interface SendResult { ok: boolean; provider: string; ref?: string; error?: string; skipped?: boolean }

/** Normalise an Indian mobile number to E.164 (+91XXXXXXXXXX). */
export function e164(mobile: string) {
  const digits = mobile.replace(/\D/g, "");
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return `+${digits}`;
}

// ------------------------------------------------------------------ EMAIL
let transporter: ReturnType<typeof nodemailer.createTransport> | null = null;
export async function sendEmail(to: string, subject: string, text: string, html?: string): Promise<SendResult> {
  const e = env();
  if (!e.SMTP_HOST) {
    if (e.NODE_ENV !== "production") { console.log(`[email:console] to=${to} subject="${subject}"\n${text}`); return { ok: true, provider: "console" }; }
    return { ok: false, provider: "none", skipped: true, error: "SMTP not configured" };
  }
  transporter ??= nodemailer.createTransport({
    host: e.SMTP_HOST, port: e.SMTP_PORT ?? 587, secure: (e.SMTP_PORT ?? 587) === 465,
    auth: e.SMTP_USER ? { user: e.SMTP_USER, pass: e.SMTP_PASS } : undefined,
  });
  try {
    const info = await transporter.sendMail({ from: e.SMTP_FROM ?? e.SMTP_USER, to, subject, text, html });
    return { ok: true, provider: "smtp", ref: info.messageId };
  } catch (err) {
    return { ok: false, provider: "smtp", error: err instanceof Error ? err.message : String(err) };
  }
}

// ------------------------------------------------------------------ SMS
export async function sendSms(mobile: string, text: string, opts: { templateId?: string | null; vars?: Record<string, string> } = {}): Promise<SendResult> {
  const e = env();
  try {
    switch (e.SMS_PROVIDER) {
      case "none": return { ok: false, provider: "none", skipped: true, error: "SMS disabled" };
      case "console": console.log(`[sms:console] to=${e164(mobile)} ${text}`); return { ok: true, provider: "console" };
      case "msg91": {
        if (!e.MSG91_AUTH_KEY || !opts.templateId) return { ok: false, provider: "msg91", skipped: true, error: "MSG91 key or DLT template id missing" };
        // MSG91 Flow API: DLT-approved template with variables
        const res = await fetch("https://control.msg91.com/api/v5/flow", {
          method: "POST", headers: { authkey: e.MSG91_AUTH_KEY, "content-type": "application/json" },
          body: JSON.stringify({ template_id: opts.templateId, short_url: "0", recipients: [{ mobiles: e164(mobile).slice(1), ...(opts.vars ?? {}) }] }),
        });
        const body = await res.text();
        return res.ok ? { ok: true, provider: "msg91", ref: body.slice(0, 200) } : { ok: false, provider: "msg91", error: body.slice(0, 300) };
      }
      case "twilio": {
        if (!e.TWILIO_ACCOUNT_SID || !e.TWILIO_AUTH_TOKEN || !e.TWILIO_FROM) return { ok: false, provider: "twilio", skipped: true, error: "Twilio not configured" };
        const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${e.TWILIO_ACCOUNT_SID}/Messages.json`, {
          method: "POST",
          headers: { authorization: "Basic " + Buffer.from(`${e.TWILIO_ACCOUNT_SID}:${e.TWILIO_AUTH_TOKEN}`).toString("base64"), "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ To: e164(mobile), From: e.TWILIO_FROM, Body: text }),
        });
        const j = (await res.json()) as { sid?: string; message?: string };
        return res.ok ? { ok: true, provider: "twilio", ref: j.sid } : { ok: false, provider: "twilio", error: j.message };
      }
    }
  } catch (err) {
    return { ok: false, provider: e.SMS_PROVIDER, error: err instanceof Error ? err.message : String(err) };
  }
}

// ------------------------------------------------------------------ WHATSAPP
/**
 * WhatsApp Business Cloud API (Meta). Business-initiated messages MUST use a pre-approved template
 * (providerTemplateId = "<template_name>:<lang>"); free text only works inside a 24h user-initiated window.
 */
export async function sendWhatsApp(mobile: string, text: string, opts: { templateId?: string | null; params?: string[] } = {}): Promise<SendResult> {
  const e = env();
  try {
    if (e.WHATSAPP_PROVIDER === "none") return { ok: false, provider: "none", skipped: true, error: "WhatsApp disabled" };
    if (e.WHATSAPP_PROVIDER === "console") { console.log(`[whatsapp:console] to=${e164(mobile)} ${text}`); return { ok: true, provider: "console" }; }
    if (!e.WHATSAPP_TOKEN || !e.WHATSAPP_PHONE_NUMBER_ID) return { ok: false, provider: "meta_cloud", skipped: true, error: "WhatsApp not configured" };
    const to = e164(mobile).slice(1);
    const payload = opts.templateId
      ? { messaging_product: "whatsapp", to, type: "template", template: { name: opts.templateId.split(":")[0], language: { code: opts.templateId.split(":")[1] ?? "en" },
          components: opts.params?.length ? [{ type: "body", parameters: opts.params.map((p) => ({ type: "text", text: p })) }] : [] } }
      : { messaging_product: "whatsapp", to, type: "text", text: { body: text } };
    const res = await fetch(`https://graph.facebook.com/v21.0/${e.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: "POST", headers: { authorization: `Bearer ${e.WHATSAPP_TOKEN}`, "content-type": "application/json" }, body: JSON.stringify(payload),
    });
    const j = (await res.json()) as { messages?: { id: string }[]; error?: { message: string } };
    return res.ok ? { ok: true, provider: "meta_cloud", ref: j.messages?.[0]?.id } : { ok: false, provider: "meta_cloud", error: j.error?.message };
  } catch (err) {
    return { ok: false, provider: "meta_cloud", error: err instanceof Error ? err.message : String(err) };
  }
}

export function providerStatus() {
  const e = env();
  return {
    email: e.SMTP_HOST ? "smtp" : e.NODE_ENV === "production" ? "not configured" : "console (dev)",
    sms: e.SMS_PROVIDER, whatsapp: e.WHATSAPP_PROVIDER,
    ai: e.AI_PROVIDER, payments: e.RAZORPAY_KEY_ID ? "razorpay" : "not configured",
  };
}
