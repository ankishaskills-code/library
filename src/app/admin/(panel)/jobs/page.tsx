import { desc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { providerStatus } from "@/server/adapters/messaging";
import { Card, CardHeader, CardBody, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Badge } from "@/components/ui";
import { ActionButton } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
const JOBS = [["membership-daily", "Expiries, auto-renewals, reminders, late fees, birthdays"], ["attendance-close", "Auto-close sessions after closing time"], ["tenant-stats", "Refresh aggregate tenant stats"], ["subscriptions", "SaaS subscription expiry & reminders"], ["news-collect", "Fetch news feeds + AI enrichment"], ["quiz-daily", "Generate today's quiz draft"], ["quiz-weekly", "Weekly revision test (Sundays)"], ["cleanup", "Purge expired sessions & OTPs"], ["backup", "pg_dump of every database"]];
export default async function Jobs() {
  await adminPage(["super_admin"]);
  const runs = await controlDb().select().from(c.jobRuns).orderBy(desc(c.jobRuns.startedAt)).limit(40);
  const prov = providerStatus();
  return (
    <>
      <PageHeader title="Jobs & integrations" description="Jobs run automatically in the worker process. You can also trigger them here." />
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><CardHeader title="Scheduled jobs" />
          <Table><tbody>{JOBS.map(([k, d]) => <Tr key={k}><Td><p className="font-medium">{k}</p><p className="text-xs text-muted">{d}</p></Td><Td className="text-right"><ActionButton url={`/api/admin/jobs/${k}`} successMessage={`${k} finished`}>Run now</ActionButton></Td></Tr>)}</tbody></Table></Card>
        <Card><CardHeader title="Integration status" description="Configured via environment variables" /><CardBody className="space-y-2 text-sm">
          {Object.entries(prov).map(([k, v]) => <p key={k} className="flex justify-between"><span className="capitalize">{k}</span><Badge tone={/none|not configured/.test(String(v)) ? "red" : /console/.test(String(v)) ? "amber" : "green"}>{String(v)}</Badge></p>)}
          <p className="pt-2 text-xs text-muted">&quot;console&quot; means messages are printed to the server log (development). See docs/INTEGRATIONS.md.</p>
        </CardBody></Card>
      </div>
      <Card className="mt-6"><CardHeader title="Recent runs" />
        <Table><THead><tr><Th>Job</Th><Th>Started</Th><Th>Duration</Th><Th>Status</Th><Th>Details</Th></tr></THead><tbody>
          {runs.map((r) => <Tr key={r.id}><Td>{r.job}</Td><Td>{fmtDateTime(r.startedAt)}</Td><Td>{r.finishedAt ? `${Math.round((r.finishedAt.getTime() - r.startedAt.getTime()) / 100) / 10}s` : "—"}</Td><Td><StatusBadge status={r.status} /></Td><Td className="max-w-md truncate font-mono text-xs text-muted">{JSON.stringify(r.details)?.slice(0, 160)}</Td></Tr>)}
        </tbody></Table></Card>
    </>
  );
}
