import Link from "next/link";
import { eq } from "drizzle-orm";
import { FileDown, Newspaper, ListChecks } from "lucide-react";
import { studentPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { publishedNews, NEWS_CATEGORIES } from "@/server/services/news";
import { Alert, EmptyState, Input } from "@/components/ui";
import { NewsCard } from "@/components/news-card";
import { today } from "@/lib/time";
import { SaveButton } from "./save-button";

export const dynamic = "force-dynamic";

export default async function News({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ cat?: string; date?: string; saved?: string; q?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await studentPage(slug);
  if (!hasFeature(s, "current_affairs") || !s.settings.studentPortal.showCurrentAffairs) return <Alert tone="amber">Current affairs is not enabled by your library.</Alert>;
  const saved = await s.db.select({ id: t.savedArticles.articleId }).from(t.savedArticles).where(eq(t.savedArticles.studentId, s.student.id));
  const savedIds = new Set(saved.map((x) => x.id));
  const cats = s.settings.studentPortal.currentAffairsCategories;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : undefined;
  const items = await publishedNews({ limit: 60, categories: cats, category: sp.cat && sp.cat in NEWS_CATEGORIES ? sp.cat : undefined, date, q: sp.q?.slice(0, 60), ids: sp.saved ? [...savedIds] : undefined });
  const chip = (href: string, label: string, on: boolean) => <Link key={href} href={href} className={`shrink-0 rounded-full px-3 py-1 text-sm ${on ? "bg-brand text-white" : "bg-surface"}`}>{label}</Link>;
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Current affairs</h1>
        <div className="flex gap-3 text-sm"><Link href={`/l/${slug}/student/quiz`} className="flex items-center gap-1 text-brand"><ListChecks className="h-4 w-4" />Quiz</Link><a href={`/api/t/${slug}/current-affairs/monthly.pdf?month=${today().slice(0, 7)}`} target="_blank" className="flex items-center gap-1 text-brand"><FileDown className="h-4 w-4" />Monthly PDF</a></div>
      </div>
      <form className="flex gap-2"><Input name="q" defaultValue={sp.q} placeholder="Search" /><Input type="date" name="date" defaultValue={date} max={today()} className="w-40" /></form>
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
        {chip("?", "All", !sp.cat && !sp.saved)}
        {chip("?saved=1", "★ Saved", !!sp.saved)}
        {Object.entries(NEWS_CATEGORIES).filter(([k]) => !cats.length || cats.includes(k)).map(([k, l]) => chip(`?cat=${k}`, l, sp.cat === k))}
      </div>
      <p className="text-xs text-muted">News comes from the named sources below. Summaries, key facts and quizzes are AI-assisted and reviewed; always check the original article for exam preparation.</p>
      {items.length === 0 ? <EmptyState icon={Newspaper} title="Nothing here yet" /> : (
        <div className="space-y-3">{items.map((a) => <div id={a.id} key={a.id}><NewsCard a={a} lang={s.settings.studentPortal.currentAffairsLanguage} categoryLabel={NEWS_CATEGORIES[a.category as keyof typeof NEWS_CATEGORIES] ?? a.category} action={<SaveButton slug={slug} id={a.id} saved={savedIds.has(a.id)} />} /></div>)}</div>
      )}
    </div>
  );
}
