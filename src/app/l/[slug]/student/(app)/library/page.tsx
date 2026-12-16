import { asc, desc, eq, ilike, or } from "drizzle-orm";
import { studentPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { privUrl } from "@/server/storage";
import { Card, CardHeader, Badge, EmptyState, Input, Tabs } from "@/components/ui";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Library({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string; q?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await studentPage(slug);
  const books = hasFeature(s, "books");
  const tab = sp.tab ?? (books ? "books" : "materials");
  const q = sp.q?.slice(0, 60);
  let body: React.ReactNode = null;
  if (tab === "books" && books) {
    const [rows, mine] = await Promise.all([
      s.db.select().from(t.books).where(q ? or(ilike(t.books.title, `%${q}%`), ilike(t.books.author, `%${q}%`), ilike(t.books.category, `%${q}%`)) : undefined).orderBy(asc(t.books.title)).limit(200),
      s.db.select({ issue: t.bookIssues, title: t.books.title }).from(t.bookIssues).innerJoin(t.books, eq(t.books.id, t.bookIssues.bookId)).where(eq(t.bookIssues.studentId, s.student.id)).orderBy(desc(t.bookIssues.issuedAt)).limit(10),
    ]);
    body = <>
      {mine.length > 0 && <Card><CardHeader title="My books" /><div className="divide-y divide-line">{mine.map((m) => <div key={m.issue.id} className="flex justify-between px-4 py-2.5 text-sm"><span>{m.title}</span><span className="text-muted">{m.issue.returnedAt ? "Returned" : `Due ${fmtDate(m.issue.dueDate)}`}</span></div>)}</div></Card>}
      <form><Input name="q" defaultValue={q} placeholder="Search books" /><input type="hidden" name="tab" value="books" /></form>
      <Card className="divide-y divide-line">{rows.length === 0 ? <EmptyState title="No books found" /> : rows.map((b) => (
        <div key={b.id} className="flex items-center justify-between gap-3 px-4 py-3 text-sm"><span className="min-w-0"><span className="block truncate font-medium">{b.title}</span><span className="text-xs text-muted">{[b.author, b.category, b.rackNumber && `Rack ${b.rackNumber}`].filter(Boolean).join(" · ")}</span></span>
          {b.isReferenceOnly ? <Badge>Reference</Badge> : <Badge tone={b.available > 0 ? "green" : "red"}>{b.available > 0 ? `${b.available} available` : "Issued out"}</Badge>}</div>
      ))}</Card>
    </>;
  } else if (tab === "papers" && books) {
    const [papers, mags] = await Promise.all([s.db.select().from(t.newspapers).where(eq(t.newspapers.isActive, true)).orderBy(asc(t.newspapers.name)), s.db.select().from(t.magazines).orderBy(desc(t.magazines.issueDate)).limit(30)]);
    body = <>
      <Card><CardHeader title="Newspapers" /><div className="divide-y divide-line">{papers.length === 0 ? <EmptyState title="None listed" /> : papers.map((p) => <div key={p.id} className="flex justify-between px-4 py-2.5 text-sm"><span>{p.name}</span><Badge>{p.language}</Badge></div>)}</div></Card>
      <Card><CardHeader title="Magazines" /><div className="divide-y divide-line">{mags.length === 0 ? <EmptyState title="None listed" /> : mags.map((m) => <div key={m.id} className="flex justify-between px-4 py-2.5 text-sm"><span>{m.name}<span className="block text-xs text-muted">{m.category}</span></span><span className="text-xs text-muted">{fmtDate(m.issueDate)}</span></div>)}</div></Card>
    </>;
  } else {
    const rows = await s.db.select().from(t.studyMaterials).where(q ? or(ilike(t.studyMaterials.title, `%${q}%`), ilike(t.studyMaterials.subject, `%${q}%`), ilike(t.studyMaterials.exam, `%${q}%`)) : undefined).orderBy(desc(t.studyMaterials.createdAt)).limit(200);
    body = <>
      <form><Input name="q" defaultValue={q} placeholder="Search material, subject or exam" /><input type="hidden" name="tab" value="materials" /></form>
      <Card className="divide-y divide-line">{rows.length === 0 ? <EmptyState title="No study material yet" /> : rows.map((m) => (
        <a key={m.id} href={m.fileUrl ? privUrl(slug, m.fileUrl)! : m.externalUrl ?? "#"} target="_blank" rel="noopener noreferrer" className="block px-4 py-3 text-sm">
          <span className="font-medium">{m.title}</span> <Badge tone={m.kind === "pyq" ? "violet" : "blue"}>{m.kind === "pyq" ? "PYQ" : m.kind}</Badge>
          <span className="block text-xs text-muted">{[m.subject, m.exam, m.year].filter(Boolean).join(" · ")}</span>
        </a>
      ))}</Card>
    </>;
  }
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Library</h1>
      <Tabs active={tab} tabs={[...(books ? [{ key: "books", label: "Books", href: "?tab=books" }, { key: "papers", label: "Newspapers", href: "?tab=papers" }] : []), { key: "materials", label: "Study material", href: "?tab=materials" }]} />
      {body}
    </div>
  );
}
