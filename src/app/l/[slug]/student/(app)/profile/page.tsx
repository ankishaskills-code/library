import { studentPage } from "@/server/auth/context";
import { Card, CardBody, CardHeader, Checkbox, Field, Input } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";
import { fmtDate } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Profile({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await studentPage(slug);
  const st = s.student;
  const p = st.notifyPrefs ?? { email: true, sms: true, whatsapp: true, inApp: true };
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-semibold">Profile</h1>
      <Card><CardBody>
        <dl className="grid grid-cols-2 gap-3 text-sm">
          {([["Name", st.fullName], ["Student ID", st.studentCode], ["Mobile", st.mobile], ["Email", st.email], ["Date of birth", fmtDate(st.dob)], ["Joined", fmtDate(st.enrollmentDate)]] as const).map(([k, v]) => <div key={k}><dt className="text-muted">{k}</dt><dd className="font-medium">{v || "—"}</dd></div>)}
        </dl>
        <p className="mt-3 text-xs text-muted">To change these details, contact the library front desk.</p>
      </CardBody></Card>
      <Card>
        <CardHeader title="Notifications" description="Choose how the library may contact you. Fee receipts are always available in the app." />
        <CardBody>
          <ApiForm action={`/api/t/${slug}/student/prefs`} method="PATCH" successMessage="Preferences saved">
            <Checkbox name="inApp" defaultChecked={p.inApp} label="In-app notifications" />
            <Checkbox name="email" defaultChecked={p.email} label="Email" />
            <Checkbox name="sms" defaultChecked={p.sms} label="SMS" />
            <Checkbox name="whatsapp" defaultChecked={p.whatsapp} label="WhatsApp" />
            <Checkbox name="messagingConsent" defaultChecked={!!st.messagingConsentAt} label="I consent to receive SMS/WhatsApp messages from this library (required for those channels)" />
          </ApiForm>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={st.passwordHash ? "Change password" : "Set a password"} description="Optional — you can always log in with OTP." />
        <CardBody>
          <ApiForm action={`/api/t/${slug}/student/password`} successMessage="Password saved" resetOnSuccess>
            {st.passwordHash && <Field label="Current password"><Input name="currentPassword" type="password" autoComplete="current-password" required /></Field>}
            <Field label="New password" hint="At least 8 characters with letters and numbers"><Input name="newPassword" type="password" autoComplete="new-password" required minLength={8} /></Field>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
