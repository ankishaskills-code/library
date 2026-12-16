import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { staffPage } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { privUrl } from "@/server/storage";
import { activeMembership, latestMembership } from "@/server/services/students";
import { currentSeat } from "@/server/services/seats";
import { studentQrPayload } from "@/server/services/attendance";
import { PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/ui/client";
import { IdCard } from "@/components/id-card";

export const dynamic = "force-dynamic";

export default async function IdCardPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const s = await staffPage(slug, ["students.view", "students.basic"]);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const [st] = await s.db.select().from(t.students).where(eq(t.students.id, id));
  if (!st) notFound();
  const [m, seat] = await Promise.all([activeMembership(s.db, id).then((x) => x ?? latestMembership(s.db, id)), currentSeat(s.db, id)]);
  return (
    <>
      <div className="print:hidden"><PageHeader title="ID card" description="Print on card stock (85.6 × 54 mm) or share the image. Re-issue the QR from the profile if a card is lost." back={`/l/${slug}/dashboard/students/${id}`} actions={<PrintButton label="Print card" />} /></div>
      <div className="py-6 print:p-0">
        <IdCard
          library={{ name: s.tenant.name, logoUrl: s.tenant.logoUrl, color: s.settings.branding.primaryColor, phone: s.settings.contact.phone }}
          student={{ fullName: st.fullName, studentCode: st.studentCode, photoUrl: privUrl(slug, st.photoUrl), mobile: st.mobile, dob: st.dob, address: st.address }}
          membership={m ? { planName: m.planName, endDate: m.endDate } : null}
          seat={seat?.seat.code}
          opts={s.settings.idCard}
          qrPayload={studentQrPayload(slug, st.qrToken)}
        />
      </div>
    </>
  );
}
