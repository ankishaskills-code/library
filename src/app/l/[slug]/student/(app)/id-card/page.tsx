import { studentPage } from "@/server/auth/context";
import { activeMembership, latestMembership } from "@/server/services/students";
import { currentSeat } from "@/server/services/seats";
import { studentQrPayload } from "@/server/services/attendance";
import { privUrl } from "@/server/storage";
import { IdCard } from "@/components/id-card";
import { PrintButton } from "@/components/ui/client";

export const dynamic = "force-dynamic";

export default async function StudentIdCard({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const st = s.student;
  const [m, seat] = await Promise.all([activeMembership(s.db, st.id).then((x) => x ?? latestMembership(s.db, st.id)), currentSeat(s.db, st.id)]);
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold print:hidden">Digital ID card</h1>
      <IdCard library={{ name: s.tenant.name, logoUrl: s.tenant.logoUrl, color: s.settings.branding.primaryColor, phone: s.settings.contact.phone }}
        student={{ fullName: st.fullName, studentCode: st.studentCode, photoUrl: privUrl(slug, st.photoUrl), mobile: st.mobile, dob: st.dob, address: st.address }}
        membership={m ? { planName: m.planName, endDate: m.endDate } : null} seat={seat?.seat.code} opts={s.settings.idCard} qrPayload={studentQrPayload(slug, st.qrToken)} />
      <p className="text-center text-sm text-muted print:hidden">Show this QR at the library scanner. If your phone or card is lost, ask the library to re-issue your QR.</p>
      <div className="text-center print:hidden"><PrintButton label="Print / save as PDF" /></div>
    </div>
  );
}
