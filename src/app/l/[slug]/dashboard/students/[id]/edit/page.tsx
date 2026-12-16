import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { staffPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { privUrl } from "@/server/storage";
import { PageHeader } from "@/components/ui";
import { today } from "@/lib/time";
import { StudentForm } from "../../student-form";

export const dynamic = "force-dynamic";

export default async function EditStudent({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const s = await staffPage(slug, "students.manage");
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [st] = await s.db.select().from(t.students).where(eq(t.students.id, id));
  if (!st) notFound();
  const values = {
    id: st.id, fullName: st.fullName, mobile: st.mobile, whatsapp: st.whatsapp, email: st.email, dob: st.dob, gender: st.gender, address: st.address, city: st.city,
    guardianName: st.guardianName, guardianMobile: st.guardianMobile, emergencyContact: st.emergencyContact, enrollmentDate: st.enrollmentDate, notes: st.notes,
    photoUrl: st.photoUrl, photoDisplayUrl: privUrl(slug, st.photoUrl),
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={`Edit ${st.fullName}`} description={st.studentCode} back={`/l/${slug}/dashboard/students/${id}`} />
      <StudentForm slug={slug} plans={[]} seatsEnabled={false} today={today()} student={values} />
    </div>
  );
}
