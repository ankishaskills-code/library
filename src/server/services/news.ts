import "server-only";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";
import { controlDb, c } from "../db/control";
import { sha256 } from "../crypto";
import { aiEnabled, aiProvider, parseJsonLoose } from "../adapters/ai";
import { addDays, isoDate, today } from "@/lib/time";
import { getGlobalSetting } from "./tenants";

export const NEWS_CATEGORIES = {
  national: "National", international: "International", uttar_pradesh: "Uttar Pradesh", government_schemes: "Government Schemes",
  education: "Education", economy: "Banking & Economy", science_tech: "Science & Technology", sports: "Sports",
  appointments: "Important Appointments", awards: "Awards & Honours", defence: "Defence", environment: "Environment", exams: "Competitive Exam Updates",
} as const;
export type NewsCategory = keyof typeof NEWS_CATEGORIES;

const stripHtml = (s: string) => s.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
/** Normalised title key used for near-duplicate detection across sources. */
export const titleKey = (title: string) => title.toLowerCase().normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter((w) => w.length > 2).slice(0, 12).sort().join(" ");

interface FeedItem { title: string; link: string; pubDate: Date; description: string }

export function parseFeed(xml: string): FeedItem[] {
  const p = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text" });
  const doc = p.parse(xml);
  const text = (v: unknown): string => (typeof v === "string" ? v : typeof v === "number" ? String(v) : (v as Record<string, string>)?.["#text"] ?? "");
  const rssItems = doc?.rss?.channel?.item ?? doc?.["rdf:RDF"]?.item;
  const atomItems = doc?.feed?.entry;
  const items = ([] as unknown[]).concat(rssItems ?? atomItems ?? []);
  return items.map((raw) => {
    const it = raw as Record<string, unknown>;
    const link = typeof it.link === "object" && it.link !== null ? ((it.link as Record<string, string>)["@href"] ?? text(it.link)) : text(it.link);
    const date = text(it.pubDate ?? it.published ?? it.updated ?? it["dc:date"]);
    const parsed = date ? new Date(date) : new Date();
    return { title: stripHtml(text(it.title)).slice(0, 400), link: link.trim(), pubDate: isNaN(parsed.getTime()) ? new Date() : parsed, description: stripHtml(text(it.description ?? it.summary ?? it.content)).slice(0, 1200) };
  }).filter((i) => i.title && /^https?:\/\//.test(i.link));
}

/** Fetches all active sources; stores new, de-duplicated items as DRAFT articles. */
export async function collectNews(opts: { maxAgeHours?: number } = {}) {
  const cdb = controlDb();
  const sources = await cdb.select().from(c.newsSources).where(eq(c.newsSources.isActive, true));
  const since = Date.now() - (opts.maxAgeHours ?? 48) * 3600e3;
  const report: { source: string; fetched: number; added: number; duplicates: number; error?: string }[] = [];
  const autoApprove = await newsAutoApprove();
  for (const s of sources) {
    const r = { source: s.name, fetched: 0, added: 0, duplicates: 0 } as (typeof report)[number];
    try {
      const res = await fetch(s.url, { headers: { "user-agent": "GranthNewsBot/1.0 (+RSS reader)", accept: "application/rss+xml, application/xml, text/xml" }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const items = parseFeed(await res.text()).filter((i) => i.pubDate.getTime() >= since).slice(0, 60);
      r.fetched = items.length;
      for (const it of items) {
        const key = titleKey(it.title);
        const [near] = await cdb.select({ id: c.newsArticles.id }).from(c.newsArticles)
          .where(and(eq(c.newsArticles.titleKey, key), gte(c.newsArticles.publishedAt, new Date(Date.now() - 4 * 86400e3)))).limit(1);
        if (near) { r.duplicates++; continue; }
        const inserted = await cdb.insert(c.newsArticles).values({
          sourceId: s.id, sourceName: s.name, url: it.link, urlHash: sha256(it.link), titleKey: key, title: it.title, sourceExcerpt: it.description || null,
          publishedAt: it.pubDate, category: s.category, language: s.language, status: autoApprove ? "approved" : "draft", aiStatus: aiEnabled() ? "pending" : "skipped",
        }).onConflictDoNothing().returning({ id: c.newsArticles.id });
        if (inserted.length) r.added++; else r.duplicates++;
      }
      await cdb.update(c.newsSources).set({ lastFetchedAt: new Date(), lastError: null }).where(eq(c.newsSources.id, s.id));
    } catch (e) {
      r.error = e instanceof Error ? e.message : String(e);
      await cdb.update(c.newsSources).set({ lastFetchedAt: new Date(), lastError: r.error.slice(0, 500) }).where(eq(c.newsSources.id, s.id));
    }
    report.push(r);
  }
  return report;
}

const SUMMARY_SYSTEM = `You are an editor preparing current-affairs notes for Indian competitive-exam aspirants.
STRICT RULES:
- Use ONLY facts explicitly present in the provided headline and excerpt. Never add names, numbers, dates or claims that are not in the input.
- If the input is too thin to summarise, say so in the summary rather than guessing.
- Simple, neutral language. Hindi must be natural Devanagari Hindi.
Respond with JSON: {"summary_en": string (<=70 words), "summary_hi": string (<=70 words), "key_facts": string[] (2-5 short facts copied from the input), "exam_notes": string (<=40 words: why this matters for exams, no new facts), "category": one of ${Object.keys(NEWS_CATEGORIES).join("|")}}`;

const summarySchema = z.object({
  summary_en: z.string().min(10).max(1200), summary_hi: z.string().min(5).max(1500), key_facts: z.array(z.string().max(300)).max(6),
  exam_notes: z.string().max(600).optional().default(""), category: z.string().optional(),
});

/** AI enrichment of pending articles. Output is stored but NOT published until reviewed. */
export async function enrichArticles(limit = 25) {
  if (!aiEnabled()) return { processed: 0, skipped: "AI disabled" };
  const ai = aiProvider();
  const cdb = controlDb();
  const pending = await cdb.select().from(c.newsArticles).where(eq(c.newsArticles.aiStatus, "pending")).orderBy(desc(c.newsArticles.publishedAt)).limit(limit);
  let ok = 0, failed = 0;
  for (const a of pending) {
    try {
      const out = summarySchema.parse(parseJsonLoose(await ai.complete(SUMMARY_SYSTEM, `Source: ${a.sourceName}\nDate: ${isoDate(a.publishedAt)}\nHeadline: ${a.title}\nExcerpt: ${a.sourceExcerpt ?? "(none)"}`, { json: true })));
      const cat = out.category && out.category in NEWS_CATEGORIES ? out.category : a.category;
      await cdb.update(c.newsArticles).set({ summaryEn: out.summary_en, summaryHi: out.summary_hi, keyFacts: out.key_facts, examNotes: out.exam_notes, category: cat, aiModel: `${ai.name}:${ai.model}`, aiStatus: "done", aiError: null }).where(eq(c.newsArticles.id, a.id));
      ok++;
    } catch (e) {
      failed++;
      await cdb.update(c.newsArticles).set({ aiStatus: "failed", aiError: (e instanceof Error ? e.message : String(e)).slice(0, 500) }).where(eq(c.newsArticles.id, a.id));
    }
  }
  return { processed: ok, failed };
}

const MCQ_SYSTEM = `You write multiple-choice questions for Indian competitive exams from VERIFIED news notes.
RULES: Every question and its correct answer must be directly supported by the given facts. Do not use outside knowledge for the correct answer.
Distractors must be plausible but clearly wrong according to the facts. Exactly 4 options. Provide Hindi translations.
Respond with JSON: {"questions":[{"article":number,"question":string,"options":[string,string,string,string],"correct_index":0-3,"explanation":string,"question_hi":string,"options_hi":[string,string,string,string],"explanation_hi":string}]}`;

const mcqSchema = z.object({ questions: z.array(z.object({
  article: z.number().int(), question: z.string().min(8), options: z.array(z.string().min(1)).length(4), correct_index: z.number().int().min(0).max(3),
  explanation: z.string().default(""), question_hi: z.string().optional(), options_hi: z.array(z.string()).length(4).optional(), explanation_hi: z.string().optional(),
})) });

/** Builds the daily quiz (draft) from APPROVED articles of the given date. */
export async function generateDailyQuiz(date = today(), count = 10) {
  if (!aiEnabled()) return { created: 0, skipped: "AI disabled" };
  const cdb = controlDb();
  const start = new Date(`${addDays(date, -1)}T18:30:00Z`); // IST midnight
  const end = new Date(start.getTime() + 86400e3);
  const articles = await cdb.select().from(c.newsArticles)
    .where(and(eq(c.newsArticles.status, "approved"), gte(c.newsArticles.publishedAt, start), lte(c.newsArticles.publishedAt, end)))
    .orderBy(desc(c.newsArticles.isTop), desc(c.newsArticles.publishedAt)).limit(15);
  if (!articles.length) return { created: 0, skipped: "No approved articles for this date" };
  const [quiz] = await cdb.insert(c.quizzes).values({ kind: "daily", quizDate: date, title: `Daily Current Affairs Quiz – ${date}` })
    .onConflictDoUpdate({ target: [c.quizzes.kind, c.quizzes.quizDate], set: { title: `Daily Current Affairs Quiz – ${date}` } }).returning();
  const notes = articles.map((a, i) => `[${i}] ${a.title}\nFacts: ${(a.keyFacts ?? []).join("; ") || a.sourceExcerpt || ""}`).join("\n\n");
  const out = mcqSchema.parse(parseJsonLoose(await aiProvider().complete(MCQ_SYSTEM, `Create ${count} questions from these notes:\n\n${notes}`, { json: true, maxTokens: 4000 })));
  const rows = out.questions.filter((q) => articles[q.article]).slice(0, count).map((q) => ({
    quizId: quiz.id, articleId: articles[q.article].id, question: q.question, options: q.options, correctIndex: q.correct_index, explanation: q.explanation,
    questionHi: q.question_hi ?? null, optionsHi: q.options_hi ?? null, explanationHi: q.explanation_hi ?? null, status: "draft",
  }));
  if (rows.length) await cdb.insert(c.quizQuestions).values(rows);
  return { created: rows.length, quizId: quiz.id };
}

/** Weekly revision test assembled ONLY from questions already approved in daily quizzes. */
export async function buildWeeklyQuiz(endDate = today()) {
  const cdb = controlDb();
  const from = addDays(endDate, -6);
  const qs = await cdb.select({ q: c.quizQuestions }).from(c.quizQuestions).innerJoin(c.quizzes, eq(c.quizzes.id, c.quizQuestions.quizId))
    .where(and(eq(c.quizzes.kind, "daily"), eq(c.quizQuestions.status, "approved"), gte(c.quizzes.quizDate, from), lte(c.quizzes.quizDate, endDate)))
    .orderBy(sql`random()`).limit(25);
  if (!qs.length) return { created: 0 };
  const [quiz] = await cdb.insert(c.quizzes).values({ kind: "weekly", quizDate: endDate, title: `Weekly Revision Test (${from} – ${endDate})`, status: "published" })
    .onConflictDoNothing().returning();
  if (!quiz) return { created: 0, skipped: "exists" };
  await cdb.insert(c.quizQuestions).values(qs.map(({ q }) => ({ ...q, id: undefined, createdAt: undefined, quizId: quiz.id, status: "approved" })));
  return { created: qs.length, quizId: quiz.id };
}

// ---------------------------------------------------------------- reading (student / library side)
export async function publishedNews(opts: { date?: string; category?: string; limit?: number; categories?: string[]; q?: string; ids?: string[] } = {}) {
  const conds = [eq(c.newsArticles.status, "approved")];
  if (opts.date) {
    const start = new Date(`${addDays(opts.date, -1)}T18:30:00Z`);
    conds.push(gte(c.newsArticles.publishedAt, start), lte(c.newsArticles.publishedAt, new Date(start.getTime() + 86400e3)));
  }
  if (opts.category) conds.push(eq(c.newsArticles.category, opts.category));
  if (opts.categories?.length) conds.push(inArray(c.newsArticles.category, opts.categories));
  if (opts.ids) { if (!opts.ids.length) return []; conds.push(inArray(c.newsArticles.id, opts.ids)); }
  if (opts.q) conds.push(sql`(${c.newsArticles.title} ilike ${"%" + opts.q + "%"} or ${c.newsArticles.summaryEn} ilike ${"%" + opts.q + "%"})`);
  return controlDb().select().from(c.newsArticles).where(and(...conds)).orderBy(desc(c.newsArticles.isTop), desc(c.newsArticles.publishedAt)).limit(opts.limit ?? 50);
}

export async function publishedQuizzes(limit = 30) {
  return controlDb().select().from(c.quizzes).where(eq(c.quizzes.status, "published")).orderBy(desc(c.quizzes.quizDate), asc(c.quizzes.kind)).limit(limit);
}

export async function quizWithQuestions(quizId: string, includeAnswers: boolean) {
  const [quiz] = await controlDb().select().from(c.quizzes).where(and(eq(c.quizzes.id, quizId), eq(c.quizzes.status, "published")));
  if (!quiz) return null;
  const qs = await controlDb().select().from(c.quizQuestions).where(and(eq(c.quizQuestions.quizId, quizId), eq(c.quizQuestions.status, "approved"))).orderBy(asc(c.quizQuestions.createdAt));
  return { quiz, questions: qs.map((q) => (includeAnswers ? q : { ...q, correctIndex: -1, explanation: null, explanationHi: null })) };
}

export const newsAutoApprove = () => getGlobalSetting<boolean>("news.autoApprove", false);
