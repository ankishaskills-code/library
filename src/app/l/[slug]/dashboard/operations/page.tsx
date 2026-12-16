import { sql } from "drizzle-orm";
import { staffPage } from "@/server/auth/context";
import { PageHeader, Tabs, Stat } from "@/components/ui";
import { ResourceSection } from "@/components/resource-section";
import { inr } from "@/lib/format";
import { monthStart } from "@/lib/time";

export const dynamic = "force-dynamic";
const TABS = [["expenses", "Expenses"], ["maintenance_logs", "Maintenance"], ["holidays", "Holidays"], ["visitors", "Visitors & enquiries"]] as const;

export default async function Operations({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const tab = TABS.some(([k]) => k === sp.tab) ? sp.tab! : "expenses";
  const s = await staffPage(slug, "operations.manage");
  const [x] = (await s.db.execute<{ month: string; open: number }>(sql`select (select coalesce(sum(amount),0) from expenses where expense_date >= ${monthStart()}::date)::text as month, (select count(*) from maintenance_logs where status <> 'done')::int as open`)).rows;
  return (
    <>
      <PageHeader title="Operations" description="Expenses, maintenance, holidays and visitor log" />
      <div className="mb-6 grid gap-4 sm:grid-cols-3"><Stat label="Expenses this month" value={inr(x.month)} tone="red" /><Stat label="Open maintenance items" value={x.open} tone="amber" /></div>
      <Tabs active={tab} tabs={TABS.map(([k, l]) => ({ key: k, label: l, href: `?tab=${k}` }))} />
      <ResourceSection s={s} resource={tab} />
    </>
  );
}
