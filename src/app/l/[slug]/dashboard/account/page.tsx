import { staffPage } from "@/server/auth/context";
import { Card, CardBody, CardHeader, PageHeader, Field, Input } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";

export const dynamic = "force-dynamic";

export default async function Account({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug);
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="My account" description={`${s.staff.name} · ${s.role.name} · ${s.staff.mobile}`} />
      <Card>
        <CardHeader title="Change password" description="You'll stay signed in here; other devices are signed out." />
        <CardBody>
          <ApiForm action={`/api/t/${slug}/me/password`} successMessage="Password changed" resetOnSuccess>
            <Field label="Current password" required><Input name="currentPassword" type="password" autoComplete="current-password" required /></Field>
            <Field label="New password" required hint="At least 8 characters with letters and numbers"><Input name="newPassword" type="password" autoComplete="new-password" required minLength={8} /></Field>
          </ApiForm>
        </CardBody>
      </Card>
    </div>
  );
}
