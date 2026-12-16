import { asc, desc } from "drizzle-orm";
import { Send, Bell } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { NOTIFICATION_EVENTS } from "@/server/db/tenant-defaults";
import { providerStatus } from "@/server/adapters/messaging";
import { Card, CardBody, CardHeader, PageHeader, Tabs, Table, THead, Th, Tr, Td, StatusBadge, Badge, EmptyState } from "@/components/ui";
import { ModalButton } from "@/components/ui/client";
import { fmtDateTime, titleCase } from "@/lib/format";
import { NotifyForm } from "../forms";
import { TemplateForm } from "./template-form";

export const dynamic = "force-dynamic";

export default async function Notifications({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const { tab = "templates" } = await searchParams;
  const s = await staffPage(slug, "notifications.manage");
  const prov = providerStatus();
  const channels = [
    { k: "in_app", label: "In-app", on: true, provider: "built-in" },
    { k: "email", label: "Email", on: hasFeature(s, "reminders"), provider: prov.email },
    { k: "sms", label: "SMS", on: hasFeature(s, "sms"), provider: prov.sms },
    { k: "whatsapp", label: "WhatsApp", on: hasFeature(s, "whatsapp"), provider: prov.whatsapp },
  ];
  const templates = tab === "templates" ? await s.db.select().from(t.notificationTemplates).orderBy(asc(t.notificationTemplates.event), asc(t.notificationTemplates.channel)) : [];
  const logs = tab === "logs" ? await s.db.select().from(t.notificationLogs).orderBy(desc(t.notificationLogs.createdAt)).limit(300) : [];
  return (
    <>
      <PageHeader title="Notifications" description="Automatic reminders run daily. Students' channel preferences and consent are always respected."
        actions={<ModalButton label="Send message" title="Send message to students" icon={<Send className="h-4 w-4" />}><NotifyForm slug={slug} audience="active" /></ModalButton>} />
      <Card className="mb-6"><CardBody className="grid gap-4 sm:grid-cols-4">
        {channels.map((c) => (
          <div key={c.k}><p className="text-sm font-medium">{c.label}</p>
            <p className="mt-1 text-xs">{!c.on ? <Badge>Not in plan</Badge> : c.provider === "none" || c.provider === "not configured" ? <Badge tone="amber">Provider not configured</Badge> : <Badge tone="green">{c.provider}</Badge>}</p></div>
        ))}
      </CardBody></Card>
      <Tabs active={tab} tabs={[{ key: "templates", label: "Templates", href: "?tab=templates" }, { key: "logs", label: "Delivery log", href: "?tab=logs" }]} />
      {tab === "templates" ? (
        <Card>
          <Table><THead><tr><Th>Event</Th><Th>Channel</Th><Th>Message</Th><Th>Status</Th><Th /></tr></THead><tbody>
            {templates.map((x) => (
              <Tr key={x.id}>
                <Td className="font-medium">{NOTIFICATION_EVENTS[x.event as keyof typeof NOTIFICATION_EVENTS] ?? x.event}</Td>
                <Td><Badge>{titleCase(x.channel)}</Badge></Td>
                <Td className="max-w-md text-xs text-muted"><span className="line-clamp-2">{x.body}</span></Td>
                <Td><StatusBadge status={x.isEnabled ? "active" : "inactive"} /></Td>
                <Td><ModalButton size="sm" variant="ghost" label="Edit" title={`${NOTIFICATION_EVENTS[x.event as keyof typeof NOTIFICATION_EVENTS] ?? x.event} · ${titleCase(x.channel)}`}><TemplateForm slug={slug} tpl={x} /></ModalButton></Td>
              </Tr>
            ))}
          </tbody></Table>
        </Card>
      ) : (
        <Card>
          <CardHeader title="Last 300 deliveries" description="'skipped' means the student opted out, gave no consent, has no address for that channel, or the channel isn't configured." />
          {logs.length === 0 ? <EmptyState icon={Bell} title="Nothing sent yet" /> : (
            <Table><THead><tr><Th>Time</Th><Th>Event</Th><Th>Channel</Th><Th>Recipient</Th><Th>Status</Th><Th>Detail</Th></tr></THead><tbody>
              {logs.map((l) => (
                <Tr key={l.id}><Td>{fmtDateTime(l.createdAt)}</Td><Td>{titleCase(l.event)}</Td><Td>{titleCase(l.channel)}</Td><Td className="text-xs">{l.recipient ?? "—"}</Td><Td><StatusBadge status={l.status} /></Td><Td className="max-w-xs truncate text-xs text-muted">{l.error ?? l.provider ?? ""}</Td></Tr>
              ))}
            </tbody></Table>)}
        </Card>
      )}
    </>
  );
}
