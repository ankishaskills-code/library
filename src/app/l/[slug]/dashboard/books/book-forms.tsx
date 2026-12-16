"use client";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Avatar, Checkbox, Field, Input, Select, Textarea } from "@/components/ui";
import { api, ApiForm, UploadField } from "@/components/ui/client";

type Book = { id: string; title: string; author: string | null; publisher: string | null; category: string | null; isbn: string | null; imageUrl: string | null; quantity: number; available: number; rackNumber: string | null; description: string | null; isReferenceOnly: boolean; lowStockThreshold: number };

export function BookForm({ slug, book, onDone }: { slug: string; book?: Book; onDone?: () => void }) {
  return (
    <ApiForm action={`/api/t/${slug}/books${book ? `/${book.id}` : ""}`} method={book ? "PATCH" : "POST"} onSuccess={onDone} successMessage="Book saved">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Cover" className="sm:col-span-2"><UploadField endpoint={`/api/t/${slug}/upload/book_image`} name="imageUrl" defaultValue={book?.imageUrl} /></Field>
        <Field label="Title" required className="sm:col-span-2"><Input name="title" required defaultValue={book?.title} /></Field>
        <Field label="Author"><Input name="author" defaultValue={book?.author ?? ""} /></Field>
        <Field label="Publisher"><Input name="publisher" defaultValue={book?.publisher ?? ""} /></Field>
        <Field label="Category / subject"><Input name="category" defaultValue={book?.category ?? ""} placeholder="e.g. Polity, Reasoning" /></Field>
        <Field label="ISBN"><Input name="isbn" defaultValue={book?.isbn ?? ""} /></Field>
        <Field label="Total copies" required><Input name="quantity" type="number" data-type="number" min={0} required defaultValue={book?.quantity ?? 1} /></Field>
        <Field label="Rack number"><Input name="rackNumber" defaultValue={book?.rackNumber ?? ""} /></Field>
        <Field label="Low-stock alert at" hint="Alert when available copies fall to this number (0 = off)"><Input name="lowStockThreshold" type="number" data-type="number" min={0} defaultValue={book?.lowStockThreshold ?? 0} /></Field>
        <div className="flex items-end"><Checkbox name="isReferenceOnly" defaultChecked={book?.isReferenceOnly} label="Reference only (not issued)" /></div>
        <Field label="Description" className="sm:col-span-2"><Textarea name="description" rows={2} defaultValue={book?.description ?? ""} /></Field>
      </div>
    </ApiForm>
  );
}

export function IssueForm({ slug, books, onDone }: { slug: string; books: { id: string; title: string; available: number }[]; onDone?: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; fullName: string; studentCode: string; photoUrl: string | null }[]>([]);
  const [student, setStudent] = useState<{ id: string; fullName: string } | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) { setHits([]); return; }
    const t = setTimeout(() => api<{ students: typeof hits }>(`/api/t/${slug}/search?q=${encodeURIComponent(q)}`).then((r) => setHits(r.students)).catch(() => {}), 250);
    return () => clearTimeout(t);
  }, [q, slug]);
  return (
    <ApiForm action={`/api/t/${slug}/books/issue`} onSuccess={onDone} successMessage="Book issued" submitLabel="Issue book" transform={(j) => ({ ...j, studentId: student?.id })}>
      <Field label="Student" required>
        {student ? <p className="flex items-center justify-between rounded-lg bg-surface-2 px-3 py-2 text-sm">{student.fullName}<button type="button" className="text-xs text-muted" onClick={() => setStudent(null)}>change</button></p> : (
          <div>
            <div className="relative"><Search className="absolute left-3 top-3 h-4 w-4 text-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, mobile or ID" className="pl-9" /></div>
            {hits.map((h) => <button type="button" key={h.id} onClick={() => { setStudent(h); setHits([]); }} className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-sm hover:bg-surface-2"><Avatar src={h.photoUrl} name={h.fullName} size={28} />{h.fullName} <span className="text-xs text-muted">{h.studentCode}</span></button>)}
          </div>
        )}
      </Field>
      <Field label="Book" required><Select name="bookId" required>{books.filter((b) => b.available > 0).map((b) => <option key={b.id} value={b.id}>{b.title} ({b.available} available)</option>)}</Select></Field>
      <Field label="Return in (days)"><Input name="days" type="number" data-type="number" min={1} max={90} defaultValue={7} /></Field>
    </ApiForm>
  );
}
