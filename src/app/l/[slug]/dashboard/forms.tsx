"use client";
/** Reusable staff-panel forms (opened inside modals). All validation is repeated server-side. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiForm, toast, UploadField, useModalClose } from "@/components/ui/client";
import { inr } from "@/lib/format";
import { MembershipFields, membershipFromJson, type PlanOpt } from "./students/student-form";

const MODES = [["cash", "Cash"], ["upi", "UPI"], ["bank_transfer", "Bank transfer"], ["card", "Card"]] as const;
/** datetime-local (IST wall clock) → ISO with +05:30 */
const istIso = (v: string) => (v ? `${v.length === 16 ? `${v}:00` : v}+05:30` : null);
/** Date → value for datetime-local in IST */
export const toIstLocal = (d: string | Date | null) => {
  if (!d) return "";
  const x = new Date(new Date(d).getTime() + 330 * 60e3);
  return x.toISOString().slice(0, 16);
};

export type OpenCharge = { id: string; description: string; outstanding: number; dueDate: string };

export function PaymentForm({ slug, studentId, charges, suggested, onDone }: { slug: string; studentId: string; charges: OpenCharge[]; suggested?: number; onDone?: () => void }) {
  const closeModal = useModalClose();
  const router = useRouter();
  const [picked, setPicked] = useState<string[]>([]);
  const pickedTotal = charges.filter((c) => picked.includes(c.id)).reduce((a, c) => a + c.outstanding, 0);
  const [amount, setAmount] = useState<number | "">(suggested && suggested > 0 ? suggested : "");
  const [loading, setLoading] = useState(false);
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      const f = new FormData(e.currentTarget);
      setLoading(true);
      try {
        const p = await api<{ id: string; receiptNo: number | null; txnId: string }>(`/api/t/${slug}/payments`, { body: { studentId, amount: Number(amount), mode: f.get("mode"), reference: f.get("reference") || null, notes: f.get("notes") || null, chargeIds: picked.length ? picked : undefined } });
        toast.success(`Payment recorded · ${p.txnId}`);
        window.open(`/api/t/${slug}/payments/${p.id}/receipt`, "_blank");
        onDone?.();
        closeModal();
        router.refresh();
      } catch (err) { toast.error(err instanceof Error ? err.message : "Failed"); } finally { setLoading(false); }
    }}>
      {charges.length > 0 && (
        <div className="space-y-2 rounded-lg border border-line p-3">
          <p className="text-xs font-medium uppercase text-muted">Apply to (optional — default oldest first)</p>
          {charges.map((c) => (
            <Checkbox key={c.id} checked={picked.includes(c.id)} onChange={(e) => {
              const next = e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id);
              setPicked(next);
              const tot = charges.filter((x) => next.includes(x.id)).reduce((a, x) => a + x.outstanding, 0);
              if (tot > 0) setAmount(tot);
            }} label={<span>{c.description} · <b>{inr(c.outstanding)}</b> <span className="text-muted">due {c.dueDate}</span></span>} />
          ))}
          {picked.length > 0 && <p className="text-xs text-muted">Selected: {inr(pickedTotal)}</p>}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Amount (₹)" required hint="More than due is kept as advance credit"><Input type="number" min={1} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value === "" ? "" : Number(e.target.value))} /></Field>
        <Field label="Mode" required><Select name="mode" defaultValue="cash">{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
        <Field label="Reference / UTR" className="sm:col-span-2"><Input name="reference" placeholder="UPI ref, cheque no., etc." /></Field>
        <Field label="Notes" className="sm:col-span-2"><Input name="notes" /></Field>
      </div>
      <p className="text-xs text-muted">Record only money actually received. Online gateway payments are confirmed automatically after verification.</p>
      <Button type="submit" loading={loading} className="w-full">Record payment & print receipt</Button>
    </form>
  );
}

export function ChargeForm({ slug, studentId, onDone }: { slug: string; studentId: string; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/charges`} transform={(d) => ({ ...d, studentId })} successMessage="Charge added" onSuccess={onDone} submitLabel="Add charge">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Type"><Select name="type" defaultValue="additional"><option value="additional">Additional</option><option value="monthly">Monthly fee</option><option value="admission">Admission</option><option value="deposit">Deposit</option><option value="late_fee">Late fee</option></Select></Field>
        <Field label="Due date"><Input type="date" name="dueDate" /></Field>
        <Field label="Description" required className="sm:col-span-2"><Input name="description" required minLength={2} placeholder="e.g. Locker charges – March" /></Field>
        <Field label="Amount (₹)" required><Input type="number" name="amount" data-type="number" min={0} step="0.01" required /></Field>
        <Field label="Discount (₹)"><Input type="number" name="discount" data-type="number" min={0} step="0.01" defaultValue={0} /></Field>
      </div>
    </ApiForm>
  );
}

export function RefundForm({ slug, paymentId, max, onDone }: { slug: string; paymentId: string; max: number; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/payments/${paymentId}/refund`} successMessage="Refund recorded" onSuccess={onDone} submitLabel="Record refund">
      <Field label={`Amount (max ${inr(max)})`} required><Input type="number" name="amount" data-type="number" min={1} max={max} step="0.01" defaultValue={max} required /></Field>
      <Field label="Refund mode"><Select name="mode" defaultValue="cash">{MODES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="online">Online (gateway)</option></Select></Field>
      <Field label="Reason" required><Input name="reason" required minLength={3} /></Field>
      <p className="text-xs text-muted">Refunds reverse advance credit first, then the most recent fee allocations. The action is audit-logged.</p>
    </ApiForm>
  );
}

