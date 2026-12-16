import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { studentPage, requireFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { quizWithQuestions } from "@/server/services/news";
import { fmtDate } from "@/lib/format";
import { QuizPlayer } from "./quiz-player";

export const dynamic = "force-dynamic";

export default async function Quiz({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const s = await studentPage(slug);
  requireFeature(s, "current_affairs");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const q = await quizWithQuestions(id, false); // answers are NOT sent to the browser before submission
  if (!q) notFound();
  const [prev] = await s.db.select().from(t.quizAttempts).where(and(eq(t.quizAttempts.studentId, s.student.id), eq(t.quizAttempts.quizId, id)));
  return (
    <div className="space-y-4">
      <div><h1 className="text-xl font-semibold">{q.quiz.title}</h1><p className="text-sm text-muted">{fmtDate(q.quiz.quizDate)} · {q.questions.length} questions{prev ? ` · You scored ${prev.score}/${prev.total}` : ""}</p></div>
      <QuizPlayer slug={slug} quizId={id} lang={s.settings.studentPortal.currentAffairsLanguage} previous={prev?.answers}
        questions={q.questions.map((x) => ({ id: x.id, question: x.question, questionHi: x.questionHi, options: x.options, optionsHi: x.optionsHi }))} />
    </div>
  );
}
