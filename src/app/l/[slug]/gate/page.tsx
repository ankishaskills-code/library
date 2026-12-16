import { staffPage, hasFeature } from "@/server/auth/context";
import { GateDisplay } from "./gate-display";

export const dynamic = "force-dynamic";
export const metadata = { title: "Entrance QR" };

export default async function Gate({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const s = await staffPage(slug, "attendance.scan");
  if (!hasFeature(s, "gate_qr")) return <p className="p-10 text-center">Entrance QR is not included in your plan.</p>;
  if (!s.settings.attendance.gateQrEnabled) return <p className="p-10 text-center">Enable “Entrance QR” in Settings → Attendance, then reload this page.</p>;
  return <GateDisplay slug={slug} name={s.tenant.name} color={s.settings.branding.primaryColor} />;
}
