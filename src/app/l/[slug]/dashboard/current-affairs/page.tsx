import Link from "next/link";
import { Newspaper, FileDown } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { publishedNews, publishedQuizzes, NEWS_CATEGORIES } from "@/server/services/news";
import { PageHeader, Alert, EmptyState, LinkButton, Card, CardHeader, Table, THead, Th, Tr, Td, Badge } from "@/components/ui";
import { NewsCard } from "@/components/news-card";
import { fmtDate } from "@/lib/format";
import { today } from "@/lib/time";

export const dynamic = "force-dynamic";

export default async function CurrentAffairs({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ cat?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug);
  if (!hasFeature(s, "current_affairs")) return <><PageHeader title="Current affairs" /><Alert tone="amber">Daily current affairs is not included in your plan.</Alert></>;
  const cats = s.settings.studentPortal.currentAffairsCategories;
  const [news, quizzes] = await Promise.all([publishedNews({ limit: 40, categories: cats, category: sp.cat && sp.cat in NEWS_CATEGORIES ? sp.cat : undefined }), publishedQuizzes(10)]);
  const label = (k: string) => NEWS_CATEGORIES[k as keyof typeof NEWS_CATEGORIES] ?? k;
  const month = today().slice(0, 7);
  return (
    <>
      <PageHeader title="Current affairs" description="Curated by the platform from official/licensed feeds, reviewed before publishing, and shown to your students in their app."
        actions={<>
          <LinkButton variant="outline" href={`/api/t/${slug}/current-affairs/monthly.pdf?month=${month}`} target="_blank" prefetch={false}><FileDown className="h-4 w-4" />Monthly PDF</LinkButton>
          {s.permissions.has("settings.manage") && <LinkButton variant="outline" href={`/l/${slug}/dashboard/settings?tab=portal`}>Choose categories</LinkButton>}
        </>} />
      <div className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link href="?" className={`rounded-full px-3 py-1 ${!sp.cat ? "bg-brand text-white" : "bg-surface-2"}`}>All</Link>
        {Object.entries(NEWS_CATEGORIES).filter(([k]) => !cats.length || cats.includes(k)).map(([k, l]) => <Link key={k} href={`?cat=${k}`} className={`rounded-full px-3 py-1 ${sp.cat === k ? "bg-brand text-white" : "bg-surface-2"}`}>{l}</Link>)}
      </div>
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-3 lg:col-span-2">
          {news.length === 0 ? <EmptyState icon={Newspaper} title="No published articles yet" description="Articles appear after the platform team collects and approves them." /> : news.map((a) => <NewsCard key={a.id} a={a} lang={s.settings.studentPortal.currentAffairsLanguage} categoryLabel={label(a.category)} />)}
        </div>
        <Card className="h-fit">
          <CardHeader title="Recent quizzes" description="AI-generated from approved articles, reviewed before publishing" />
          {quizzes.length === 0 ? <EmptyState title="No quizzes yet" /> : (
            <Table><THead><tr><Th>Quiz</Th><Th>Date</Th></tr></THead><tbody>
              {quizzes.map((q) => <Tr key={q.id}><Td>{q.title}<Badge className="ml-1">{q.kind}</Badge></Td><Td>{fmtDate(q.quizDate)}</Td></Tr>)}
            </tbody></Table>)}
        </Card>
      </div>
    </>
  );
}
