"use client";
import { Field, Select, Textarea } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";

export function FeedbackReply({ slug, id, status, response, onDone }: { slug: string; id: string; status: string; response: string | null; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/feedback/${id}`} method="PATCH" onSuccess={onDone} successMessage="Updated" submitLabel="Save & notify student">
      <Field label="Status"><Select name="status" defaultValue={status}><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></Select></Field>
      <Field label="Response to student" hint="The student sees this in their app"><Textarea name="response" rows={4} defaultValue={response ?? ""} data-nullable="" /></Field>
    </ApiForm>
  );
}
