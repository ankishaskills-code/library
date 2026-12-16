import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { t, TenantDb, TenantRecord } from "../db/tenant";
import type { TenantContext } from "../auth/context";
import { hasFeature } from "../auth/context";
import { sendEmail, sendSms, sendWhatsApp, SendResult } from "../adapters/messaging";
import type { NotificationEvent } from "../db/tenant-defaults";

/** Events that are transactional (sent regardless of marketing consent). */
const TRANSACTIONAL: NotificationEvent[] = ["admission_confirmation", "payment_received", "membership_expiring", "membership_expired", "fee_due_tomorrow", "fee_overdue", "attendance_entry", "otp"];

export function render(tpl: string, vars: Record<string, string | number | null | undefined>) {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => (vars[k] == null ? "" : String(vars[k])));
}

type Channel = "in_app" | "email" | "sms" | "whatsapp";

export interface NotifyInput {
  event: NotificationEvent;
  studentId: string;
  vars?: Record<string, string | number | null | undefined>;
  channels?: Channel[];
  dedupeKey?: string;
  link?: string;
}

/**
 * Notification engine: template lookup → preference & consent checks → plan feature gate →
 * provider adapter → delivery log. Never throws (notifications must not break business flows).
 */
export async function notifyStudent(ctx: Pick<TenantContext, "db" | "tenant" | "sub" | "settings">, input: NotifyInput) {
  const { db, tenant, settings } = ctx;
  const results: { channel: Channel; status: string; error?: string }[] = [];
  try {
    const [student] = await db.select().from(t.students).where(eq(t.students.id, input.studentId));
    if (!student) return results;
    const channels = input.channels ?? (settings.reminders.channels as Channel[]);
    const templates = await db.select().from(t.notificationTemplates)
      .where(and(eq(t.notificationTemplates.event, input.event), inArray(t.notificationTemplates.channel, channels), eq(t.notificationTemplates.isEnabled, true)));
    const vars = { library_name: tenant.name, student_name: student.fullName, student_code: student.studentCode, ...input.vars };
    const prefs = student.notifyPrefs;
    const transactional = TRANSACTIONAL.includes(input.event);

    for (const tpl of templates) {
      const channel = tpl.channel as Channel;
      const log = async (status: string, r?: Partial<SendResult>, recipient?: string | null) => {
        results.push({ channel, status, error: r?.error });
        try {
          await db.insert(t.notificationLogs).values({
            event: input.event, channel, studentId: student.id, recipient: recipient ?? null, status, provider: r?.provider, providerRef: r?.ref, error: r?.error,
            dedupeKey: input.dedupeKey ?? null,
          });
        } catch (e) {
          // unique(dedupe_key, channel) → already sent; that is the idempotency guarantee
          if ((e as { code?: string }).code !== "23505") console.error("[notify] log failed", e);
        }
      };
      if (input.dedupeKey) {
        const [already] = await db.select({ id: t.notificationLogs.id }).from(t.notificationLogs)
          .where(and(eq(t.notificationLogs.dedupeKey, input.dedupeKey), eq(t.notificationLogs.channel, channel))).limit(1);
        if (already) continue;
      }
      const body = render(tpl.body, vars);
      const subject = render(tpl.subject ?? "", vars);
      if (channel === "in_app") {
        if (!prefs.inApp && input.event !== "announcement") { await log("skipped", { error: "student preference" }); continue; }
        await db.insert(t.notifications).values({ recipientType: "student", recipientId: student.id, title: subject || "Notification", body, link: input.link });
        await log("sent", { provider: "in_app" });
        continue;
      }
      if (channel === "email") {
        if (!student.email) { await log("skipped", { error: "no email" }); continue; }
        if (!prefs.email) { await log("skipped", { error: "student preference" }, student.email); continue; }
        const r = await sendEmail(student.email, subject, body);
        await log(r.skipped ? "skipped" : r.ok ? "sent" : "failed", r, student.email);
        continue;
      }
      const mobile = channel === "whatsapp" ? student.whatsapp || student.mobile : student.mobile;
      if (channel === "sms" && !hasFeature(ctx as TenantContext, "sms")) { await log("skipped", { error: "plan does not include SMS" }, mobile); continue; }
      if (channel === "whatsapp" && !hasFeature(ctx as TenantContext, "whatsapp")) { await log("skipped", { error: "plan does not include WhatsApp" }, mobile); continue; }
      if ((channel === "sms" && !prefs.sms) || (channel === "whatsapp" && !prefs.whatsapp)) { await log("skipped", { error: "student preference" }, mobile); continue; }
      if (!transactional && !student.messagingConsentAt) { await log("skipped", { error: "no messaging consent" }, mobile); continue; }
      const r = channel === "sms"
        ? await sendSms(mobile, body, { templateId: tpl.providerTemplateId, vars: vars as Record<string, string> })
        : await sendWhatsApp(mobile, body, { templateId: tpl.providerTemplateId, params: Object.values(vars).map((v) => String(v ?? "")).slice(0, 5) });
      await log(r.skipped ? "skipped" : r.ok ? "sent" : "failed", r, mobile);
    }
  } catch (e) {
    console.error("[notify] failed", e);
  }
  return results;
}

export async function notifyStaffInApp(db: TenantDb, staffIds: string[], title: string, body: string, link?: string) {
  if (!staffIds.length) return;
  await db.insert(t.notifications).values(staffIds.map((id) => ({ recipientType: "staff", recipientId: id, title, body, link })));
}

export type { TenantRecord };
