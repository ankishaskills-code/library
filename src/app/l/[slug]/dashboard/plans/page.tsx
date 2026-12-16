import { sql } from "drizzle-orm";
import { Plus, Layers } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { listPlans } from "@/server/services/plans";
import { Card, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState } from "@/components/ui";
import { ModalButton } from "@/components/ui/client";
import { inr, titleCase } from "@/lib/format";
import { PlanForm } from "./plan-form";

export const dynamic = "force-dynamic";

export default async function Plans({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug, ["plans.manage", "memberships.manage", "students.manage"]);
  const plans = await listPlans(s);
  const counts = (await s.db.execute<{ plan_id: string; n: number }>(sql`select plan_id, count(*)::int n from memberships where status = 'active' group by plan_id`)).rows;
  const active = Object.fromEntries(counts.map((c) => [c.plan_id, c.n]));
  const can = s.permissions.has("plans.manage");
  return (
    <>
      <PageHeader title="Membership plans" description={`${plans.filter((p) => p.isActive).length} active of ${s.sub.limits.maxMembershipPlans} allowed by your subscription`}
        actions={can && <ModalButton label="New plan" title="New membership plan" icon={<Plus className="h-4 w-4" />} wide><PlanForm slug={slug} /></ModalButton>} />
      <Card>
        {plans.length === 0 ? <EmptyState icon={Layers} title="No plans" /> : (
          <Table><THead><tr><Th>Plan</Th><Th>Duration</Th><Th>Fee</Th><Th>One-time</Th><Th>Rules</Th><Th>Members</Th><Th>Status</Th>{can && <Th />}</tr></THead><tbody>
            {plans.map((p) => (
              <Tr key={p.id}>
                <Td className="font-medium">{p.name}{p.description && <p className="max-w-xs truncate text-xs font-normal text-muted">{p.description}</p>}</Td>
                <Td>{p.durationDays} day{p.durationDays > 1 ? "s" : ""}</Td>
                <Td className="font-medium">{inr(p.fee)}</Td>
                <Td className="text-xs">{Number(p.admissionFee) > 0 && <p>Admission {inr(p.admissionFee)}</p>}{Number(p.securityDeposit) > 0 && <p>Deposit {inr(p.securityDeposit)}</p>}{!Number(p.admissionFee) && !Number(p.securityDeposit) && "—"}</Td>
                <Td className="space-x-1 space-y-1">
                  <Badge>{titleCase(p.shift)}</Badge>{p.dailyHours && <Badge tone="blue">{Number(p.dailyHours)} h/day</Badge>}
                  {p.seatCategory !== "any" && <Badge tone="violet">{p.seatCategory === "ac" ? "AC" : "Non-AC"}</Badge>}{p.seatMode === "fixed" && <Badge tone="brand">Fixed seat</Badge>}
                  {p.entryStart && <Badge>{p.entryStart}–{p.entryEnd}</Badge>}
                </Td>
                <Td>{active[p.id] ?? 0}</Td>
                <Td><StatusBadge status={p.isActive ? "active" : "inactive"} /></Td>
                {can && <Td><ModalButton size="sm" variant="ghost" label="Edit" title={`Edit · ${p.name}`} wide><PlanForm slug={slug} plan={p} /></ModalButton></Td>}
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
      <p className="mt-3 text-xs text-muted">Changing a plan&apos;s fee affects new admissions and renewals only; existing memberships keep the fee they were sold at.</p>
    </>
  );
}
