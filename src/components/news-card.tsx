import { ExternalLink, Sparkles } from "lucide-react";
import { Badge } from "./ui";
import { fmtDateTime } from "@/lib/format";

export type Article = { id: string; title: string; url: string; sourceName: string; publishedAt: Date | string; category: string; sourceExcerpt: string | null; summaryEn: string | null; summaryHi: string | null; keyFacts: string[] | null; examNotes: string | null; isTop: boolean };

/** News item: the source (name, date, link) is always shown; AI text is clearly labelled as a summary, not news. */
export function NewsCard({ a, lang = "both", categoryLabel, action }: { a: Article; lang?: "en" | "hi" | "both"; categoryLabel: string; action?: React.ReactNode }) {
  const hasAi = Boolean(a.summaryEn || a.summaryHi);
  return (
    <article className="rounded-xl border border-line bg-surface p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted">
        <Badge tone="blue">{categoryLabel}</Badge>{a.isTop && <Badge tone="amber">Top story</Badge>}
        <span>{a.sourceName} · {fmtDateTime(a.publishedAt)}</span>
        {action && <span className="ml-auto">{action}</span>}
      </div>
      <h3 className="font-semibold leading-snug">{a.title}</h3>
      {hasAi ? (
        <div className="mt-2 space-y-2 text-sm">
          <p className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-violet-600 dark:text-violet-300"><Sparkles className="h-3 w-3" />AI-assisted summary · reviewed · verify with the source</p>
          {lang !== "hi" && a.summaryEn && <p>{a.summaryEn}</p>}
          {lang !== "en" && a.summaryHi && <p lang="hi">{a.summaryHi}</p>}
          {a.keyFacts && a.keyFacts.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-[13px]">{a.keyFacts.map((f) => <li key={f}>{f}</li>)}</ul>}
          {a.examNotes && <p className="rounded-lg bg-surface-2 p-2 text-[13px]"><b>Exam angle:</b> {a.examNotes}</p>}
        </div>
      ) : a.sourceExcerpt && <p className="mt-2 text-sm text-muted">{a.sourceExcerpt}</p>}
      <a href={a.url} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center gap-1 text-sm text-brand hover:underline">Read at {a.sourceName}<ExternalLink className="h-3.5 w-3.5" /></a>
    </article>
  );
}
