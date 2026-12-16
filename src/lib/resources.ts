/**
 * Declarative definitions for simple tenant resources. The SAME definition generates:
 *   - server-side zod validation & CRUD endpoints  (src/server/services/resources.ts)
 *   - list tables & create/edit forms              (src/components/resource-page.tsx)
 */
import type { Permission } from "./permissions";
import type { Feature } from "./features";

export type FieldType = "text" | "textarea" | "number" | "money" | "date" | "datetime" | "select" | "checkbox" | "url" | "tel" | "file" | "weekdays";
export interface FieldDef {
  name: string; label: string; type: FieldType; required?: boolean; options?: { value: string; label: string }[];
  max?: number; min?: number; list?: boolean; hint?: string; default?: unknown; upload?: "image" | "pdf" | "document"; full?: boolean;
}
export interface ResourceDef {
  key: string; title: string; singular: string; description: string; perm: Permission; readPerm?: Permission[];
  feature?: Feature; fields: FieldDef[]; orderBy: string; orderDir?: "asc" | "desc"; search?: string[]; studentVisible?: boolean;
}

const opts = (...v: string[]) => v.map((x) => ({ value: x, label: x.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) }));

export const RESOURCES: Record<string, ResourceDef> = {
  notices: {
    key: "notices", title: "Notice Board", singular: "Notice", description: "Digital notice board & announcements shown in the student app", perm: "notices.manage",
    orderBy: "createdAt", search: ["title", "body"], studentVisible: true,
    fields: [
      { name: "title", label: "Title", type: "text", required: true, max: 150, list: true },
      { name: "category", label: "Category", type: "select", options: opts("general", "announcement", "urgent", "holiday", "exam"), default: "general", list: true },
      { name: "body", label: "Message", type: "textarea", required: true, max: 4000, full: true },
      { name: "isPinned", label: "Pin to top", type: "checkbox", list: true },
      { name: "expiresAt", label: "Expires on", type: "datetime" },
      { name: "notifyStudents", label: "Send as notification to all active students", type: "checkbox" },
    ],
  },
  exam_events: {
    key: "exam_events", title: "Exam Calendar", singular: "Exam", description: "Upcoming competitive exams & deadlines for students", perm: "engagement.manage",
    orderBy: "examDate", orderDir: "asc", search: ["title", "organisation"], studentVisible: true,
    fields: [
      { name: "title", label: "Exam", type: "text", required: true, list: true },
      { name: "organisation", label: "Conducting body", type: "text", list: true },
      { name: "examDate", label: "Exam date", type: "date", required: true, list: true },
      { name: "applicationDeadline", label: "Application deadline", type: "date", list: true },
      { name: "link", label: "Official link", type: "url" },
      { name: "notes", label: "Notes", type: "textarea", full: true },
    ],
  },
  study_materials: {
    key: "study_materials", title: "Study Material & PYQs", singular: "Material", description: "Upload study material, important PDFs and previous year question papers", perm: "engagement.manage",
    orderBy: "createdAt", search: ["title", "subject", "exam"], studentVisible: true,
    fields: [
      { name: "title", label: "Title", type: "text", required: true, list: true },
      { name: "kind", label: "Type", type: "select", options: [{ value: "material", label: "Study material" }, { value: "pdf", label: "Important PDF" }, { value: "pyq", label: "Previous year paper" }], default: "material", list: true },
      { name: "subject", label: "Subject", type: "text", list: true },
      { name: "exam", label: "Exam", type: "text", list: true },
      { name: "year", label: "Year", type: "number", min: 1990, max: 2100 },
      { name: "fileUrl", label: "PDF file", type: "file", upload: "pdf" },
      { name: "externalUrl", label: "Or external link", type: "url" },
      { name: "description", label: "Description", type: "textarea", full: true },
    ],
  },
  holidays: {
    key: "holidays", title: "Holidays", singular: "Holiday", description: "Closed days block QR entry and are shown to students", perm: "operations.manage",
    orderBy: "date", orderDir: "asc", search: ["name"], studentVisible: true,
    fields: [
      { name: "name", label: "Holiday", type: "text", required: true, list: true },
      { name: "date", label: "Date", type: "date", required: true, list: true },
      { name: "isClosed", label: "Library closed", type: "checkbox", default: true, list: true },
    ],
  },
  maintenance_logs: {
    key: "maintenance_logs", title: "Maintenance Log", singular: "Maintenance entry", description: "Track repairs and upkeep", perm: "operations.manage",
    orderBy: "loggedAt", search: ["title", "area"],
    fields: [
      { name: "title", label: "Issue / work", type: "text", required: true, list: true },
      { name: "area", label: "Area", type: "text", list: true },
      { name: "status", label: "Status", type: "select", options: opts("open", "in_progress", "done"), default: "open", list: true },
      { name: "cost", label: "Cost (₹)", type: "money", list: true },
      { name: "loggedAt", label: "Date", type: "date", list: true },
      { name: "description", label: "Details", type: "textarea", full: true },
    ],
  },
  expenses: {
    key: "expenses", title: "Expenses", singular: "Expense", description: "Electricity, rent, internet, salaries and other expenses", perm: "operations.manage",
    orderBy: "expenseDate", search: ["category", "note"],
    fields: [
      { name: "category", label: "Category", type: "select", options: opts("electricity", "rent", "internet", "salary", "newspaper", "maintenance", "water", "cleaning", "stationery", "other"), required: true, list: true },
      { name: "amount", label: "Amount (₹)", type: "money", required: true, list: true },
      { name: "expenseDate", label: "Date", type: "date", required: true, list: true },
      { name: "mode", label: "Paid via", type: "select", options: opts("cash", "upi", "bank_transfer", "card"), default: "cash", list: true },
      { name: "note", label: "Note", type: "text", list: true, full: true },
    ],
  },
  visitors: {
    key: "visitors", title: "Visitors", singular: "Visitor", description: "Enquiries and visitor log", perm: "operations.manage",
    orderBy: "inAt", search: ["name", "mobile", "purpose"],
    fields: [
      { name: "name", label: "Name", type: "text", required: true, list: true },
      { name: "mobile", label: "Mobile", type: "tel", list: true },
      { name: "purpose", label: "Purpose", type: "select", options: opts("admission_enquiry", "parent_visit", "delivery", "maintenance", "other"), required: true, list: true },
      { name: "inAt", label: "In time", type: "datetime", list: true },
      { name: "outAt", label: "Out time", type: "datetime", list: true },
    ],
  },
  quotes: {
    key: "quotes", title: "Motivation Quotes", singular: "Quote", description: "Daily motivation shown on the student dashboard", perm: "engagement.manage",
    orderBy: "createdAt", search: ["text", "author"], studentVisible: true,
    fields: [
      { name: "text", label: "Quote", type: "textarea", required: true, list: true, full: true },
      { name: "author", label: "Author", type: "text", list: true },
    ],
  },
  newspapers: {
    key: "newspapers", title: "Newspapers", singular: "Newspaper", description: "Daily newspapers available in the library", perm: "books.manage", readPerm: ["books.view"], feature: "books",
    orderBy: "name", orderDir: "asc", search: ["name", "language"], studentVisible: true,
    fields: [
      { name: "name", label: "Newspaper", type: "text", required: true, list: true },
      { name: "language", label: "Language", type: "select", options: opts("Hindi", "English", "Urdu", "Other"), default: "Hindi", list: true },
      { name: "copies", label: "Copies", type: "number", min: 1, default: 1, list: true },
      { name: "availableDays", label: "Available days", type: "weekdays", default: [0, 1, 2, 3, 4, 5, 6] },
      { name: "subscriptionValidTill", label: "Subscription valid till", type: "date", list: true },
      { name: "isActive", label: "Active", type: "checkbox", default: true, list: true },
    ],
  },
  magazines: {
    key: "magazines", title: "Magazines", singular: "Magazine", description: "Magazines and periodicals", perm: "books.manage", readPerm: ["books.view"], feature: "books",
    orderBy: "issueDate", search: ["name", "category"], studentVisible: true,
    fields: [
      { name: "name", label: "Magazine", type: "text", required: true, list: true },
      { name: "category", label: "Category", type: "text", list: true },
      { name: "publication", label: "Publication", type: "text", list: true },
      { name: "issueDate", label: "Issue date", type: "date", list: true },
      { name: "copies", label: "Copies", type: "number", min: 1, default: 1, list: true },
    ],
  },
  branches: {
    key: "branches", title: "Branches", singular: "Branch", description: "Multi-branch management", perm: "branches.manage", feature: "multi_branch",
    orderBy: "createdAt", orderDir: "asc", search: ["name"],
    fields: [
      { name: "name", label: "Branch name", type: "text", required: true, list: true },
      { name: "address", label: "Address", type: "text", list: true, full: true },
      { name: "phone", label: "Phone", type: "tel", list: true },
      { name: "isActive", label: "Active", type: "checkbox", default: true, list: true },
    ],
  },
  scanner_devices: {
    key: "scanner_devices", title: "Scanner Devices", singular: "Device", description: "Name each phone/tablet used for scanning so scans are traceable", perm: "settings.manage",
    orderBy: "createdAt", orderDir: "asc", search: ["name"],
    fields: [
      { name: "name", label: "Device name", type: "text", required: true, list: true },
      { name: "isActive", label: "Active", type: "checkbox", default: true, list: true },
    ],
  },
};
