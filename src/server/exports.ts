import "server-only";
import path from "node:path";
import PDFDocument from "pdfkit";
import ExcelJS from "exceljs";

const FONT_DIR = path.join(process.cwd(), "assets", "fonts");
export const FONTS = {
  regular: path.join(FONT_DIR, "NotoSans-Regular.ttf"),
  bold: path.join(FONT_DIR, "NotoSans-Bold.ttf"),
  hi: path.join(FONT_DIR, "NotoSansDevanagari-Regular.ttf"),
  hiBold: path.join(FONT_DIR, "NotoSansDevanagari-Bold.ttf"),
};

export type Column = { key: string; header: string; width?: number; format?: "money" | "date" | "datetime" | "number" };
export type Row = Record<string, unknown>;

export function newPdf(opts: PDFKit.PDFDocumentOptions = {}) {
  const doc = new PDFDocument({ size: "A4", margin: 40, bufferPages: true, ...opts });
  doc.registerFont("R", FONTS.regular);
  doc.registerFont("B", FONTS.bold);
  doc.registerFont("H", FONTS.hi);
  doc.registerFont("HB", FONTS.hiBold);
  doc.font("R");
  return doc;
}

export function pdfToBuffer(doc: PDFKit.PDFDocument): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
    doc.end();
  });
}

const hasDevanagari = (s: string) => /[ऀ-ॿ]/.test(s);
/** Writes text choosing the Devanagari font when needed. */
export function ptext(doc: PDFKit.PDFDocument, s: string, bold = false, opts?: PDFKit.Mixins.TextOptions) {
  doc.font(hasDevanagari(s) ? (bold ? "HB" : "H") : bold ? "B" : "R");
  doc.text(s, opts);
}

function fmt(v: unknown, f?: Column["format"]) {
  if (v == null || v === "") return "";
  if (f === "money") return `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  if (f === "date") return new Date(String(v).length === 10 ? `${v}T00:00:00+05:30` : String(v)).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" });
  if (f === "datetime") return new Date(String(v)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "short", timeStyle: "short" });
  if (v instanceof Date) return v.toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
  return String(v);
}

/** Tabular report PDF with header, repeating column headers and page numbers. */
export async function tablePdf(title: string, subtitle: string, columns: Column[], rows: Row[], libraryName: string) {
  const doc = newPdf({ layout: columns.length > 6 ? "landscape" : "portrait" });
  const width = doc.page.width - 80;
  const totalW = columns.reduce((s, c) => s + (c.width ?? 1), 0);
  const widths = columns.map((c) => ((c.width ?? 1) / totalW) * width);
  const header = () => {
    doc.font("B").fontSize(9).fillColor("#334155");
    let x = 40;
    const y = doc.y;
    columns.forEach((c, i) => { doc.text(c.header, x + 3, y, { width: widths[i] - 6 }); x += widths[i]; });
    doc.moveTo(40, doc.y + 3).lineTo(40 + width, doc.y + 3).strokeColor("#cbd5e1").stroke();
    doc.moveDown(0.5);
  };
  doc.font("B").fontSize(16).fillColor("#0f172a").text(libraryName);
  doc.font("B").fontSize(12).text(title);
  doc.font("R").fontSize(9).fillColor("#64748b").text(subtitle);
  doc.moveDown();
  header();
  doc.font("R").fontSize(8.5).fillColor("#0f172a");
  for (const r of rows) {
    const cells = columns.map((c) => fmt(r[c.key], c.format));
    const h = Math.max(...cells.map((s, i) => doc.heightOfString(s, { width: widths[i] - 6 }))) + 6;
    if (doc.y + h > doc.page.height - 50) { doc.addPage(); header(); doc.font("R").fontSize(8.5).fillColor("#0f172a"); }
    const y = doc.y;
    let x = 40;
    cells.forEach((s, i) => { doc.font(hasDevanagari(s) ? "H" : "R").text(s, x + 3, y, { width: widths[i] - 6 }); x += widths[i]; });
    doc.y = y + h;
    doc.moveTo(40, doc.y - 2).lineTo(40 + width, doc.y - 2).strokeColor("#f1f5f9").stroke();
  }
  if (!rows.length) doc.font("R").fontSize(10).fillColor("#64748b").text("No records for the selected period.");
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.font("R").fontSize(8).fillColor("#94a3b8").text(`Generated ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · Page ${i + 1} of ${range.count}`, 40, doc.page.height - 30, { width, align: "center", lineBreak: false });
  }
  return pdfToBuffer(doc);
}

export async function tableXlsx(title: string, columns: Column[], rows: Row[]) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "Granth";
  const ws = wb.addWorksheet(title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "));
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: Math.max(12, (c.width ?? 1) * 14) }));
  ws.getRow(1).font = { bold: true };
  for (const r of rows) {
    ws.addRow(Object.fromEntries(columns.map((c) => {
      const v = r[c.key];
      if (c.format === "money" || c.format === "number") return [c.key, v == null ? null : Number(v)];
      if (c.format === "datetime" && v) return [c.key, new Date(String(v))];
      return [c.key, v == null ? "" : v instanceof Date ? v : String(v)];
    })));
  }
  columns.forEach((c, i) => { if (c.format === "money") ws.getColumn(i + 1).numFmt = "₹#,##0.00"; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** CSV with formula-injection protection (cells starting with = + - @ are prefixed). */
export function tableCsv(columns: Column[], rows: Row[]) {
  const esc = (v: unknown) => {
    let s = v == null ? "" : v instanceof Date ? v.toISOString() : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [columns.map((c) => esc(c.header)).join(","), ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(","))].join("\n");
}

export function fileResponse(buf: Buffer | string, filename: string, type: string, inline = false) {
  return new Response(typeof buf === "string" ? buf : new Uint8Array(buf), {
    headers: { "content-type": type, "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, "_")}"`, "cache-control": "private, no-store" },
  });
}

export async function exportAs(format: string, title: string, subtitle: string, columns: Column[], rows: Row[], libraryName: string, base: string) {
  if (format === "xlsx") return fileResponse(await tableXlsx(title, columns, rows), `${base}.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  if (format === "csv") return fileResponse(tableCsv(columns, rows), `${base}.csv`, "text/csv; charset=utf-8");
  return fileResponse(await tablePdf(title, subtitle, columns, rows, libraryName), `${base}.pdf`, "application/pdf");
}
