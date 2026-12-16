import "server-only";
import path from "node:path";
import fs from "node:fs";
import QRCode from "qrcode";
import { newPdf, pdfToBuffer, ptext } from "../exports";
import { env } from "../env";
import type { TenantRecord } from "../db/tenant";
import type { LibrarySettings } from "../db/tenant-defaults";
import type { getReceipt } from "./fees";
import { inr } from "@/lib/format";

function localImage(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = url.match(/^\/api\/files\/pub\/([^/]+)\/([^/]+)\/([^/]+)$/);
  if (!m) return null;
  const p = path.join(env().STORAGE_DIR, "pub", m[1], m[2], m[3]);
  return fs.existsSync(p) && !p.endsWith(".webp") ? p : null; // pdfkit supports jpeg/png
}

const toWords = (n: number): string => {
  const a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
  const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
  const w = (x: number): string => x < 20 ? a[x] : x < 100 ? `${b[Math.floor(x / 10)]} ${a[x % 10]}`.trim()
    : x < 1000 ? `${a[Math.floor(x / 100)]} Hundred ${w(x % 100)}`.trim()
    : x < 100000 ? `${w(Math.floor(x / 1000))} Thousand ${w(x % 1000)}`.trim()
    : x < 10000000 ? `${w(Math.floor(x / 100000))} Lakh ${w(x % 100000)}`.trim() : `${w(Math.floor(x / 10000000))} Crore ${w(x % 10000000)}`.trim();
  const r = Math.floor(n), p = Math.round((n - r) * 100);
  return `Rupees ${w(r) || "Zero"}${p ? ` and ${w(p)} Paise` : ""} Only`;
};

