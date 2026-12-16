import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Card, Alert } from "@/components/ui";
import { publicBranding } from "../../tenant-branding";
import { getStudent, resolveTenant } from "@/server/auth/context";
import { StudentLogin } from "./student-login";

export const dynamic = "force-dynamic";

export default async function StudentLoginPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; registered?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const b = await publicBranding(slug);
  if (!b) notFound();
  let otp = true, reg = false;
  if (b.status === "active") {
    if (await getStudent(slug).catch(() => null)) redirect(`/l/${slug}/student`);
    const ctx = await resolveTenant(slug).catch(() => null);
    otp = ctx?.settings.studentPortal.otpLogin ?? true;
    reg = ctx?.settings.studentPortal.allowOnlineRegistration ?? false;
  }
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2 p-4" style={{ "--brand": b.color } as React.CSSProperties}>
      <Card className="w-full max-w-sm p-7">
        <div className="mb-6 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {b.logoUrl ? <img src={b.logoUrl} alt="" className="mx-auto h-16 w-16 rounded-2xl object-cover" /> : <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-brand text-2xl font-bold text-white">{b.name[0]}</span>}
          <h1 className="mt-3 text-xl font-semibold">{b.name}</h1>
          <p className="text-sm text-muted">{b.tagline || "Student app"}</p>
        </div>
        {sp.registered && <div className="mb-4"><Alert tone="green">Registration received! The library will verify and activate your account. You can log in with OTP meanwhile.</Alert></div>}
        {b.status !== "active" ? <Alert tone="amber">This library is not available right now.</Alert> : <StudentLogin slug={slug} otpEnabled={otp} initialError={sp.error} />}
        {reg && <p className="mt-6 text-center text-sm text-muted">New here? <Link href={`/l/${slug}/student/register`} className="font-medium text-brand">Register online</Link></p>}
      </Card>
    </div>
  );
}
