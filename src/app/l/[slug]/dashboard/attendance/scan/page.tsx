import { eq } from "drizzle-orm";
import { MonitorSmartphone } from "lucide-react";
import { staffPage, hasFeature } from "@/server/auth/context";
import { t } from "@/server/db/tenant";
import { PageHeader, LinkButton, Alert } from "@/components/ui";
import { ScanStation } from "./scan-station";

export const dynamic = "force-dynamic";

export default async function ScanPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug, "attendance.scan");
  const devices = await s.db.select({ name: t.scannerDevices.name }).from(t.scannerDevices).where(eq(t.scannerDevices.isActive, true));
  const gate = hasFeature(s, "gate_qr");
  return (
    <>
      <PageHeader title="Scan attendance" description="Point the camera at a student's ID-card QR. Works on phones, tablets and laptops; several devices can scan at once."
        actions={gate && <LinkButton variant="outline" href={`/l/${slug}/gate`} target="_blank"><MonitorSmartphone className="h-4 w-4" />Entrance QR display</LinkButton>} />
      {!hasFeature(s, "qr_attendance") && <div className="mb-4"><Alert tone="amber">QR attendance isn&apos;t part of your current plan. Manual check-in still works.</Alert></div>}
      <ScanStation slug={slug} devices={devices.map((d) => d.name)} canOverride={s.permissions.has("attendance.correct")} />
    </>
  );
}