export function RenewForm({ slug, studentId, plans, defaultPlanId, seatsEnabled, today, hasSeat, onDone }: { slug: string; studentId: string; plans: PlanOpt[]; defaultPlanId?: string; seatsEnabled: boolean; today: string; hasSeat: boolean; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/students/${studentId}/renew`} successMessage="Membership renewed" onSuccess={onDone} submitLabel="Renew"
      transform={(j) => { const m = membershipFromJson(j)!; return { ...m, startDate: j.m_startDate === today ? undefined : m.startDate, keepSeat: Boolean(j.keepSeat) && !m.seatId }; }}>
      <p className="text-sm text-muted">If the current membership is still running, the new one starts the day after it ends (leave start date as today).</p>
      <MembershipFields slug={slug} plans={plans} seatsEnabled={seatsEnabled} defaultPlanId={defaultPlanId} isFirst={false} today={today} />
      {seatsEnabled && hasSeat && <Checkbox name="keepSeat" defaultChecked label="Keep the current seat (if still free for the new dates)" />}
    </ApiForm>
  );
}

export function CorrectionForm({ slug, session, onDone }: { slug: string; session: { id: string; entryAt: string | Date; exitAt: string | Date | null }; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/attendance/${session.id}`} method="PATCH" successMessage="Attendance corrected" onSuccess={onDone}
      transform={(j) => ({ entryAt: istIso(String(j.entryAt)), exitAt: j.exitAt ? istIso(String(j.exitAt)) : null, note: j.note })}>
      <Field label="Entry time (IST)" required><Input type="datetime-local" name="entryAt" defaultValue={toIstLocal(session.entryAt)} required /></Field>
      <Field label="Exit time (IST)" hint="Leave empty to keep the session open"><Input type="datetime-local" name="exitAt" defaultValue={toIstLocal(session.exitAt)} /></Field>
      <Field label="Reason for correction" required><Textarea name="note" required minLength={3} rows={2} placeholder="e.g. Student forgot to scan at exit" /></Field>
      <p className="text-xs text-muted">The original and corrected values are stored in the audit log.</p>
    </ApiForm>
  );
}

export function DocumentForm({ slug, studentId, onDone }: { slug: string; studentId: string; onDone?: () => void }) {
  const [fileName, setFileName] = useState("");
  return (
    <ApiForm action={`/api/t/${slug}/students/${studentId}/documents`} successMessage="Document saved" onSuccess={onDone} transform={(j) => ({ kind: j.kind, fileUrl: j.fileUrl, fileName: fileName || "document" })}>
      <Field label="Type"><Select name="kind" defaultValue="aadhaar"><option value="aadhaar">Aadhaar / ID proof</option><option value="photo_id">Photo ID</option><option value="admission_form">Admission form</option><option value="other">Other</option></Select></Field>
      <Field label="File" hint="PDF, JPG or PNG, max 5 MB. Stored privately — only staff of this library can open it.">
        <UploadField endpoint={`/api/t/${slug}/upload/student_doc`} name="fileUrl" accept="image/*,application/pdf" label="Choose file" preview={false} onUploaded={(r) => setFileName(r.fileName ?? "document")} />
      </Field>
    </ApiForm>
  );
}

export function NotifyForm({ slug, studentIds, audience = "selected", onDone }: { slug: string; studentIds?: string[]; audience?: string; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/notifications/send`} successMessage="Message queued" onSuccess={onDone} submitLabel="Send" transform={(j) => ({ ...j, studentIds, audience: j.audience ?? audience })}>
      {!studentIds && (
        <Field label="Recipients"><Select name="audience" defaultValue={audience}><option value="active">All active students</option><option value="expiring">Memberships expiring in 7 days</option><option value="dues">Students with pending dues</option></Select></Field>
      )}
      <Field label="Title" required><Input name="title" required minLength={2} maxLength={150} /></Field>
      <Field label="Message" required><Textarea name="body" required minLength={2} maxLength={1000} rows={4} /></Field>
      <div className="flex flex-wrap gap-4">
        <Checkbox name="channels[]" value="in_app" defaultChecked label="In-app" />
        <Checkbox name="channels[]" value="email" label="Email" />
        <Checkbox name="channels[]" value="sms" label="SMS" />
        <Checkbox name="channels[]" value="whatsapp" label="WhatsApp" />
      </div>
      <p className="text-xs text-muted">Students who opted out of a channel, or haven&apos;t given messaging consent for SMS/WhatsApp, are skipped automatically.</p>
    </ApiForm>
  );
}

/** Staff sets a student's portal password (hand it over in person; the student can change it in Profile). */
export function PortalPasswordForm({ slug, studentId, onDone }: { slug: string; studentId: string; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/students/${studentId}/portal-password`} successMessage="Portal password set" onSuccess={onDone} submitLabel="Set password" resetOnSuccess>
      <p className="text-sm text-muted">The student signs in at the student portal with their mobile number and this password, and is logged out of other devices. Share it in person.</p>
      <Field label="New password" hint="At least 8 characters with letters and numbers" required><Input name="newPassword" type="text" autoComplete="off" required minLength={8} maxLength={100} /></Field>
    </ApiForm>
  );
}
