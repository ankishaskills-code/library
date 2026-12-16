import { notFound } from "next/navigation";
import { Card, Alert, Field, Input, Select, Checkbox } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";
import { publicBranding } from "../../tenant-branding";
import { resolveTenant } from "@/server/auth/context";

export const dynamic = "force-dynamic";

export default async function Register({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await publicBranding(slug);
  if (!b) notFound();
  const ctx = b.status === "active" ? await resolveTenant(slug).catch(() => null) : null;
  const open = ctx?.settings.studentPortal.allowOnlineRegistration;
  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2 p-4" style={{ "--brand": b.color } as React.CSSProperties}>
      <Card className="w-full max-w-md p-7">
        <h1 className="text-xl font-semibold">Register at {b.name}</h1>
        <p className="mb-5 text-sm text-muted">The library will confirm your seat, plan and fee after verification.</p>
        {!open ? <Alert tone="amber">Online registration is closed. Please visit the library.</Alert> : (
          <ApiForm action={`/api/t/${slug}/student/register`} redirectTo={`/l/${slug}/student/login?registered=1`} successMessage="Registered" submitLabel="Submit registration" submitClassName="w-full">
            <Field label="Full name" required><Input name="fullName" required minLength={2} /></Field>
            <Field label="Mobile" required><Input name="mobile" required inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} /></Field>
            <Field label="Email"><Input name="email" type="email" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Date of birth"><Input name="dob" type="date" /></Field>
              <Field label="Gender"><Select name="gender" defaultValue=""><option value="">—</option><option value="male">Male</option><option value="female">Female</option><option value="other">Other</option></Select></Field>
            </div>
            <Field label="Address"><Input name="address" /></Field>
            <Field label="Guardian mobile"><Input name="guardianMobile" inputMode="numeric" pattern="[6-9][0-9]{9}" maxLength={10} /></Field>
            <Checkbox name="messagingConsent" label="I agree to receive SMS / WhatsApp / email updates from the library" />
          </ApiForm>
        )}
      </Card>
    </div>
  );
}