/** Printable A5 fee receipt PDF. */
export async function receiptPdf(tenant: TenantRecord, settings: LibrarySettings, r: NonNullable<Awaited<ReturnType<typeof getReceipt>>>) {
  const doc = newPdf({ size: "A5", margin: 32 });
  const W = doc.page.width - 64;
  const brand = settings.branding.primaryColor || "#4f46e5";
  doc.rect(0, 0, doc.page.width, 6).fill(brand);
  const logo = localImage(tenant.logoUrl);
  let y = 26;
  if (logo) { try { doc.image(logo, 32, y, { fit: [46, 46] }); } catch { /* ignore bad image */ } }
  doc.fillColor("#0f172a");
  doc.x = logo ? 86 : 32; doc.y = y;
  ptext(doc, tenant.name, true, { width: W - 50 });
  doc.font("R").fontSize(8).fillColor("#475569").text(`${tenant.address}, ${tenant.city}, ${tenant.state} - ${tenant.pinCode}`, { width: W - 54 });
  doc.text(`Ph: ${settings.contact.phone || tenant.mobile}${settings.contact.email ? `  ·  ${settings.contact.email}` : ""}`);
  if (settings.fees.showGst && settings.fees.gstNumber) doc.text(`GSTIN: ${settings.fees.gstNumber}`);
  y = Math.max(doc.y, 76) + 10;
  doc.moveTo(32, y).lineTo(32 + W, y).strokeColor("#e2e8f0").stroke();
  doc.font("B").fontSize(12).fillColor(brand).text("FEE RECEIPT", 32, y + 10, { width: W, align: "center" });
  const p = r.payment;
  const no = `${settings.fees.receiptPrefix || "RCPT"}-${String(p.receiptNo ?? 0).padStart(5, "0")}`;
  const meta: [string, string][] = [
    ["Receipt No.", no], ["Date", (p.paidAt ?? p.createdAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" })],
    ["Transaction ID", p.txnId], ["Student", `${r.student.fullName} (${r.student.studentCode})`], ["Mobile", r.student.mobile],
    ["Payment mode", p.mode.replace("_", " ").toUpperCase() + (p.reference ? ` · Ref ${p.reference}` : "")],
  ];
  doc.fontSize(9).fillColor("#0f172a");
  let yy = y + 34;
  for (const [k, v] of meta) {
    doc.font("R").fillColor("#64748b").text(k, 32, yy, { width: 100 });
    doc.font("B").fillColor("#0f172a").text(v, 132, yy, { width: W - 100 });
    yy = doc.y + 3;
  }
  yy += 6;
  doc.rect(32, yy, W, 18).fill("#f1f5f9");
  doc.font("B").fontSize(8.5).fillColor("#334155").text("Particulars", 38, yy + 5).text("Amount", 32, yy + 5, { width: W - 6, align: "right" });
  yy += 22;
  doc.font("R").fillColor("#0f172a");
  const items = r.items.length ? r.items : [{ description: "Advance / credit", amount: p.amount, type: "advance" }];
  for (const it of items) {
    doc.text(it.description, 38, yy, { width: W - 100 });
    doc.text(inr(it.amount), 32, yy, { width: W - 6, align: "right" });
    yy = doc.y + 4;
  }
  if (Number(p.unallocated) > 0 && r.items.length) {
    doc.text("Advance (credited to account)", 38, yy, { width: W - 100 });
    doc.text(inr(p.unallocated), 32, yy, { width: W - 6, align: "right" });
    yy = doc.y + 4;
  }
  doc.moveTo(32, yy).lineTo(32 + W, yy).strokeColor("#e2e8f0").stroke();
  doc.font("B").fontSize(11).text("Total Paid", 38, yy + 6).text(inr(p.amount), 32, yy + 6, { width: W - 6, align: "right" });
  doc.font("R").fontSize(8).fillColor("#475569").text(toWords(Number(p.amount)), 38, doc.y + 2, { width: W - 12 });
  if (Number(p.refundedAmount) > 0) doc.fillColor("#b91c1c").text(`Refunded: ${inr(p.refundedAmount)}`, 38);
  doc.fillColor("#0f172a").font("B").fontSize(9).text(`Balance due after this payment: ${inr(r.balance.due)}`, 38, doc.y + 8);
  if (r.balance.credit > 0) doc.font("R").text(`Advance credit available: ${inr(r.balance.credit)}`, 38);
  const qr = await QRCode.toBuffer(`${p.txnId}|${no}|${p.amount}`, { margin: 0, width: 140 });
  const qy = doc.page.height - 120;
  doc.image(qr, 32, qy, { width: 62 });
  doc.font("R").fontSize(7.5).fillColor("#64748b").text(settings.fees.receiptFooter || "", 104, qy, { width: W - 180 });
  doc.text(r.receivedByName ? `Received by: ${r.receivedByName}` : p.mode === "online" ? "Paid online (gateway verified)" : "", 104, doc.y + 4, { width: W - 180 });
  doc.font("R").fontSize(8).fillColor("#0f172a").text("Authorised Signatory", 32 + W - 110, qy + 46, { width: 110, align: "center" });
  doc.moveTo(32 + W - 110, qy + 42).lineTo(32 + W, qy + 42).strokeColor("#94a3b8").stroke();
  doc.font("R").fontSize(6.5).fillColor("#94a3b8").text("This is a computer-generated receipt.", 32, doc.page.height - 22, { width: W, align: "center", lineBreak: false });
  return pdfToBuffer(doc);
}

/** Monthly current-affairs compilation PDF (approved articles only, with sources). */
export async function currentAffairsPdf(title: string, articles: { title: string; sourceName: string; url: string; publishedAt: Date; summaryEn: string | null; summaryHi: string | null; keyFacts: string[] | null; sourceExcerpt: string | null; category: string }[], lang: "en" | "hi" | "both") {
  const doc = newPdf({ margin: 44 });
  doc.font("B").fontSize(20).fillColor("#0f172a").text(title);
  doc.font("R").fontSize(9).fillColor("#64748b").text("Compiled from published news sources. AI-assisted summaries are reviewed by editors; always refer to the original source linked with each item.");
  doc.moveDown();
  let lastDate = "";
  for (const a of articles) {
    const d = a.publishedAt.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long" });
    if (d !== lastDate) { doc.moveDown(0.5).font("B").fontSize(11).fillColor("#4f46e5").text(d); lastDate = d; }
    if (doc.y > doc.page.height - 140) doc.addPage();
    doc.fillColor("#0f172a").fontSize(10.5); ptext(doc, a.title, true);
    doc.fontSize(9).fillColor("#334155");
    if ((lang === "en" || lang === "both") && (a.summaryEn || a.sourceExcerpt)) ptext(doc, a.summaryEn ?? a.sourceExcerpt ?? "");
    if ((lang === "hi" || lang === "both") && a.summaryHi) ptext(doc, a.summaryHi);
    if (a.keyFacts?.length) for (const f of a.keyFacts) ptext(doc, `• ${f}`);
    doc.font("R").fontSize(7.5).fillColor("#64748b").text(`Source: ${a.sourceName} · `, { continued: true }).fillColor("#4f46e5").text(a.url, { link: a.url, underline: false });
    doc.moveDown(0.6);
  }
  if (!articles.length) doc.font("R").fontSize(11).text("No published current affairs for this period.");
  return pdfToBuffer(doc);
}
