import QRCode from "qrcode";
import { fmtDate } from "@/lib/format";

export type IdCardProps = {
  library: { name: string; logoUrl: string | null; color: string; phone?: string; address?: string };
  student: { fullName: string; studentCode: string; photoUrl: string | null; mobile: string; dob: string | null; address: string | null };
  membership: { planName: string; endDate: string } | null;
  seat?: string | null;
  opts: { showDob: boolean; showMobile: boolean; showAddress: boolean; footerText: string };
  qrPayload: string;
};

/** Printable CR80-ratio ID card (85.6 × 54 mm). Server component; QR rendered as inline SVG. */
export async function IdCard({ library, student, membership, seat, opts, qrPayload }: IdCardProps) {
  const svg = await QRCode.toString(qrPayload, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#111827", light: "#ffffff" } });
  return (
    <div className="id-card mx-auto flex aspect-[85.6/54] w-full max-w-[430px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-lg print:shadow-none" style={{ ["--c" as string]: library.color }}>
      <div className="flex items-center gap-2 px-4 py-2 text-white" style={{ background: library.color }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {library.logoUrl && <img src={library.logoUrl} alt="" className="h-7 w-7 rounded bg-white object-contain p-0.5" />}
        <div className="min-w-0"><p className="truncate text-sm font-semibold leading-tight">{library.name}</p><p className="text-[10px] uppercase tracking-wider opacity-80">Student ID card</p></div>
      </div>
      <div className="flex flex-1 gap-3 p-3">
        <div className="flex w-[30%] flex-col items-center gap-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {student.photoUrl ? <img src={student.photoUrl} alt="" className="aspect-[3/4] w-full rounded-md border border-slate-200 object-cover" /> : <div className="flex aspect-[3/4] w-full items-center justify-center rounded-md bg-slate-100 text-2xl font-semibold text-slate-400">{student.fullName[0]}</div>}
          <p className="font-mono text-[10px] font-semibold">{student.studentCode}</p>
        </div>
        <div className="min-w-0 flex-1 space-y-0.5 text-[11px] leading-snug">
          <p className="truncate text-sm font-bold">{student.fullName}</p>
          {opts.showMobile && <p>Mobile: {student.mobile}</p>}
          {opts.showDob && student.dob && <p>DOB: {fmtDate(student.dob)}</p>}
          {membership && <p className="truncate">Plan: {membership.planName}</p>}
          {membership && <p>Valid till: <b>{fmtDate(membership.endDate)}</b></p>}
          {seat && <p>Seat: <b>{seat}</b></p>}
          {opts.showAddress && student.address && <p className="line-clamp-2">{student.address}</p>}
        </div>
        <div className="w-[28%] self-center [&_svg]:h-auto [&_svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <div className="border-t border-slate-100 px-3 py-1 text-center text-[8.5px] text-slate-500">{opts.footerText}{library.phone ? ` · ${library.phone}` : ""}</div>
    </div>
  );
}
