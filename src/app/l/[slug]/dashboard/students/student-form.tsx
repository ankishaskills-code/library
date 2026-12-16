"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, CardBody, CardHeader, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { api, formToJson, toast, UploadField } from "@/components/ui/client";
import { inr } from "@/lib/format";

export type PlanOpt = { id: string; name: string; fee: string; admissionFee: string; securityDeposit: string; durationDays: number; seatCategory: string; seatMode: string; shift: string; isActive: boolean };
type Seat = { id: string; code: string; category: string; floor: string };
type StudentValues = Partial<Record<string, string | null>> & { photoDisplayUrl?: string | null };

/** Plan + start date + seat + discount. Field names are prefixed `m_` and gathered by the parent form. */
export function MembershipFields({ slug, plans, seatsEnabled, defaultPlanId, isFirst = true, today }: { slug: string; plans: PlanOpt[]; seatsEnabled: boolean; defaultPlanId?: string; isFirst?: boolean; today: string }) {
  const active = plans.filter((p) => p.isActive);
  const [planId, setPlanId] = useState(defaultPlanId && active.some((p) => p.id === defaultPlanId) ? defaultPlanId : active[0]?.id ?? "");
  const [start, setStart] = useState(today);
  const [discount, setDiscount] = useState(0);
  const [seats, setSeats] = useState<Seat[] | null>(null);
  const plan = active.find((p) => p.id === planId);
  useEffect(() => {
    if (!seatsEnabled || !plan) return;
    setSeats(null);
    const end = new Date(Date.parse(`${start}T00:00:00Z`) + (plan.durationDays - 1) * 864e5).toISOString().slice(0, 10);
    api<Seat[]>(`/api/t/${slug}/seats/free?${new URLSearchParams({ category: plan.seatCategory, shift: plan.shift, start, end })}`).then(setSeats).catch(() => setSeats([]));
  }, [slug, seatsEnabled, plan, start]);
  const total = useMemo(() => plan ? Number(plan.fee) - discount + (isFirst ? Number(plan.admissionFee) + Number(plan.securityDeposit) : 0) : 0, [plan, discount, isFirst]);
  if (!active.length) return <p className="text-sm text-muted">No active membership plans. Create one under Plans first.</p>;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Membership plan" required className="sm:col-span-2">
        <Select name="m_planId" value={planId} onChange={(e) => setPlanId(e.target.value)}>
          {active.map((p) => <option key={p.id} value={p.id}>{p.name} — {inr(p.fee)} / {p.durationDays} day{p.durationDays > 1 ? "s" : ""}</option>)}
        </Select>
      </Field>
      <Field label="Start date" required><Input type="date" name="m_startDate" value={start} min={today} onChange={(e) => setStart(e.target.value || today)} /></Field>
      <Field label="Discount (₹)"><Input type="number" name="m_discount" data-type="number" min={0} max={plan ? Number(plan.fee) : undefined} value={discount} onChange={(e) => setDiscount(Number(e.target.value) || 0)} /></Field>
      {seatsEnabled && (
        <Field label="Seat" hint={plan?.seatMode === "fixed" ? "This plan uses a fixed seat" : "Optional for flexible plans"} className="sm:col-span-2">
          <Select name="m_seatId" defaultValue="" disabled={seats === null}>
            <option value="">{seats === null ? "Loading free seats…" : seats.length ? "No seat / assign later" : "No free seat for these dates"}</option>
            {seats?.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.floor} · {s.category === "ac" ? "AC" : "Non-AC"}</option>)}
          </Select>
        </Field>
      )}
      {isFirst && plan && (Number(plan.admissionFee) > 0 || Number(plan.securityDeposit) > 0) && (
        <div className="flex flex-wrap gap-4 sm:col-span-2">
          {Number(plan.admissionFee) > 0 && <Checkbox name="m_chargeAdmission" defaultChecked label={`Admission fee ${inr(plan.admissionFee)}`} />}
          {Number(plan.securityDeposit) > 0 && <Checkbox name="m_chargeDeposit" defaultChecked label={`Security deposit ${inr(plan.securityDeposit)}`} />}
        </div>
      )}
      <Checkbox name="m_autoRenew" label="Auto-renew on expiry (creates the next membership & charge)" />
      {plan && <p className="text-sm sm:col-span-2">Amount payable: <b>{inr(Math.max(total, 0))}</b></p>}
    </div>
  );
}

export function membershipFromJson(j: Record<string, unknown>) {
  if (!j.m_planId) return undefined;
  return {
    planId: j.m_planId, startDate: j.m_startDate || undefined, seatId: j.m_seatId || null, discount: Number(j.m_discount ?? 0),
    chargeAdmission: j.m_chargeAdmission !== false, chargeDeposit: j.m_chargeDeposit !== false, autoRenew: Boolean(j.m_autoRenew),
  };
}

