import { staffPage, hasFeature } from "@/server/auth/context";
import { listPlans } from "@/server/services/plans";
import { PageHeader } from "@/components/ui";
import { today } from "@/lib/time";
import { StudentForm } from "../student-form";

export const dynamic = "force-dynamic";

export default async function NewStudent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug, "students.manage");
  const plans = await listPlans(s);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="New admission" description="Creates the student, their QR ID, membership charges and optional seat in one step." back={`/l/${slug}/dashboard/students`} />
      <StudentForm slug={slug} plans={plans.map((p) => ({ ...p }))} seatsEnabled={hasFeature(s, "seats")} today={today()} canCollect={s.permissions.has("fees.collect")} />
    </div>
  );
}
