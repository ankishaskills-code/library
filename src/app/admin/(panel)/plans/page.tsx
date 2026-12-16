import { asc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { Card, CardHeader, CardBody, Field, Input, PageHeader, Badge, Checkbox } from "@/components/ui";
import { ApiForm, ModalButton } from "@/components/ui/client";
import { ALL_FEATURES, FEATURES } from "@/lib/features";
import { inr } from "@/lib/format";

type Plan = typeof c.subscriptionPlans.$inferSelect;
function PlanFields({ p }: { p?: Plan }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Code"><Input name="code" defaultValue={p?.code} required pattern="[a-z0-9_]{2,30}" /></Field>
        <Field label="Name"><Input name="name" defaultValue={p?.name} required /></Field>
        <Field label="Description" className="sm:col-span-2"><Input name="description" defaultValue={p?.description ?? ""} /></Field>
        {(["monthly", "quarterly", "half_yearly", "yearly"] as const).map((k) => <Field key={k} label={`Price – ${k.replace("_", " ")} (₹)`}><Input name={`prices.${k}`} type="number" data-type="number" min={0} defaultValue={p?.prices[k] ?? 0} /></Field>)}
        <Field label="Max students"><Input name="maxStudents" type="number" data-type="number" defaultValue={p?.maxStudents ?? 100} /></Field>
        <Field label="Max staff"><Input name="maxStaff" type="number" data-type="number" defaultValue={p?.maxStaff ?? 2} /></Field>
        <Field label="Max branches"><Input name="maxBranches" type="number" data-type="number" defaultValue={p?.maxBranches ?? 1} /></Field>
        <Field label="Max membership plans"><Input name="maxMembershipPlans" type="number" data-type="number" defaultValue={p?.maxMembershipPlans ?? 10} /></Field>
        <Field label="Trial days"><Input name="trialDays" type="number" data-type="number" defaultValue={p?.trialDays ?? 14} /></Field>
        <Field label="Sort order"><Input name="sortOrder" type="number" data-type="number" defaultValue={p?.sortOrder ?? 0} /></Field>
      </div>
      <div><p className="mb-2 text-sm font-medium">Features</p><div className="grid gap-2 sm:grid-cols-2">
        {ALL_FEATURES.map((f) => <Checkbox key={f} name="features[]" value={f} defaultChecked={p?.features.includes(f)} label={FEATURES[f]} />)}
      </div></div>
      <Checkbox name="isActive" defaultChecked={p?.isActive ?? true} label="Active (available for new subscriptions)" />
    </>
  );
}

export default async function Plans() {
  await adminPage(["super_admin"]);
  const plans = await controlDb().select().from(c.subscriptionPlans).orderBy(asc(c.subscriptionPlans.sortOrder));
  return (
    <>
      <PageHeader title="Subscription plans" description="Features, limits, prices and trial length are fully configurable." actions={
        <ModalButton label="New plan" title="Create plan" wide><ApiForm action="/api/admin/plans" successMessage="Plan created"><PlanFields /></ApiForm></ModalButton>} />
      <div className="grid gap-5 lg:grid-cols-3">
        {plans.map((p) => (
          <Card key={p.id}>
            <CardHeader title={<>{p.name} {!p.isActive && <Badge>inactive</Badge>}</>} description={p.description} action={
              <ModalButton label="Edit" title={`Edit ${p.name}`} variant="outline" size="sm" wide><ApiForm action={`/api/admin/plans/${p.id}`} method="PATCH" successMessage="Plan updated"><PlanFields p={p} /></ApiForm></ModalButton>} />
            <CardBody className="space-y-2 text-sm">
              <p className="text-2xl font-semibold">{inr(p.prices.monthly ?? 0)}<span className="text-sm font-normal text-muted">/mo</span></p>
              <p className="text-muted">Q {inr(p.prices.quarterly ?? 0)} · H {inr(p.prices.half_yearly ?? 0)} · Y {inr(p.prices.yearly ?? 0)}</p>
              <p>{p.maxStudents} students · {p.maxStaff} staff · {p.maxBranches} branches · {p.trialDays}-day trial</p>
              <div className="flex flex-wrap gap-1 pt-2">{p.features.map((f) => <Badge key={f} tone="brand">{FEATURES[f as keyof typeof FEATURES] ?? f}</Badge>)}</div>
            </CardBody>
          </Card>))}
      </div>
    </>
  );
}
