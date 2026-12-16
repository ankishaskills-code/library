import { asc, desc, eq, inArray } from "drizzle-orm";
import { Brain } from "lucide-react";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { aiEnabled } from "@/server/adapters/ai";
import { Card, CardHeader, CardBody, PageHeader, StatusBadge, Badge, EmptyState, Alert, Field, Input, Select, Textarea } from "@/components/ui";
import { ActionButton, ApiForm, ModalButton } from "@/components/ui/client";
import { today } from "@/lib/time";

export const dynamic = "force-dynamic";
export default async function Quizzes() {
  await adminPage(["super_admin", "content_reviewer"]);
  const quizzes = await controlDb().select().from(c.quizzes).orderBy(desc(c.quizzes.quizDate)).limit(14);
  const qs = quizzes.length ? await controlDb().select().from(c.quizQuestions).where(inArray(c.quizQuestions.quizId, quizzes.map((q) => q.id))).orderBy(asc(c.quizQuestions.createdAt)) : [];
  return (
    <>
      <PageHeader title="Quizzes & MCQs" description="AI drafts MCQs only from APPROVED news. Review each question; publish the quiz when ready. Students see quizzes clearly labelled as AI-assisted practice, separate from news."
        actions={<>
          <ModalButton label="Generate daily quiz" title="Generate quiz from approved news"><ApiForm action="/api/admin/quizzes/generate" successMessage="Draft questions created" submitLabel="Generate"><Field label="News date"><Input type="date" name="date" defaultValue={today()} /></Field></ApiForm></ModalButton>
          <ActionButton url="/api/admin/quizzes/weekly" successMessage="Weekly test built">Build weekly test</ActionButton>
        </>} />
      {!aiEnabled() && <div className="mb-4"><Alert tone="amber" title="AI disabled">Automatic MCQ generation needs an AI provider. You can still create quizzes by adding questions manually.</Alert></div>}
      {quizzes.length === 0 ? <Card><EmptyState icon={Brain} title="No quizzes yet" description="Approve some news, then generate a daily quiz." /></Card> : <div className="space-y-6">
        {quizzes.map((q) => {
          const list = qs.filter((x) => x.quizId === q.id);
          return (
            <Card key={q.id}>
              <CardHeader title={<>{q.title} <StatusBadge status={q.status} /> <Badge>{q.kind}</Badge></>} description={`${list.filter((x) => x.status === "approved").length} approved of ${list.length}`}
                action={<>
                  <ModalButton label="Add question" title="Add question manually" variant="outline" size="sm">
                    <ApiForm action={`/api/admin/quizzes/${q.id}/questions`} successMessage="Added" >
                      <Field label="Question"><Textarea name="question" required className="min-h-16" /></Field>
                      {[0, 1, 2, 3].map((i) => <Field key={i} label={`Option ${String.fromCharCode(65 + i)}`}><Input name="options[]" required /></Field>)}
                      <Field label="Correct option"><Select name="correctIndex" data-type="number">{[0, 1, 2, 3].map((i) => <option key={i} value={i}>{String.fromCharCode(65 + i)}</option>)}</Select></Field>
                      <Field label="Explanation"><Textarea name="explanation" className="min-h-16" /></Field>
                    </ApiForm></ModalButton>
                  <ActionButton url={`/api/admin/quizzes/${q.id}/publish`} body={{ publish: q.status !== "published" }} variant={q.status === "published" ? "outline" : "primary"}>{q.status === "published" ? "Unpublish" : "Publish"}</ActionButton>
                </>} />
              <CardBody className="space-y-3">
                {list.map((x, i) => (
                  <div key={x.id} className="rounded-lg border border-line p-3 text-sm">
                    <div className="flex items-start justify-between gap-3"><p className="font-medium">{i + 1}. {x.question}</p><StatusBadge status={x.status} /></div>
                    {x.questionHi && <p className="text-muted">{x.questionHi}</p>}
                    <ol className="mt-2 grid gap-1 sm:grid-cols-2">{x.options.map((o, k) => <li key={k} className={k === x.correctIndex ? "font-semibold text-emerald-700 dark:text-emerald-400" : ""}>{String.fromCharCode(65 + k)}. {o}</li>)}</ol>
                    {x.explanation && <p className="mt-2 text-xs text-muted">{x.explanation}</p>}
                    <div className="mt-2 flex gap-2">
                      {x.status !== "approved" && <ActionButton url={`/api/admin/questions/${x.id}`} method="PATCH" body={{ status: "approved" }} variant="secondary">Approve</ActionButton>}
                      {x.status !== "rejected" && <ActionButton url={`/api/admin/questions/${x.id}`} method="PATCH" body={{ status: "rejected" }}>Reject</ActionButton>}
                    </div>
                  </div>))}
              </CardBody>
            </Card>);
        })}
      </div>}
    </>
  );
}
