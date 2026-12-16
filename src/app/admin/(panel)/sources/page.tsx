import { asc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { NEWS_CATEGORIES } from "@/server/services/news";
import { Card, CardHeader, CardBody, Field, Input, Select, PageHeader, Table, THead, Th, Tr, Td, StatusBadge, Alert, Checkbox } from "@/components/ui";
import { ActionButton, ApiForm } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function Sources() {
  await adminPage(["super_admin", "content_reviewer"]);
  const rows = await controlDb().select().from(c.newsSources).orderBy(asc(c.newsSources.name));
  return (
    <>
      <PageHeader title="News sources" description="RSS/Atom feeds and permitted APIs. No website scraping." />
      <div className="mb-4"><Alert tone="amber" title="Check each publisher's terms">Only enable feeds whose terms permit your use (headline + short excerpt + link back). Government sources such as PIB are enabled by default; commercial publishers are added disabled until you confirm their terms.</Alert></div>
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2"><Table><THead><tr><Th>Source</Th><Th>Category</Th><Th>Last fetch</Th><Th>Status</Th><Th /></tr></THead><tbody>
          {rows.map((s) => <Tr key={s.id}><Td><p className="font-medium">{s.name}</p><p className="max-w-xs truncate text-xs text-muted">{s.url}</p>{s.lastError && <p className="text-xs text-red-600">{s.lastError}</p>}</Td><Td>{NEWS_CATEGORIES[s.category as keyof typeof NEWS_CATEGORIES]} · {s.language}</Td><Td>{fmtDateTime(s.lastFetchedAt)}</Td><Td><StatusBadge status={s.isActive ? "active" : "inactive"} /></Td>
            <Td className="space-x-1 whitespace-nowrap"><ActionButton url={`/api/admin/sources/${s.id}`} method="PATCH" body={{ isActive: !s.isActive }}>{s.isActive ? "Disable" : "Enable"}</ActionButton><ActionButton url={`/api/admin/sources/${s.id}`} method="DELETE" confirm="Delete source?" variant="ghost">Delete</ActionButton></Td></Tr>)}
        </tbody></Table></Card>
        <Card><CardHeader title="Add source" /><CardBody>
          <ApiForm action="/api/admin/sources" successMessage="Source added" resetOnSuccess submitLabel="Add">
            <Field label="Name"><Input name="name" required /></Field>
            <Field label="Feed URL"><Input name="url" type="url" required /></Field>
            <Field label="Category"><Select name="category">{Object.entries(NEWS_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
            <Field label="Language"><Select name="language"><option value="en">English</option><option value="hi">Hindi</option></Select></Field>
            <Checkbox name="isActive" defaultChecked label="Active (I confirm the terms permit this use)" />
          </ApiForm></CardBody></Card>
      </div>
    </>
  );
}
