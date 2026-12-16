import { staffPage, hasFeature } from "@/server/auth/context";
import { REPORTS } from "@/server/services/reports";
import { PageHeader } from "@/components/ui";
import { monthStart, today } from "@/lib/time";
import { ReportViewer } from "./report-viewer";

export const dynamic = "force-dynamic";

export default async function Reports({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const s = await staffPage(slug, ["reports.view", "reports.finance"]);
  const list = REPORTS.filter((r) => (r.perm === "reports.finance" ? s.permissions.has("reports.finance") : s.permissions.has(r.perm) || s.permissions.has("reports.view")))
    .map((r) => ({ key: r.key, title: r.title, description: r.description, finance: r.perm === "reports.finance" }));
  return (
    <>
      <PageHeader title="Reports" description={hasFeature(s, "advanced_reports") ? "Preview, then export to CSV, Excel or PDF." : "CSV export is included. Excel & PDF exports need a plan with Advanced Reports."} />
      <ReportViewer slug={slug} reports={list} initial={sp.r ?? ""} from={monthStart()} to={today()} advanced={hasFeature(s, "advanced_reports")} />
    </>
  );
}
