import "server-only";
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env";
import { randomToken } from "./crypto";
import { badRequest } from "./http";

/**
 * Local-disk storage with two areas:
 *   pub/<tenantId>/...   → logos, covers, book images (served publicly)
 *   priv/<tenantId>/...  → student photos & documents (served only through tenant-authorised routes)
 * Swap for S3-compatible storage by re-implementing saveUpload/readStored.
 */
const KINDS = {
  image: { mimes: ["image/jpeg", "image/png", "image/webp"], max: 3 * 1024 * 1024 },
  document: { mimes: ["image/jpeg", "image/png", "image/webp", "application/pdf"], max: 10 * 1024 * 1024 },
  pdf: { mimes: ["application/pdf"], max: 25 * 1024 * 1024 },
} as const;
export type UploadKind = keyof typeof KINDS;

function sniff(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return { mime: "image/webp", ext: "webp" };
  if (buf.subarray(0, 5).toString() === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  return null;
}

const SAFE_SEG = /^[a-zA-Z0-9_-]+$/;

export async function saveUpload(file: File, opts: { area: "pub" | "priv"; tenantId: string; folder: string; kind: UploadKind }) {
  const rule = KINDS[opts.kind];
  if (!SAFE_SEG.test(opts.folder) || !SAFE_SEG.test(opts.tenantId)) throw badRequest("Invalid upload target");
  if (file.size === 0) throw badRequest("Empty file");
  if (file.size > rule.max) throw badRequest(`File too large (max ${Math.round(rule.max / 1024 / 1024)} MB)`);
  const buf = Buffer.from(await file.arrayBuffer());
  const detected = sniff(buf);
  // validate by CONTENT, not by the client-supplied name/mime
  if (!detected || !(rule.mimes as readonly string[]).includes(detected.mime)) throw badRequest(`Unsupported file type. Allowed: ${rule.mimes.join(", ")}`);
  const name = `${Date.now()}_${randomToken(9)}.${detected.ext}`;
  const dir = path.join(env().STORAGE_DIR, opts.area, opts.tenantId, opts.folder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), buf, { mode: 0o640 });
  const rel = `${opts.tenantId}/${opts.folder}/${name}`;
  return { url: opts.area === "pub" ? `/api/files/pub/${rel}` : `priv:${rel}`, fileName: file.name.slice(0, 200), mime: detected.mime };
}

export async function readStored(area: "pub" | "priv", segments: string[]) {
  if (segments.length !== 3 || !segments.every((s) => /^[a-zA-Z0-9_.-]+$/.test(s) && !s.includes(".."))) return null;
  const p = path.join(env().STORAGE_DIR, area, ...segments);
  try {
    const data = await fs.readFile(p);
    const ext = path.extname(p).slice(1);
    const mime = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
    return { data, mime };
  } catch { return null; }
}

/** Converts a stored private reference into a tenant-scoped URL. */
export function privUrl(slug: string, ref: string | null | undefined) {
  if (!ref) return null;
  if (!ref.startsWith("priv:")) return ref;
  const [, folder, file] = ref.slice(5).split("/");
  return `/api/t/${slug}/files/${folder}/${file}`;
}
