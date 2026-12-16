import Link from "next/link";
import { Plus, Users, Download } from "lucide-react";
import { staffPage } from "@/server/auth/context";
import { listStudents } from "@/server/services/students";
import { privUrl } from "@/server/storage";
import { Card, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState, LinkButton, Input, Select, Button, Avatar } from "@/components/ui";
import { fmtDate, inr } from "@/lib/format";
import { today } from "@/lib/time";

export const dynamic = "force-dynamic";
const PAGE = 50;

export default async function Students({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ q?: string; status?: string; page?: string; expiring?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug, ["students.view", "students.basic"]);
  const page = Math.max(1, Number(sp.page ?? 1) || 1);
  const { rows, total } = await listStudents(s.db, { q: sp.q, status: sp.status ?? "all", expiring: sp.expiring === "1", limit: PAGE, offset: (page - 1) * PAGE });
  const b = `/l/${slug}/dashboard`;
  const full = s.permissions.has("students.view");
  const qs = (p: number) => `?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), ...(sp.expiring ? { expiring: sp.expiring } : {}), page: String(p) })}`;
  const d = today();
  return (
    <>
      <PageHeader title="Students" description={`${total} student${total === 1 ? "" : "s"}`} actions={<>
        {s.permissions.has("reports.view") && <LinkButton variant="outline" href={`/api/t/${slug}/reports/active_students?format=csv`} prefetch={false}><Download className="h-4 w-4" />Export</LinkButton>}
        {s.permissions.has("students.manage") && <LinkButton href={`${b}/students/new`}><Plus className="h-4 w-4" />New admission</LinkButton>}
      </>} />
      <Card>
        <form className="flex flex-wrap gap-2 border-b border-line p-4">
          <Input name="q" defaultValue={sp.q} placeholder="Name, mobile, email or ID" className="max-w-xs" />
          <Select name="status" defaultValue={sp.status ?? "all"} className="w-40">
            <option value="all">All statuses</option><option value="active">Active</option><option value="pending">Pending approval</option><option value="inactive">Inactive</option><option value="left">Left</option>
          </Select>
          <Select name="expiring" defaultValue={sp.expiring ?? ""} className="w-48"><option value="">Any expiry</option><option value="1">Expiring in 7 days</option></Select>
          <Button variant="outline">Filter</Button>
        </form>
        {rows.length === 0 ? <EmptyState icon={Users} title={sp.q ? "No students match your search" : "No students yet"} description={sp.q ? undefined : "Enrol your first student to generate their QR ID card."}
          action={!sp.q && s.permissions.has("students.manage") ? <LinkButton href={`${b}/students/new`}>New admission</LinkButton> : undefined} /> : (
          <Table><THead><tr><Th>Student</Th><Th>Mobile</Th><Th>Plan</Th><Th>Valid till</Th>{full && <Th>Dues</Th>}<Th>Status</Th></tr></THead><tbody>
            {rows.map((r) => {
              const expired = r.endDate && r.endDate < d;
              return (
                <Tr key={r.student.id}>
                  <Td><Link href={`${b}/students/${r.student.id}`} className="flex items-center gap-3 hover:text-brand">
                    <Avatar src={privUrl(slug, r.student.photoUrl)} name={r.student.fullName} size={36} />
                    <span><span className="font-medium">{r.student.fullName}</span><span className="block text-xs text-muted">{r.student.studentCode}</span></span>
                  </Link></Td>
                  <Td>{full ? r.student.mobile : `••••••${r.student.mobile.slice(-4)}`}</Td>
                  <Td className="text-sm">{r.planName ?? <span className="text-muted">No plan</span>}</Td>
                  <Td>{r.endDate ? <span className={expired ? "text-red-600" : ""}>{fmtDate(r.endDate)}</span> : "—"}</Td>
                  {full && <Td>{r.due > 0 ? <Badge tone="red">{inr(r.due)}</Badge> : <span className="text-muted">—</span>}</Td>}
                  <Td><StatusBadge status={expired && r.student.status === "active" ? "expired" : r.student.status} /></Td>
                </Tr>
              );
            })}
          </tbody></Table>)}
        {total > PAGE && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
            <span className="text-muted">Page {page} of {Math.ceil(total / PAGE)}</span>
            <div className="flex gap-2">
              {page > 1 && <LinkButton variant="outline" size="sm" href={qs(page - 1)}>Previous</LinkButton>}
              {page * PAGE < total && <LinkButton variant="outline" size="sm" href={qs(page + 1)}>Next</LinkButton>}
            </div>
          </div>
        )}
      </Card>
    </>
  );
}
