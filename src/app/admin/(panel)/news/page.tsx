import { and, desc, eq, gte, sql } from "drizzle-orm";
import { ExternalLink, Newspaper, Sparkles } from "lucide-react";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { NEWS_CATEGORIES } from "@/server/services/news";
import { aiEnabled } from "@/server/adapters/ai";
import { Card, PageHeader, StatusBadge, Badge, EmptyState, Alert, Field, Textarea, Select, Input, Button, Tabs } from "@/components/ui";
import { ActionButton, ApiForm, ModalButton } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export default async function NewsReview({ searchParams }: { searchParams: Promise<{ status?: string; category?: string; q?: string }> }) {
  await adminPage(["super_admin", "content_reviewer"]);
  const sp = await searchParams;
  const status = sp.status ?? "draft";
  const conds = [eq(c.newsArticles.status, status), gte(c.newsArticles.publishedAt, new Date(Date.now() - 30 * 86400e3))];
  if (sp.category) conds.push(eq(c.newsArticles.category, sp.category));
  if (sp.q) conds.push(sql`${c.newsArticles.title} ilike ${"%" + sp.q + "%"}`);
  const rows = await controlDb().select().from(c.newsArticles).where(and(...conds)).orderBy(desc(c.newsArticles.publishedAt)).limit(100);
  const [counts] = await controlDb().select({ draft: sql<number>`count(*) filter (where status='draft')::int`, approved: sql<number>`count(*) filter (where status='approved')::int`, rejected: sql<number>`count(*) filter (where status='rejected')::int` }).from(c.newsArticles);
  const qs = (s: string) => `/admin/news?status=${s}${sp.category ? `&category=${sp.category}` : ""}`;
  return (
    <>
      <PageHeader title="News review" description="Only approved items reach students. AI summaries must be checked against the original source before approval."
        actions={<><ActionButton url="/api/admin/news/collect" variant="primary" successMessage="Collection finished">Collect now</ActionButton>{aiEnabled() && <ActionButton url="/api/admin/news/enrich" successMessage="AI enrichment finished">Run AI summaries</ActionButton>}</>} />
      {!aiEnabled() && <div className="mb-4"><Alert tone="amber" title="AI provider not configured">Articles are collected with the publisher&apos;s own excerpt only. Set AI_PROVIDER (Groq / Gemini / Ollama) to enable summaries, Hindi versions and MCQs.</Alert></div>}
      <Tabs active={status} tabs={[{ key: "draft", label: `Pending review (${counts.draft})`, href: qs("draft") }, { key: "approved", label: `Approved (${counts.approved})`, href: qs("approved") }, { key: "rejected", label: `Rejected (${counts.rejected})`, href: qs("rejected") }]} />
      <form className="mb-4 flex flex-wrap gap-2"><input type="hidden" name="status" value={status} />
        <Select name="category" defaultValue={sp.category ?? ""} className="w-56"><option value="">All categories</option>{Object.entries(NEWS_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Input name="q" defaultValue={sp.q} placeholder="Search headline" className="max-w-xs" /><Button variant="outline">Filter</Button>
      </form>
      {status === "draft" && rows.length > 0 && <div className="mb-4"><ActionButton url="/api/admin/news/bulk" body={{ ids: rows.filter((r) => r.aiStatus !== "pending").map((r) => r.id), status: "approved" }} confirm={`Approve all ${rows.length} items on this page? Make sure you have reviewed them.`}>Approve all on this page</ActionButton></div>}
      {rows.length === 0 ? <Card><EmptyState icon={Newspaper} title="Nothing here" description="Run a collection or change the filter." /></Card> : <div className="space-y-4">
        {rows.map((a) => (
          <Card key={a.id} className="p-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted"><Badge tone="brand">{NEWS_CATEGORIES[a.category as keyof typeof NEWS_CATEGORIES] ?? a.category}</Badge><Badge>{a.language}</Badge><span>{a.sourceName}</span><span>· {fmtDateTime(a.publishedAt)}</span>{a.isTop && <Badge tone="amber">Top story</Badge>}<StatusBadge status={a.status} /></div>
            <h3 className="mt-2 font-semibold">{a.title}</h3>
            <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" className="mt-1 inline-flex items-center gap-1 text-xs text-brand">Original article <ExternalLink className="h-3 w-3" /></a>
            {a.sourceExcerpt && <p className="mt-2 text-sm text-muted"><b className="text-ink">Source excerpt:</b> {a.sourceExcerpt}</p>}
            {a.aiStatus === "done" && <div className="mt-3 rounded-lg border border-dashed border-violet-300 bg-violet-50/50 p-3 text-sm dark:border-violet-800 dark:bg-violet-950/30">
              <p className="mb-1 flex items-center gap-1 text-xs font-semibold text-violet-700 dark:text-violet-300"><Sparkles className="h-3.5 w-3.5" />AI-generated — verify before approving ({a.aiModel})</p>
              <p>{a.summaryEn}</p><p className="mt-1">{a.summaryHi}</p>
              {a.keyFacts?.length ? <ul className="mt-2 list-disc pl-5">{a.keyFacts.map((f, i) => <li key={i}>{f}</li>)}</ul> : null}
              {a.examNotes && <p className="mt-2 text-muted"><b>Exam note:</b> {a.examNotes}</p>}
            </div>}
            {a.aiStatus === "failed" && <p className="mt-2 text-xs text-red-600">AI failed: {a.aiError}</p>}
            {a.aiStatus === "pending" && <p className="mt-2 text-xs text-amber-600">AI summary pending…</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              {a.status !== "approved" && <ActionButton url={`/api/admin/news/${a.id}`} method="PATCH" body={{ status: "approved" }} variant="primary" successMessage="Approved">Approve</ActionButton>}
              {a.status !== "rejected" && <ActionButton url={`/api/admin/news/${a.id}`} method="PATCH" body={{ status: "rejected" }} successMessage="Rejected">Reject</ActionButton>}
              <ActionButton url={`/api/admin/news/${a.id}`} method="PATCH" body={{ isTop: !a.isTop }}>{a.isTop ? "Unmark top" : "Mark top story"}</ActionButton>
              <ModalButton label="Edit" title="Edit summary" variant="outline" size="sm" wide>
                <ApiForm action={`/api/admin/news/${a.id}`} method="PATCH" successMessage="Saved" lines={["keyFacts"]}>
                  <Field label="Category"><Select name="category" defaultValue={a.category}>{Object.entries(NEWS_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
                  <Field label="Summary (English)"><Textarea name="summaryEn" defaultValue={a.summaryEn ?? a.sourceExcerpt ?? ""} /></Field>
                  <Field label="Summary (Hindi)"><Textarea name="summaryHi" defaultValue={a.summaryHi ?? ""} /></Field>
                  <Field label="Key facts (one per line)"><Textarea name="keyFacts" defaultValue={(a.keyFacts ?? []).join("\n")} /></Field>
                  <Field label="Exam note"><Textarea name="examNotes" defaultValue={a.examNotes ?? ""} className="min-h-16" /></Field>
                </ApiForm></ModalButton>
            </div>
          </Card>))}
      </div>}
    </>
  );
}
