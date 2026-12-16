import { publicBranding } from "../../tenant-branding";

/** Per-library PWA manifest so each library's student app installs with its own name & colour. */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await publicBranding(slug);
  if (!b) return new Response("Not found", { status: 404 });
  const icon = b.logoUrl ? [{ src: b.logoUrl, sizes: "512x512", type: "image/png", purpose: "any" }] : [];
  return Response.json({
    name: b.name, short_name: b.name.slice(0, 12), start_url: `/l/${slug}/student`, scope: `/l/${slug}/student`, display: "standalone",
    background_color: "#ffffff", theme_color: b.color, description: `${b.name} – student app`,
    icons: [...icon, { src: `/l/${slug}/student/icon.svg`, sizes: "any", type: "image/svg+xml", purpose: "any maskable" }],
  }, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=3600" } });
}
