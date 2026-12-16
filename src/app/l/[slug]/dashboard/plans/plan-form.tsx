"use client";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";

type Plan = { id: string; name: string; description: string | null; durationDays: number; fee: string; admissionFee: string; securityDeposit: string; dailyHours: string | null; entryStart: string | null; entryEnd: string | null; seatCategory: string; seatMode: string; shift: string; isRenewable: boolean; isActive: boolean; sortOrder: number };

export function PlanForm({ slug, plan, onDone }: { slug: string; plan?: Plan; onDone?: () => void }) {
  return (
    <ApiForm action={plan ? `/api/t/${slug}/plans/${plan.id}` : `/api/t/${slug}/plans`} method={plan ? "PATCH" : "POST"} successMessage="Plan saved" onSuccess={onDone}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Plan name" required className="sm:col-span-2"><Input name="name" required defaultValue={plan?.name} placeholder="e.g. Monthly – AC – Morning" /></Field>
        <Field label="Duration (days)" required><Input name="durationDays" type="number" data-type="number" min={1} required defaultValue={plan?.durationDays ?? 30} /></Field>
        <Field label="Fee (₹)" required><Input name="fee" type="number" data-type="number" min={0} step="0.01" required defaultValue={plan ? Number(plan.fee) : undefined} /></Field>
        <Field label="Admission fee (₹)" hint="Charged once, on first admission"><Input name="admissionFee" type="number" data-type="number" min={0} step="0.01" defaultValue={plan ? Number(plan.admissionFee) : 0} /></Field>
        <Field label="Security deposit (₹)"><Input name="securityDeposit" type="number" data-type="number" min={0} step="0.01" defaultValue={plan ? Number(plan.securityDeposit) : 0} /></Field>
        <Field label="Daily hours" hint="Blank = unlimited (full day)"><Input name="dailyHours" type="number" data-type="number" min={0.5} max={24} step="0.5" defaultValue={plan?.dailyHours ? Number(plan.dailyHours) : ""} /></Field>
        <Field label="Shift"><Select name="shift" defaultValue={plan?.shift ?? "full"}><option value="full">Full day</option><option value="morning">Morning</option><option value="evening">Evening</option><option value="night">Night</option><option value="custom">Custom</option></Select></Field>
        <Field label="Entry allowed from" hint="Optional time window"><Input name="entryStart" type="time" defaultValue={plan?.entryStart ?? ""} /></Field>
        <Field label="Entry allowed until"><Input name="entryEnd" type="time" defaultValue={plan?.entryEnd ?? ""} /></Field>
        <Field label="Seat category"><Select name="seatCategory" defaultValue={plan?.seatCategory ?? "any"}><option value="any">Any</option><option value="ac">AC</option><option value="non_ac">Non-AC</option></Select></Field>
        <Field label="Seat mode"><Select name="seatMode" defaultValue={plan?.seatMode ?? "flexible"}><option value="flexible">Flexible (any free seat)</option><option value="fixed">Fixed (reserved seat)</option></Select></Field>
        <Field label="Display order"><Input name="sortOrder" type="number" data-type="number" defaultValue={plan?.sortOrder ?? 0} /></Field>
        <Field label="Description" className="sm:col-span-2"><Textarea name="description" rows={2} defaultValue={plan?.description ?? ""} /></Field>
        <Checkbox name="isRenewable" defaultChecked={plan?.isRenewable ?? true} label="Renewable" />
        <Checkbox name="isActive" defaultChecked={plan?.isActive ?? true} label="Active (available for new admissions)" />
      </div>
    </ApiForm>
  );
}
