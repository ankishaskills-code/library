import { asc } from "drizzle-orm";
import { Plus, ShieldCheck, Users } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { listStaff } from "@/server/services/staff";
import { Card, CardHeader, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState, Alert } from "@/components/ui";
import { ActionButton, ModalButton } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";
import { StaffForm, RoleForm } from "./staff-forms";

export const dynamic = "force-dynamic";

export default async function StaffPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug, "staff.manage");
  const [rows, roles] = await Promise.all([listStaff(s), s.db.select().from(t.roles).orderBy(asc(t.roles.createdAt))]);
  const enabled = hasFeature(s, "staff_roles");
  const count = rows.filter((r) => r.staff.isActive && !r.staff.isOwner).length;
  const roleUse = Object.fromEntries(roles.map((r) => [r.id, rows.filter((x) => x.staff.roleId === r.id).length]));
  return (
    <>
      <PageHeader title="Staff & roles" description={`${count} of ${s.sub.limits.maxStaff} staff accounts used`} actions={enabled && <ModalButton label="Add staff" title="Add staff member" icon={<Plus className="h-4 w-4" />} wide><StaffForm slug={slug} roles={roles} /></ModalButton>} />
      {!enabled && <div className="mb-4"><Alert tone="amber">Staff accounts need a plan with Staff Roles. Upgrade under Subscription.</Alert></div>}
      <Card className="mb-6">
        <CardHeader title="Staff" />
        {rows.length === 0 ? <EmptyState icon={Users} title="No staff" /> : (
          <Table><THead><tr><Th>Name</Th><Th>Mobile</Th><Th>Role</Th><Th>Last login</Th><Th>Status</Th><Th /></tr></THead><tbody>
            {rows.map(({ staff: x, role }) => (
              <Tr key={x.id}>
                <Td className="font-medium">{x.name}{x.isOwner && <Badge tone="brand" className="ml-2">Owner</Badge>}<p className="text-xs font-normal text-muted">{x.email}</p></Td>
                <Td>{x.mobile}</Td><Td>{role.name}</Td><Td>{fmtDateTime(x.lastLoginAt)}</Td>
                <Td><StatusBadge status={x.isActive ? "active" : "inactive"} /></Td>
                <Td><div className="flex gap-1">
                  <ModalButton size="sm" variant="ghost" label="Edit" title={`Edit · ${x.name}`} wide><StaffForm slug={slug} roles={roles} staff={x} /></ModalButton>
                  {!x.isOwner && x.id !== s.staff.id && <ActionButton variant="ghost" url={`/api/t/${slug}/staff/${x.id}`} method="PATCH" body={{ isActive: !x.isActive }} confirm={x.isActive ? "Deactivate? They will be logged out immediately." : undefined}>{x.isActive ? "Deactivate" : "Activate"}</ActionButton>}
                </div></Td>
              </Tr>
            ))}
          </tbody></Table>)}
      </Card>
      <Card>
        <CardHeader title="Roles & permissions" action={enabled && <ModalButton size="sm" variant="outline" label="New role" title="New role" wide><RoleForm slug={slug} /></ModalButton>} />
        <Table><THead><tr><Th>Role</Th><Th>Permissions</Th><Th>Staff</Th><Th /></tr></THead><tbody>
          {roles.map((r) => (
            <Tr key={r.id}>
              <Td className="font-medium"><span className="flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-brand" />{r.name}</span>{r.isSystem && <p className="text-xs font-normal text-muted">Default role</p>}</Td>
              <Td className="max-w-lg text-xs text-muted">{r.key === "owner" ? "Everything" : `${r.permissions.length} permissions: ${r.permissions.slice(0, 6).join(", ")}${r.permissions.length > 6 ? "…" : ""}`}</Td>
              <Td>{roleUse[r.id]}</Td>
              <Td>{r.key !== "owner" && enabled && <div className="flex gap-1">
                <ModalButton size="sm" variant="ghost" label="Edit" title={`Role · ${r.name}`} wide><RoleForm slug={slug} role={r} /></ModalButton>
                {!r.isSystem && roleUse[r.id] === 0 && <ActionButton variant="ghost" url={`/api/t/${slug}/roles/${r.id}`} method="DELETE" confirm="Delete role?">Delete</ActionButton>}
              </div>}</Td>
            </Tr>
          ))}
        </tbody></Table>
      </Card>
    </>
  );
}
