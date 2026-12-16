import { desc, eq } from "drizzle-orm";
import { studentPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { Card, CardBody, CardHeader, Field, Input, Select, Textarea, StatusBadge, EmptyState } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";
import { fmtDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Feedback({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const mine = await s.db.select().from(t.feedback).where(eq(t.feedback.studentId, s.student.id)).orderBy(desc(t.feedback.createdAt)).limit(30);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Feedback & complaints</h1>
      <Card><CardBody>
        <ApiForm action={`/api/t/${slug}/student/feedback`} successMessage="Sent to the library" resetOnSuccess submitLabel="Submit" submitClassName="w-full">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Type"><Select name="kind" defaultValue="feedback"><option value="feedback">Feedback / suggestion</option><option value="complaint">Complaint</option></Select></Field>
            <Field label="About"><Select name="category" defaultValue="general"><option value="general">General</option><option value="seating">Seating</option><option value="cleanliness">Cleanliness</option><option value="noise">Noise</option><option value="wifi">Wi-Fi / power</option><option value="ac">AC / fans</option><option value="washroom">Washroom</option><option value="staff">Staff</option><option value="fees">Fees</option></Select></Field>
          </div>
          <Field label="Subject" required><Input name="subject" required minLength={3} maxLength={150} /></Field>
          <Field label="Details" required><Textarea name="message" rows={4} required minLength={5} /></Field>
          <Field label="Overall rating (optional)"><Select name="rating" defaultValue="" data-nullable=""><option value="">—</option>{[5, 4, 3, 2, 1].map((r) => <option key={r} value={r}>{"★".repeat(r)}</option>)}</Select></Field>
        </ApiForm>
      </CardBody></Card>
      <Card>
        <CardHeader title="Your submissions" />
        {mine.length === 0 ? <EmptyState title="Nothing submitted yet" /> : <div className="divide-y divide-line">{mine.map((f) => (
          <div key={f.id} className="px-4 py-3 text-sm"><div className="flex items-center justify-between"><span className="font-medium">{f.subject}</span><StatusBadge status={f.status} /></div><p className="text-xs text-muted">{fmtDateTime(f.createdAt)}</p>{f.response && <p className="mt-1 rounded-lg bg-brand-soft p-2">Library: {f.response}</p>}</div>
        ))}</div>}
      </Card>
    </div>
  );
}
