import { staffPage, hasFeature } from "@/server/auth/context";
import { getGatewayConfig } from "@/server/services/gateway";
import { NEWS_CATEGORIES } from "@/server/services/news";
import { env } from "@/server/env";
import { Card, CardBody, CardHeader, PageHeader, Tabs } from "@/components/ui";
import { ResourceSection } from "@/components/resource-section";
import * as F from "./settings-forms";

export const dynamic = "force-dynamic";
const TABS = [["profile", "Profile"], ["branding", "Branding"], ["hours", "Hours & attendance"], ["fees", "Fees & payments"], ["reminders", "Reminders"], ["portal", "Student app & ID card"], ["devices", "Scanner devices"], ["branches", "Branches"], ["support", "Support access"]] as const;

export default async function Settings({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "profile";
  const s = await staffPage(slug, "settings.manage");
  const st = s.settings, tn = s.tenant;
  const sec = (title: string, node: React.ReactNode, desc?: string) => <Card className="mb-6"><CardHeader title={title} description={desc} /><CardBody>{node}</CardBody></Card>;
  let body: React.ReactNode = null;
  if (tab === "profile") body = <>
    {sec("Library profile", <F.ProfileForm slug={slug} p={{ name: tn.name, address: tn.address, city: tn.city, state: tn.state, pinCode: tn.pinCode, mobile: tn.mobile, email: tn.email, logoUrl: tn.logoUrl, coverUrl: tn.coverUrl, gstNumber: tn.gstNumber, openingTime: st.hours.opening, closingTime: st.hours.closing }} />, `Library ID: ${tn.libraryCode} · Login URL: /l/${slug}/login`)}
    {sec("Contact shown to students", <F.ContactForm slug={slug} v={st.contact} />)}
  </>;
  if (tab === "branding") body = sec("Colours & tagline", <F.BrandingForm slug={slug} v={st.branding} allowed={hasFeature(s, "custom_branding")} />, "Used in the staff panel, student app, receipts and ID cards.");
  if (tab === "hours") body = <>{sec("Opening hours", <F.HoursForm slug={slug} v={st.hours} />)}{sec("Attendance rules", <F.AttendanceForm slug={slug} v={st.attendance} gateAllowed={hasFeature(s, "gate_qr")} />)}</>;
  if (tab === "fees") {
    const g = await getGatewayConfig(s.db);
    body = <>{sec("Fees, UPI & receipts", <F.FeesForm slug={slug} v={st.fees} />)}
      {sec("Online payment gateway", <F.GatewayForm slug={slug} allowed={hasFeature(s, "online_payments")} webhookUrl={`${env().APP_URL}/api/webhooks/razorpay/${slug}`} v={g ? { enabled: g.enabled, keyId: g.keyId, hasSecret: !!g.keySecretEnc, hasWebhookSecret: !!g.webhookSecretEnc } : null} />)}</>;
  }
  if (tab === "reminders") body = sec("Automatic reminders", <F.RemindersForm slug={slug} v={st.reminders} />, "Sent by the background worker each morning. Duplicates are prevented per membership/charge.");
  if (tab === "portal") body = <>{sec("Student app", <F.PortalForm slug={slug} v={st.studentPortal} categories={Object.entries(NEWS_CATEGORIES)} />, `Students open /l/${slug}/student and can install it as an app.`)}{sec("ID card", <F.IdCardForm slug={slug} v={st.idCard} />)}</>;
  if (tab === "devices") body = <ResourceSection s={s} resource="scanner_devices" />;
  if (tab === "branches") body = <ResourceSection s={s} resource="branches" />;
  if (tab === "support") body = sec("Platform support access", <F.SupportForm slug={slug} v={st.support} />);
  return (
    <>
      <PageHeader title="Settings" />
      <Tabs active={tab} tabs={TABS.map(([k, l]) => ({ key: k, label: l, href: `?tab=${k}` }))} />
      {body}
    </>
  );
}
