import { desc, eq } from "drizzle-orm";
import { LifeBuoy } from "lucide-react";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { Card, PageHeader, StatusBadge, EmptyState, Field, Select, Textarea, Badge } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function Tickets() {
  await adminPage(["super_admin", "support"]);
  const rows = await controlDb().select({ tk: c.supportTickets, t: c.tenants }).from(c.supportTickets).innerJoin(c.tenants, eq(c.tenants.id, c.supportTickets.tenantId)).orderBy(desc(c.supportTickets.updatedAt)).limit(100);
  return (
    <>
      <PageHeader title="Support tickets" description="Raised by library owners from their dashboard." />
      {rows.length === 0 ? <Card><EmptyState icon={LifeBuoy} title="No tickets" /></Card> : <div className="space-y-4">
        {rows.map(({ tk, t }) => (
          <Card key={tk.id} className="p-5">
            <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold">{tk.subject}</h3><StatusBadge status={tk.status} /><Badge>{tk.priority}</Badge><span className="text-sm text-muted">· {t.name} ({t.libraryCode})</span></div>
            <div className="mt-3 space-y-2">{tk.messages.map((m, i) => <div key={i} className={`rounded-lg p-3 text-sm ${m.by === "platform" ? "ml-8 bg-brand-soft" : "mr-8 bg-surface-2"}`}><p className="text-xs text-muted">{m.name} · {fmtDateTime(m.at)}</p><p className="whitespace-pre-wrap">{m.body}</p></div>)}</div>
            <ApiForm action={`/api/admin/tickets/${tk.id}/reply`} submitLabel="Send reply" successMessage="Reply sent" className="mt-3" resetOnSuccess>
              <Textarea name="body" required className="min-h-16" placeholder="Reply…" />
              <Field label="Set status"><Select name="status" defaultValue={tk.status === "open" ? "in_progress" : tk.status} className="w-48"><option value="open">Open</option><option value="in_progress">In progress</option><option value="resolved">Resolved</option><option value="closed">Closed</option></Select></Field>
            </ApiForm>
          </Card>))}
      </div>}
    </>
  );
}
