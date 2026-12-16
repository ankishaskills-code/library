import Link from "next/link";
import { asc, eq, inArray } from "drizzle-orm";
import { CheckCircle2, Send } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Card, PageHeader, Table, THead, Th, Tr, Td, Badge, EmptyState, Tabs } from "@/components/ui";
import { ModalButton } from "@/components/ui/client";
import { fmtDate, inr } from "@/lib/format";
import { today } from "@/lib/time";
import { NotifyForm } from "../../forms";

export const dynamic = "force-dynamic";

export default async function Dues({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const { tab = "overdue" } = await searchParams;
  const s = await staffPage(slug, ["fees.view", "fees.collect"]);
  const d = today();
  const rows = await s.db.select({ c: t.charges, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode, mobile: t.students.mobile } })
    .from(t.charges).innerJoin(t.students, eq(t.students.id, t.charges.studentId)).where(inArray(t.charges.status, ["unpaid", "partial"])).orderBy(asc(t.charges.dueDate)).limit(1000);
  const list = rows.filter((r) => (tab === "overdue" ? r.c.dueDate < d : r.c.dueDate >= d));
  // group per student
  const byStudent = new Map<string, { student: (typeof rows)[number]["student"]; total: number; oldest: string; items: string[] }>();
  for (const r of list) {
    const o = Number(r.c.amount) - Number(r.c.discount) - Number(r.c.paidAmount);
    const g = byStudent.get(r.student.id) ?? { student: r.student, total: 0, oldest: r.c.dueDate, items: [] };
    g.total += o; g.items.push(`${r.c.description} (${inr(o)})`);
    byStudent.set(r.student.id, g);
  }
  const groups = [...byStudent.values()].sort((a, b) => b.total - a.total);
  const b = `/l/${slug}/dashboard`;
  return (
    <>
      <PageHeader title="Pending fees" back={`${b}/fees`} actions={s.permissions.has("notifications.manage") && (
        <ModalButton label="Remind all" title="Send fee reminder" icon={<Send className="h-4 w-4" />}><NotifyForm slug={slug} audience="dues" /></ModalButton>)} />
      <Tabs active={tab} tabs={[{ key: "overdue", label: "Overdue", href: "?tab=overdue" }, { key: "upcoming", label: "Upcoming", href: "?tab=upcoming" }]} />
      <Card>
        {groups.length === 0 ? <EmptyState icon={CheckCircle2} title={tab === "overdue" ? "No overdue fees 🎉" : "No upcoming dues"} /> : (
          <Table><THead><tr><Th>Student</Th><Th>Mobile</Th><Th>Items</Th><Th>{tab === "overdue" ? "Oldest due" : "Next due"}</Th><Th>Outstanding</Th></tr></THead><tbody>
            {groups.map((g) => (
              <Tr key={g.student.id}>
                <Td><Link href={`${b}/students/${g.student.id}?tab=fees`} className="font-medium hover:text-brand">{g.student.fullName}</Link><p className="text-xs text-muted">{g.student.studentCode}</p></Td>
                <Td><a href={`tel:${g.student.mobile}`}>{g.student.mobile}</a></Td>
                <Td className="max-w-sm text-xs text-muted">{g.items.join(", ")}</Td>
                <Td>{fmtDate(g.oldest)}{tab === "overdue" && <p className="text-xs text-red-600">{Math.round((Date.parse(d) - Date.parse(g.oldest)) / 864e5)} days late</p>}</Td>
                <Td><Badge tone={tab === "overdue" ? "red" : "amber"}>{inr(g.total)}</Badge></Td>
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
    </>
  );
}
