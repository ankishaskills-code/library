"use client";
import { Checkbox, Field, Input, Textarea } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";

export function TemplateForm({ slug, tpl, onDone }: { slug: string; tpl: { id: string; channel: string; subject: string | null; body: string; isEnabled: boolean; providerTemplateId: string | null }; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/templates/${tpl.id}`} method="PATCH" onSuccess={onDone} successMessage="Template saved">
      {tpl.channel === "email" && <Field label="Subject"><Input name="subject" defaultValue={tpl.subject ?? ""} data-nullable="" /></Field>}
      <Field label="Message" hint="Variables: {{student_name}} {{student_code}} {{library_name}} {{plan_name}} {{expiry_date}} {{amount}} {{due_date}} {{txn_id}} {{mode}} {{otp}} {{time}}"><Textarea name="body" rows={5} required defaultValue={tpl.body} /></Field>
      {(tpl.channel === "sms" || tpl.channel === "whatsapp") && <Field label={tpl.channel === "sms" ? "DLT template ID" : "WhatsApp template name"} hint="Required by Indian DLT rules / WhatsApp Business. The text above must match the registered template."><Input name="providerTemplateId" defaultValue={tpl.providerTemplateId ?? ""} data-nullable="" /></Field>}
      <Checkbox name="isEnabled" defaultChecked={tpl.isEnabled} label="Enabled" />
    </ApiForm>
  );
}
