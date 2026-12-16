"use client";
import { useEffect, useState } from "react";
import { Download } from "lucide-react";
import { Button, Card, EmptyState, Input, Select, Spinner, Table, THead, Th, Tr, Td } from "@/components/ui";
import { api } from "@/components/ui/client";
import { fmtDate, fmtDateTime, inr } from "@/lib/format";

type Col = { key: string; header: string; format?: string };
type Rep = { key: string; title: string; description: string; finance: boolean };

const fmt = (c: Col, v: unknown) => {
  if (v === null || v === undefined || v === "") return "—";
  switch (c.format) { case "money": return inr(v as number); case "date": return fmtDate(v as string); case "datetime": return fmtDateTime(v as string); default: return String(v); }
};

export function ReportViewer({ slug, reports, initial, from: f0, to: t0, advanced }: { slug: string; reports: Rep[]; initial: string; from: string; to: string; advanced: boolean }) {
  const [key, setKey] = useState(reports.some((r) => r.key === initial) ? initial : reports[0]?.key);
  const [from, setFrom] = useState(f0);
  const [to, setTo] = useState(t0);
  const [data, setData] = useState<{ columns: Col[]; rows: Record<string, unknown>[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const run = async () => {
    setLoading(true); setErr(null);
    try { setData(await api(`/api/t/${slug}/reports/${key}?from=${from}&to=${to}`)); } catch (e) { setErr(e instanceof Error ? e.message : "Failed"); setData(null); } finally { setLoading(false); }
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (key) run(); }, [key]);
  const rep = reports.find((r) => r.key === key);
  const href = (format: string) => `/api/t/${slug}/reports/${key}?from=${from}&to=${to}&format=${format}`;
  const totals = data?.columns.filter((c) => c.format === "money").map((c) => [c.header, data.rows.reduce((a, r) => a + Number(r[c.key] ?? 0), 0)] as const) ?? [];
  if (!reports.length) return <EmptyState title="No reports available for your role" />;
  return (
    <Card>
      <div className="flex flex-wrap items-end gap-2 border-b border-line p-4">
        <label className="text-xs text-muted">Report<Select value={key} onChange={(e) => setKey(e.target.value)} className="w-64">{reports.map((r) => <option key={r.key} value={r.key}>{r.title}</option>)}</Select></label>
        <label className="text-xs text-muted">From<Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-xs text-muted">To<Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <Button variant="outline" onClick={run} loading={loading}>Run</Button>
        <div className="ml-auto flex gap-1">
          <a href={href("csv")} className="inline-flex h-10 items-center gap-1 rounded-lg border border-line px-3 text-sm hover:bg-surface-2"><Download className="h-4 w-4" />CSV</a>
          {advanced && <a href={href("xlsx")} className="inline-flex h-10 items-center rounded-lg border border-line px-3 text-sm hover:bg-surface-2">Excel</a>}
          {advanced && <a href={href("pdf")} target="_blank" className="inline-flex h-10 items-center rounded-lg border border-line px-3 text-sm hover:bg-surface-2">PDF</a>}
        </div>
      </div>
      {rep && <p className="px-4 pt-3 text-sm text-muted">{rep.description}</p>}
      {err && <p className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950 dark:text-red-300">{err}</p>}
      {loading && !data && <div className="flex justify-center p-10"><Spinner /></div>}
      {data && (data.rows.length === 0 ? <EmptyState title="No data for this period" /> : (
        <>
          <p className="px-4 py-2 text-sm">{data.rows.length} rows{totals.map(([h, v]) => <span key={h} className="ml-4">{h}: <b>{inr(v)}</b></span>)}</p>
          <Table className="max-h-[70vh] overflow-y-auto"><THead><tr>{data.columns.map((c) => <Th key={c.key}>{c.header}</Th>)}</tr></THead><tbody>
            {data.rows.slice(0, 1000).map((r, i) => <Tr key={i}>{data.columns.map((c) => <Td key={c.key} className={c.format === "money" || c.format === "number" ? "tabular-nums" : ""}>{fmt(c, r[c.key])}</Td>)}</Tr>)}
          </tbody></Table>
          {data.rows.length > 1000 && <p className="p-3 text-xs text-muted">Showing first 1000 rows — export for the full report.</p>}
        </>
      ))}
    </Card>
  );
}
