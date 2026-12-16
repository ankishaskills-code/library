"use client";
import { Checkbox, Field, Input, Select } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";
import { PERMISSIONS } from "@/lib/permissions";

type Role = { id: string; name: string; key: string; permissions: string[]; isSystem: boolean };
type Staff = { id: string; name: string; mobile: string; email: string | null; roleId: string; isActive: boolean; isOwner: boolean };

export function StaffForm({ slug, roles, staff, onDone }: { slug: string; roles: Role[]; staff?: Staff; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/staff${staff ? `/${staff.id}` : ""}`} method={staff ? "PATCH" : "POST"} onSuccess={onDone} successMessage="Staff saved"
      transform={(j) => { if (staff && !j.password) delete j.password; return j; }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required><Input name="name" required defaultValue={staff?.name} /></Field>
        <Field label="Mobile (login ID)" required><Input name="mobile" required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} defaultValue={staff?.mobile} /></Field>
        <Field label="Email"><Input name="email" type="email" defaultValue={staff?.email ?? ""} /></Field>
        <Field label="Role" required><Select name="roleId" defaultValue={staff?.roleId} disabled={staff?.isOwner}>{roles.filter((r) => r.key !== "owner" || staff?.isOwner).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</Select></Field>
        <Field label={staff ? "Reset password" : "Initial password"} required={!staff} hint="Min 8 chars with letters & numbers. Share it securely; they can change it after login." className="sm:col-span-2"><Input name="password" type="password" autoComplete="new-password" required={!staff} minLength={8} /></Field>
        {!staff?.isOwner && <Checkbox name="isActive" defaultChecked={staff?.isActive ?? true} label="Active (can log in)" />}
      </div>
    </ApiForm>
  );
}

export function RoleForm({ slug, role, onDone }: { slug: string; role?: Role; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/roles${role ? `/${role.id}` : ""}`} method={role ? "PATCH" : "POST"} onSuccess={onDone} successMessage="Role saved">
      <Field label="Role name" required><Input name="name" required defaultValue={role?.name} /></Field>
      <div className="grid gap-2 sm:grid-cols-2">
        {Object.entries(PERMISSIONS).map(([k, label]) => <Checkbox key={k} name="permissions[]" value={k} defaultChecked={role?.permissions.includes(k)} label={<span>{label}<span className="block text-[11px] text-muted">{k}</span></span>} />)}
      </div>
      <p className="text-xs text-muted">Permissions are enforced on the server for every request; hiding a menu item alone never grants or removes access.</p>
    </ApiForm>
  );
}
