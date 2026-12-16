import Link from "next/link";
import { BookOpen, Plus, ArrowRightLeft } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { listBooks, openIssues, recentReturns } from "@/server/services/books";
import { Card, PageHeader, Tabs, Table, THead, Th, Tr, Td, Badge, EmptyState, Input, Select, Button, Stat, Alert } from "@/components/ui";
import { ActionButton, ModalButton } from "@/components/ui/client";
import { ResourceSection } from "@/components/resource-section";
import { fmtDate } from "@/lib/format";
import { today } from "@/lib/time";
import { BookForm, IssueForm } from "./book-forms";

export const dynamic = "force-dynamic";

export default async function Books({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string; q?: string; filter?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const tab = sp.tab ?? "books";
  const s = await staffPage(slug, ["books.view", "books.manage", "books.issue"]);
  if (!hasFeature(s, "books")) return <><PageHeader title="Books" /><Alert tone="amber">Book management is not included in your current plan.</Alert></>;
  const d = today();
  const [books, issues] = await Promise.all([listBooks(s.db, tab === "books" ? sp.q?.slice(0, 60) : undefined, sp.filter), openIssues(s.db)]);
  const returns = tab === "returns" ? await recentReturns(s.db) : [];
  const manage = s.permissions.has("books.manage"), issue = s.permissions.has("books.issue");
  const b = `/l/${slug}/dashboard`;
  const totalCopies = books.reduce((a, x) => a + x.quantity, 0);
  return (
    <>
      <PageHeader title="Books & reading room" actions={<>
        {issue && <ModalButton variant="outline" label="Issue book" title="Issue book" icon={<ArrowRightLeft className="h-4 w-4" />}><IssueForm slug={slug} books={books.filter((x) => !x.isReferenceOnly).map((x) => ({ id: x.id, title: x.title, available: x.available }))} /></ModalButton>}
        {manage && <ModalButton label="Add book" title="Add book" icon={<Plus className="h-4 w-4" />} wide><BookForm slug={slug} /></ModalButton>}
      </>} />
      <div className="mb-6 grid gap-4 sm:grid-cols-4">
        <Stat label="Titles" value={books.length} icon={BookOpen} />
        <Stat label="Copies" value={totalCopies} />
        <Stat label="Issued now" value={issues.length} tone="blue" />
        <Stat label="Overdue returns" value={issues.filter((i) => i.issue.dueDate < d).length} tone="red" />
      </div>
      <Tabs active={tab} tabs={[{ key: "books", label: "Inventory", href: "?tab=books" }, { key: "issued", label: `Issued (${issues.length})`, href: "?tab=issued" }, { key: "returns", label: "Recent returns", href: "?tab=returns" }, { key: "newspapers", label: "Newspapers", href: "?tab=newspapers" }, { key: "magazines", label: "Magazines", href: "?tab=magazines" }]} />
      {tab === "books" && (
        <Card>
          <form className="flex flex-wrap gap-2 border-b border-line p-4">
            <input type="hidden" name="tab" value="books" />
            <Input name="q" defaultValue={sp.q} placeholder="Title, author, ISBN, category" className="max-w-xs" />
            <Select name="filter" defaultValue={sp.filter ?? ""} className="w-44"><option value="">All books</option><option value="low">Low stock</option><option value="reference">Reference only</option></Select>
            <Button variant="outline">Filter</Button>
          </form>
          {books.length === 0 ? <EmptyState icon={BookOpen} title="No books" /> : (
            <Table><THead><tr><Th>Title</Th><Th>Category</Th><Th>Rack</Th><Th>Available</Th>{manage && <Th />}</tr></THead><tbody>
              {books.map((x) => (
                <Tr key={x.id}>
                  <Td><p className="font-medium">{x.title}</p><p className="text-xs text-muted">{[x.author, x.publisher, x.isbn].filter(Boolean).join(" · ")}</p></Td>
                  <Td>{x.category ?? "—"}{x.isReferenceOnly && <Badge className="ml-1">Reference</Badge>}</Td>
                  <Td>{x.rackNumber ?? "—"}</Td>
                  <Td><Badge tone={x.available === 0 ? "red" : x.lowStockThreshold > 0 && x.available <= x.lowStockThreshold ? "amber" : "green"}>{x.available} / {x.quantity}</Badge></Td>
                  {manage && <Td><div className="flex gap-1">
                    <ModalButton size="sm" variant="ghost" label="Edit" title={`Edit · ${x.title}`} wide><BookForm slug={slug} book={x} /></ModalButton>
                    <ActionButton variant="ghost" url={`/api/t/${slug}/books/${x.id}`} method="DELETE" confirm="Delete this book?">Delete</ActionButton>
                  </div></Td>}
                </Tr>
              ))}
            </tbody></Table>)}
        </Card>
      )}
      {tab === "issued" && (
        <Card>
          {issues.length === 0 ? <EmptyState icon={BookOpen} title="No books are currently issued" /> : (
            <Table><THead><tr><Th>Book</Th><Th>Student</Th><Th>Issued</Th><Th>Due</Th>{issue && <Th />}</tr></THead><tbody>
              {issues.map((x) => (
                <Tr key={x.issue.id}>
                  <Td className="font-medium">{x.book.title}</Td>
                  <Td><Link href={`${b}/students/${x.student.id}?tab=books`} className="hover:text-brand">{x.student.fullName}</Link><p className="text-xs text-muted">{x.student.studentCode}</p></Td>
                  <Td>{fmtDate(x.issue.issuedAt)}</Td>
                  <Td>{x.issue.dueDate < d ? <Badge tone="red">{fmtDate(x.issue.dueDate)} · overdue</Badge> : fmtDate(x.issue.dueDate)}</Td>
                  {issue && <Td><ActionButton url={`/api/t/${slug}/issues/${x.issue.id}/return`} successMessage="Marked returned">Mark returned</ActionButton></Td>}
                </Tr>
              ))}
            </tbody></Table>)}
        </Card>
      )}
      {tab === "returns" && (
        <Card>
          {returns.length === 0 ? <EmptyState icon={BookOpen} title="No returns yet" /> : (
            <Table><THead><tr><Th>Book</Th><Th>Student</Th><Th>Issued</Th><Th>Returned</Th></tr></THead><tbody>
              {returns.map((x) => <Tr key={x.issue.id}><Td>{x.book.title}</Td><Td>{x.student.fullName}</Td><Td>{fmtDate(x.issue.issuedAt)}</Td><Td>{fmtDate(x.issue.returnedAt)}</Td></Tr>)}
            </tbody></Table>)}
        </Card>
      )}
      {(tab === "newspapers" || tab === "magazines") && <ResourceSection s={s} resource={tab} />}
    </>
  );
}
