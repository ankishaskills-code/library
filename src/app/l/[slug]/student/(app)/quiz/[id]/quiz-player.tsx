"use client";
import { useState } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { Button, Card, cn } from "@/components/ui";
import { api, toast } from "@/components/ui/client";

type Q = { id: string; question: string; questionHi: string | null; options: string[]; optionsHi: string[] | null };
type Result = { score: number; total: number; firstAttempt: boolean; questions: { id: string; correctIndex: number; explanation: string | null; explanationHi: string | null }[] };

export function QuizPlayer({ slug, quizId, questions, lang, previous }: { slug: string; quizId: string; questions: Q[]; lang: "en" | "hi" | "both"; previous?: Record<string, number> }) {
  const [answers, setAnswers] = useState<Record<string, number>>(previous ?? {});
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const hi = lang === "hi";
  const submit = async () => {
    setBusy(true);
    try { setResult(await api<Result>(`/api/t/${slug}/student/quiz/${quizId}/submit`, { body: { answers } })); window.scrollTo({ top: 0, behavior: "smooth" }); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Failed"); } finally { setBusy(false); }
  };
  const key = result ? Object.fromEntries(result.questions.map((q) => [q.id, q])) : {};
  return (
    <div className="space-y-4">
      {result && <Card className="p-5 text-center"><p className="text-sm text-muted">{result.firstAttempt ? "Your score" : "Your first-attempt score"}</p><p className="text-4xl font-bold">{result.score}/{result.total}</p></Card>}
      {questions.map((q, i) => {
        const opts = hi && q.optionsHi?.length === q.options.length ? q.optionsHi : q.options;
        const k = key[q.id];
        return (
          <Card key={q.id} className="p-4">
            <p className="font-medium">{i + 1}. {hi && q.questionHi ? q.questionHi : q.question}</p>
            {lang === "both" && q.questionHi && <p className="mt-1 text-sm text-muted" lang="hi">{q.questionHi}</p>}
            <div className="mt-3 space-y-2">
              {opts.map((o, j) => {
                const chosen = answers[q.id] === j;
                const correct = k && k.correctIndex === j;
                const wrong = k && chosen && !correct;
                return <button key={j} disabled={!!result} onClick={() => setAnswers({ ...answers, [q.id]: j })}
                  className={cn("flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm", correct ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/40" : wrong ? "border-red-500 bg-red-50 dark:bg-red-950/40" : chosen ? "border-brand bg-brand-soft" : "border-line")}>
                  <span className="font-mono text-xs text-muted">{String.fromCharCode(65 + j)}</span>{o}
                  {correct && <CheckCircle2 className="ml-auto h-4 w-4 text-emerald-600" />}{wrong && <XCircle className="ml-auto h-4 w-4 text-red-600" />}
                </button>;
              })}
            </div>
            {k && (k.explanation || k.explanationHi) && <p className="mt-3 rounded-lg bg-surface-2 p-2 text-sm">{hi ? k.explanationHi ?? k.explanation : k.explanation}{lang === "both" && k.explanationHi && <span className="mt-1 block text-muted" lang="hi">{k.explanationHi}</span>}</p>}
          </Card>
        );
      })}
      {!result && <Button size="lg" className="w-full" loading={busy} disabled={Object.keys(answers).length === 0} onClick={submit}>Submit ({Object.keys(answers).length}/{questions.length} answered)</Button>}
    </div>
  );
}
