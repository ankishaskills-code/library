import { publicBranding } from "../../tenant-branding";

const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" })[c]!);

export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const b = await publicBranding(slug);
  const color = /^#[0-9a-f]{6}$/i.test(b?.color ?? "") ? b!.color : "#4f46e5";
  const letter = esc((b?.name ?? "G").trim()[0]?.toUpperCase() ?? "G");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="96" fill="${color}"/><text x="256" y="340" font-family="system-ui,sans-serif" font-size="260" font-weight="700" fill="#fff" text-anchor="middle">${letter}</text></svg>`;
  return new Response(svg, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
}
