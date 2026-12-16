import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { Card, Alert } from "@/components/ui";
import { LoginForm } from "@/components/login-form";
import { publicBranding } from "../tenant-branding";
import { getStaff } from "@/server/auth/context";

export const dynamic = "force-dynamic";
export default async function StaffLogin({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ error?: string; welcome?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const b = await publicBranding(slug);
  if (!b) notFound();
  if (b.status === "active" && (await getStaff(slug).catch(() => null))) redirect(`/l/${slug}/dashboard`);
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2 p-4" style={{ "--brand": b.color } as React.CSSProperties}>
      <Card className="w-full max-w-sm overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {b.coverUrl ? <img src={b.coverUrl} alt="" className="h-28 w-full object-cover" /> : <div className="h-20 bg-brand" />}
        <div className="p-7">
          <div className="-mt-14 mb-5 text-center">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {b.logoUrl ? <img src={b.logoUrl} alt="" className="mx-auto h-16 w-16 rounded-2xl border-4 border-surface bg-surface object-cover" /> : <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border-4 border-surface bg-brand text-2xl font-bold text-white">{b.name[0]}</span>}
            <h1 className="mt-3 text-xl font-semibold">{b.name}</h1>
            <p className="text-sm text-muted">Staff & owner login</p>
          </div>
          {sp.welcome && <div className="mb-4"><Alert tone="green">Your library is set up. Log in with the mobile number and password you registered.</Alert></div>}
          {b.status !== "active" ? <Alert tone="amber" title="Not available">{sp.error ?? "This library account is not active."}</Alert>
            : <LoginForm action={`/api/t/${slug}/auth/login`} redirectTo={`/l/${slug}/dashboard`} initialError={sp.error} />}
          <p className="mt-6 text-center text-sm text-muted">Are you a student? <Link href={`/l/${slug}/student/login`} className="font-medium text-brand">Student login</Link></p>
        </div>
      </Card>
    </div>
  );
}
