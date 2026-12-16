import { desc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { Card, CardHeader, CardBody, Field, Input, Select, Textarea, PageHeader, Badge, StatusBadge } from "@/components/ui";
import { ActionButton, ApiForm } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function Announcements() {
  await adminPage(["super_admin"]);
  const rows = await controlDb().select().from(c.platformAnnouncements).orderBy(desc(c.platformAnnouncements.createdAt));
  return (
    <>
      <PageHeader title="Announcements" description="Shown as a banner on every library dashboard while active." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card><CardHeader title="New announcement" /><CardBody>
          <ApiForm action="/api/admin/announcements" successMessage="Published" resetOnSuccess submitLabel="Publish">
            <Field label="Title"><Input name="title" required /></Field>
            <Field label="Message"><Textarea name="body" required /></Field>
            <Field label="Level"><Select name="level"><option value="info">Info</option><option value="warning">Warning</option><option value="critical">Critical</option></Select></Field>
          </ApiForm></CardBody></Card>
        <div className="space-y-3 lg:col-span-2">{rows.map((a) => (
          <Card key={a.id} className="flex items-start justify-between gap-4 p-4">
            <div><p className="font-medium">{a.title} <Badge tone={a.level === "critical" ? "red" : a.level === "warning" ? "amber" : "blue"}>{a.level}</Badge> <StatusBadge status={a.isActive ? "active" : "inactive"} /></p><p className="mt-1 text-sm text-muted">{a.body}</p><p className="mt-1 text-xs text-muted">{fmtDateTime(a.createdAt)}</p></div>
            <ActionButton url={`/api/admin/announcements/${a.id}`} method="PATCH" body={{ isActive: !a.isActive }}>{a.isActive ? "Deactivate" : "Activate"}</ActionButton>
          </Card>))}</div>
      </div>
    </>
  );
}
