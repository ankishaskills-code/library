"use client";
/** Generic CRUD UI driven by the same ResourceDef the server validates against (src/lib/resources.ts). */
import { useState } from "react";
import { Plus, Pencil, Search } from "lucide-react";
import { RESOURCES, type FieldDef } from "@/lib/resources";
import { Badge, Card, Checkbox, EmptyState, Field, Input, Select, Table, THead, Th, Tr, Td, Textarea, Button } from "./ui";
import { ActionButton, ApiForm, Modal, UploadField } from "./ui/client";
import { fmtDate, fmtDateTime, inr } from "@/lib/format";

type Row = Record<string, unknown> & { id: string };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const toLocal = (v: unknown) => (v ? new Date(new Date(v as string).getTime() + 330 * 60e3).toISOString().slice(0, 16) : "");
const fileHref = (slug: string, v: string) => (v.startsWith("priv:") ? `/api/t/${slug}/files/${v.slice(5).split("/").slice(1).join("/")}` : v);
const UPLOAD_PURPOSE: Record<string, string> = { pdf: "material", image: "book_image", document: "material" };

function display(f: FieldDef, v: unknown, slug: string) {
  if (v === null || v === undefined || v === "") return <span className="text-muted">—</span>;
  switch (f.type) {
    case "checkbox": return v ? <Badge tone="green">Yes</Badge> : <Badge>No</Badge>;
    case "money": return inr(v as string);
    case "date": return fmtDate(v as string);
    case "datetime": return fmtDateTime(v as string);
    case "select": return <Badge>{f.options?.find((o) => o.value === v)?.label ?? String(v)}</Badge>;
    case "weekdays": return (v as number[]).map((d) => DAYS[d]).join(", ");
    case "url": return <a href={v as string} target="_blank" rel="noopener noreferrer" className="text-brand hover:underline">Open</a>;
    case "file": return <a href={fileHref(slug, v as string)} target="_blank" className="text-brand hover:underline">File</a>;
    case "textarea": return <span className="line-clamp-2 max-w-md">{String(v)}</span>;
    default: return String(v);
  }
}

function FieldInput({ f, value, slug }: { f: FieldDef; value: unknown; slug: string }) {
  const dv = value ?? f.default;
  switch (f.type) {
    case "textarea": return <Textarea name={f.name} required={f.required} maxLength={f.max} rows={4} defaultValue={(dv as string) ?? ""} />;
    case "number": return <Input type="number" name={f.name} data-type="number" required={f.required} min={f.min} max={f.max} defaultValue={(dv as number) ?? ""} />;
    case "money": return <Input type="number" name={f.name} data-type="number" step="0.01" min={0} required={f.required} defaultValue={dv != null ? Number(dv) : ""} />;
    case "date": return <Input type="date" name={f.name} required={f.required} defaultValue={(dv as string) ?? ""} />;
    case "datetime": return <Input type="datetime-local" name={f.name} required={f.required} defaultValue={toLocal(dv)} />;
    case "select": return <Select name={f.name} required={f.required} defaultValue={(dv as string) ?? ""}>{!f.required && <option value="">—</option>}{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select>;
    case "checkbox": return <Checkbox name={f.name} defaultChecked={Boolean(dv)} label={f.label} />;
    case "url": return <Input type="url" name={f.name} required={f.required} defaultValue={(dv as string) ?? ""} placeholder="https://" />;
    case "tel": return <Input type="tel" name={f.name} required={f.required} inputMode="numeric" maxLength={15} defaultValue={(dv as string) ?? ""} />;
    case "weekdays": return <div className="flex flex-wrap gap-3">{DAYS.map((d, i) => <Checkbox key={d} name={`${f.name}[]`} value={String(i)} data-type="number" defaultChecked={((dv as number[]) ?? []).includes(i)} label={d} />)}</div>;
    case "file": return <UploadField endpoint={`/api/t/${slug}/upload/${UPLOAD_PURPOSE[f.upload ?? "pdf"]}`} name={f.name} defaultValue={(dv as string) ?? null} accept={f.upload === "image" ? "image/*" : "application/pdf"} label="Choose file" preview={false} />;
    default: return <Input name={f.name} required={f.required} maxLength={f.max} defaultValue={(dv as string) ?? ""} />;
  }
}

export function ResourceForm({ resource, slug, row, onDone }: { resource: string; slug: string; row?: Row; onDone: () => void }) {
  const def = RESOURCES[resource];
  return (
    <ApiForm action={`/api/t/${slug}/resources/${resource}${row ? `/${row.id}` : ""}`} method={row ? "PATCH" : "POST"} onSuccess={onDone} successMessage={`${def.singular} saved`}
      transform={(j) => {
        for (const f of def.fields) {
          if (f.type === "datetime" && j[f.name]) j[f.name] = `${j[f.name]}:00+05:30`;
          if (f.type === "weekdays" && !j[f.name]) j[f.name] = [];
        }
        return j;
      }}>
      <div className="grid gap-4 sm:grid-cols-2">
        {def.fields.map((f) => f.type === "checkbox"
          ? <div key={f.name} className="sm:col-span-2"><FieldInput f={f} value={row?.[f.name]} slug={slug} /></div>
          : <Field key={f.name} label={f.label} required={f.required} hint={f.hint} className={f.full || f.type === "textarea" || f.type === "weekdays" ? "sm:col-span-2" : ""}><FieldInput f={f} value={row?.[f.name]} slug={slug} /></Field>)}
      </div>
    </ApiForm>
  );
}

export function ResourceTable({ resource, slug, rows, canWrite }: { resource: string; slug: string; rows: Row[]; canWrite: boolean }) {
  const def = RESOURCES[resource];
  const [edit, setEdit] = useState<Row | "new" | null>(null);
  const [q, setQ] = useState("");
  const cols = def.fields.filter((f) => f.list);
  const shown = q ? rows.filter((r) => (def.search ?? []).some((k) => String(r[k] ?? "").toLowerCase().includes(q.toLowerCase()))) : rows;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        {rows.length > 8 && <div className="relative max-w-xs flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-muted" /><Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className="pl-9" /></div>}
        <span className="text-sm text-muted">{def.description}</span>
        {canWrite && <Button className="ml-auto" onClick={() => setEdit("new")}><Plus className="h-4 w-4" />Add {def.singular.toLowerCase()}</Button>}
      </div>
      {shown.length === 0 ? <EmptyState title={`No ${def.title.toLowerCase()} yet`} /> : (
        <Table><THead><tr>{cols.map((c) => <Th key={c.name}>{c.label}</Th>)}{canWrite && <Th />}</tr></THead><tbody>
          {shown.map((r) => (
            <Tr key={r.id}>
              {cols.map((c) => <Td key={c.name}>{display(c, r[c.name], slug)}</Td>)}
              {canWrite && <Td><div className="flex justify-end gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEdit(r)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                <ActionButton url={`/api/t/${slug}/resources/${resource}/${r.id}`} method="DELETE" variant="ghost" confirm={`Delete this ${def.singular.toLowerCase()}?`} successMessage="Deleted">Delete</ActionButton>
              </div></Td>}
            </Tr>
          ))}
        </tbody></Table>)}
      <Modal open={edit !== null} onClose={() => setEdit(null)} title={edit === "new" ? `Add ${def.singular.toLowerCase()}` : `Edit ${def.singular.toLowerCase()}`} wide>
        {edit !== null && <ResourceForm resource={resource} slug={slug} row={edit === "new" ? undefined : edit} onDone={() => setEdit(null)} />}
      </Modal>
    </Card>
  );
}