export function StudentForm({ slug, plans, seatsEnabled, today, student, canCollect }: { slug: string; plans: PlanOpt[]; seatsEnabled: boolean; today: string; student?: StudentValues & { id: string }; canCollect?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [withPlan, setWithPlan] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const v = (k: string) => student?.[k] ?? "";
  return (
    <form className="space-y-6" onSubmit={async (e) => {
      e.preventDefault();
      setError(null); setLoading(true);
      const j = formToJson(e.currentTarget);
      const body: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(j)) if (!k.startsWith("m_") && !k.startsWith("pay_")) body[k] = val;
      try {
        if (student) {
          await api(`/api/t/${slug}/students/${student.id}`, { method: "PATCH", body });
          toast.success("Student updated");
          router.push(`/l/${slug}/dashboard/students/${student.id}`);
          router.refresh();
          return;
        }
        if (withPlan) body.membership = membershipFromJson(j);
        const out = await api<{ id: string; studentCode: string }>(`/api/t/${slug}/students`, { body });
        const amt = Number(j.pay_amount ?? 0);
        if (amt > 0) {
          try { await api(`/api/t/${slug}/payments`, { body: { studentId: out.id, amount: amt, mode: j.pay_mode, reference: j.pay_reference || null } }); }
          catch (err) { toast.error(`Student enrolled, but payment failed: ${err instanceof Error ? err.message : ""}`); }
        }
        toast.success(`Enrolled as ${out.studentCode}`);
        router.push(`/l/${slug}/dashboard/students/${out.id}`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed"; setError(msg); toast.error(msg);
      } finally { setLoading(false); }
    }}>
      <Card>
        <CardHeader title="Personal details" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Photo" className="sm:col-span-2"><UploadField endpoint={`/api/t/${slug}/upload/student_photo`} name="photoUrl" defaultValue={student?.photoUrl ?? null} defaultDisplayUrl={student?.photoDisplayUrl} /></Field>
          <Field label="Full name" required><Input name="fullName" required minLength={2} defaultValue={v("fullName")} /></Field>
          <Field label="Mobile" required><Input name="mobile" required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} defaultValue={v("mobile")} /></Field>
          <Field label="WhatsApp" hint="Leave blank if same as mobile"><Input name="whatsapp" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} defaultValue={v("whatsapp")} /></Field>
          <Field label="Email"><Input name="email" type="email" defaultValue={v("email")} /></Field>
          <Field label="Date of birth"><Input name="dob" type="date" max={today} defaultValue={v("dob")} /></Field>
          <Field label="Gender"><Select name="gender" defaultValue={v("gender") ?? ""}><option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></Select></Field>
          <Field label="Address" className="sm:col-span-2"><Input name="address" defaultValue={v("address")} /></Field>
          <Field label="City"><Input name="city" defaultValue={v("city")} /></Field>
          <Field label="Enrollment date"><Input name="enrollmentDate" type="date" max={today} defaultValue={v("enrollmentDate") || today} /></Field>
          <Field label="Guardian name"><Input name="guardianName" defaultValue={v("guardianName")} /></Field>
          <Field label="Guardian mobile"><Input name="guardianMobile" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} defaultValue={v("guardianMobile")} /></Field>
          <Field label="Emergency contact"><Input name="emergencyContact" defaultValue={v("emergencyContact")} /></Field>
          <Field label="Notes" className="sm:col-span-2"><Textarea name="notes" rows={2} defaultValue={v("notes")} /></Field>
          {!student && <div className="sm:col-span-2"><Checkbox name="messagingConsent" label="Student agrees to receive SMS / WhatsApp / email updates from the library" /></div>}
        </CardBody>
      </Card>
      {!student && (
        <Card>
          <CardHeader title="Membership" action={<Checkbox checked={withPlan} onChange={(e) => setWithPlan(e.target.checked)} label="Assign plan now" />} />
          {withPlan && <CardBody><MembershipFields slug={slug} plans={plans} seatsEnabled={seatsEnabled} today={today} /></CardBody>}
        </Card>
      )}
      {!student && withPlan && canCollect && (
        <Card>
          <CardHeader title="Collect payment now" description="Optional. Partial or advance amounts are allowed; the balance stays as due." />
          <CardBody className="grid gap-4 sm:grid-cols-3">
            <Field label="Amount (₹)"><Input name="pay_amount" type="number" data-type="number" min={0} step="1" placeholder="0" /></Field>
            <Field label="Mode"><Select name="pay_mode" defaultValue="cash"><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank_transfer">Bank transfer</option><option value="card">Card</option></Select></Field>
            <Field label="Reference / UTR"><Input name="pay_reference" /></Field>
          </CardBody>
        </Card>
      )}
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{error}</p>}
      <Button type="submit" loading={loading} size="lg">{student ? "Save changes" : "Enrol student"}</Button>
    </form>
  );
}
