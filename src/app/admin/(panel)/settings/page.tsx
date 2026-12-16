import { asc } from "drizzle-orm";
import { adminPage } from "@/server/auth/context";
import { controlDb, c } from "@/server/db/control";
import { getPlatformConfig, getGlobalSetting } from "@/server/services/tenants";
import { Card, Field, Input, Select, PageHeader, Checkbox } from "@/components/ui";
import { ApiForm } from "@/components/ui/client";

export const dynamic = "force-dynamic";
export default async function Settings() {
  await adminPage(["super_admin"]);
  const cfg = await getPlatformConfig();
  const newsAuto = await getGlobalSetting("news.autoApprove", false);
  const plans = await controlDb().select().from(c.subscriptionPlans).orderBy(asc(c.subscriptionPlans.sortOrder));
  return (
    <>
      <PageHeader title="Global settings" />
      <Card className="max-w-2xl p-6">
        <ApiForm action="/api/admin/settings" successMessage="Settings saved">
          <Field label="Platform name"><Input name="platformName" defaultValue={cfg.platformName} /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Support email"><Input name="supportEmail" type="email" defaultValue={cfg.supportEmail} /></Field>
            <Field label="Support phone"><Input name="supportPhone" defaultValue={cfg.supportPhone} /></Field>
          </div>
          <Field label="Default plan for new registrations (trial)"><Select name="defaultPlanCode" defaultValue={cfg.defaultPlanCode}>{plans.map((p) => <option key={p.id} value={p.code}>{p.name}</option>)}</Select></Field>
          <Checkbox name="allowPublicRegistration" defaultChecked={cfg.allowPublicRegistration} label="Allow public self-registration of libraries" />
          <Checkbox name="autoApproveRegistrations" defaultChecked={cfg.autoApproveRegistrations} label="Auto-approve new registrations (otherwise they wait in 'pending')" />
          <Checkbox name="newsAutoApprove" defaultChecked={newsAuto} label="Auto-approve collected news (NOT recommended — AI summaries should be reviewed)" />
        </ApiForm>
      </Card>
    </>
  );
}
