import { asc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { Card, CardHeader, CardBody, Field, Input, Select, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge } from "@/components/ui";
import { ActionButton, ApiForm } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function Admins() {
  const me = await adminPage(["super_admin"]);
  const rows = await controlDb().select({ id: c.platformAdmins.id, name: c.platformAdmins.name, email: c.platformAdmins.email, role: c.platformAdmins.role, isActive: c.platformAdmins.isActive, lastLoginAt: c.platformAdmins.lastLoginAt }).from(c.platformAdmins).orderBy(asc(c.platformAdmins.createdAt));
  return (
    <>
      <PageHeader title="Platform admin users" description="Roles: Super Admin (everything), Support (tickets & owner-approved support access), Content Reviewer (news & quizzes)." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><Table><THead><tr><Th>Name</Th><Th>Role</Th><Th>Last login</Th><Th>Status</Th><Th /></tr></THead><tbody>
          {rows.map((a) => <Tr key={a.id}><Td>{a.name}<p className="text-xs text-muted">{a.email}</p></Td><Td><Badge>{a.role}</Badge></Td><Td>{fmtDateTime(a.lastLoginAt)}</Td><Td><StatusBadge status={a.isActive ? "active" : "inactive"} /></Td>
            <Td>{a.id !== me.id && <ActionButton url={`/api/admin/admins/${a.id}`} method="PATCH" body={{ isActive: !a.isActive }}>{a.isActive ? "Deactivate" : "Activate"}</ActionButton>}</Td></Tr>)}
        </tbody></Table></Card>
        <Card><CardHeader title="Add admin" /><CardBody>
          <ApiForm action="/api/admin/admins" successMessage="Admin created" resetOnSuccess submitLabel="Create">
            <Field label="Name"><Input name="name" required /></Field>
            <Field label="Email"><Input name="email" type="email" required /></Field>
            <Field label="Role"><Select name="role"><option value="support">Support</option><option value="content_reviewer">Content reviewer</option><option value="super_admin">Super admin</option></Select></Field>
            <Field label="Initial password"><Input name="password" type="password" required minLength={8} /></Field>
          </ApiForm></CardBody></Card>
      </div>
    </>
  );
}
