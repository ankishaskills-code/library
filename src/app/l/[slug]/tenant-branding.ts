import "server-only";
import { cache } from "react";
import { getTenantBySlug } from "@/server/db/tenant";
import { getSettings } from "@/server/services/settings";
import { tenantDbFor } from "@/server/db/tenant";

/** Public branding for login pages (no auth). */
export const publicBranding = cache(async (slug: string) => {
  const t = await getTenantBySlug(slug);
  if (!t) return null;
  let color = "#4f46e5", tagline = "";
  if (t.provisionStatus === "ready" && t.status === "active") {
    try { const s = await getSettings(tenantDbFor(t)); color = s.branding.primaryColor; tagline = s.branding.tagline; } catch { /* ignore */ }
  }
  return { name: t.name, logoUrl: t.logoUrl, coverUrl: t.coverUrl, city: t.city, status: t.status, color, tagline, slug: t.slug };
});
