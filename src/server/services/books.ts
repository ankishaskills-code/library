import "server-only";
import { and, asc, desc, eq, ilike, isNull, lt, or, sql } from "drizzle-orm";
import { z } from "zod";
import { t, TenantDb } from "../db/tenant";
import { badRequest, conflict, notFound, pickProvided } from "../http";
import { addDays, today } from "@/lib/time";
import type { StaffContext } from "../auth/context";
import { audit } from "./audit";

const opt = z.string().trim().max(300).optional().nullable().transform((v) => v || null);
export const bookSchema = z.object({
  title: z.string().trim().min(1).max(250), author: opt, publisher: opt, category: opt,
  isbn: z.string().trim().max(20).optional().nullable().transform((v) => v || null).refine((v) => !v || /^[0-9Xx-]{10,17}$/.test(v), "Invalid ISBN"),
  imageUrl: opt, quantity: z.coerce.number().int().min(0).max(10000), rackNumber: opt, description: z.string().max(3000).optional().nullable(),
  isReferenceOnly: z.boolean().default(false), lowStockThreshold: z.coerce.number().int().min(0).default(0),
});

export async function listBooks(db: TenantDb, q?: string, filter?: string) {
  const conds = [];
  if (q) conds.push(or(ilike(t.books.title, `%${q}%`), ilike(t.books.author, `%${q}%`), ilike(t.books.isbn, `%${q}%`), ilike(t.books.category, `%${q}%`)));
  if (filter === "low") conds.push(sql`${t.books.available} <= ${t.books.lowStockThreshold}`);
  if (filter === "reference") conds.push(eq(t.books.isReferenceOnly, true));
  return db.select().from(t.books).where(conds.length ? and(...conds) : undefined).orderBy(asc(t.books.title)).limit(1000);
}

export async function createBook(ctx: StaffContext, input: unknown) {
  const d = bookSchema.parse(input);
  const [b] = await ctx.db.insert(t.books).values({ ...d, available: d.quantity }).returning();
  await audit(ctx, "book.created", "book", b.id, { title: b.title });
  return b;
}

/** Quantity changes adjust available copies by the same delta, never below copies currently issued. */
export async function updateBook(ctx: StaffContext, id: string, input: unknown) {
  const d = pickProvided(bookSchema.partial().parse(input), input);
  return ctx.db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.books).where(eq(t.books.id, id)).for("update");
    if (!b) throw notFound("Book not found");
    const set: Partial<typeof t.books.$inferInsert> = { ...d };
    if (d.quantity !== undefined) {
      const issued = b.quantity - b.available;
      if (d.quantity < issued) throw badRequest(`${issued} copies are currently issued; quantity cannot be less than that`);
      set.available = d.quantity - issued;
    }
    const [u] = await tx.update(t.books).set(set).where(eq(t.books.id, id)).returning();
    await audit(ctx, "book.updated", "book", id, { fields: Object.keys(d) });
    return u;
  });
}

export async function deleteBook(ctx: StaffContext, id: string) {
  const [open] = await ctx.db.select({ id: t.bookIssues.id }).from(t.bookIssues).where(and(eq(t.bookIssues.bookId, id), isNull(t.bookIssues.returnedAt))).limit(1);
  if (open) throw conflict("This book has copies issued. Receive them back first.");
  await ctx.db.delete(t.books).where(eq(t.books.id, id));
  await audit(ctx, "book.deleted", "book", id);
}

export const issueSchema = z.object({ bookId: z.string().uuid(), studentId: z.string().uuid(), days: z.coerce.number().int().min(1).max(90).default(7), note: z.string().max(200).optional() });

export async function issueBook(ctx: StaffContext, input: z.infer<typeof issueSchema>) {
  const d = issueSchema.parse(input);
  const issue = await ctx.db.transaction(async (tx) => {
    const [b] = await tx.select().from(t.books).where(eq(t.books.id, d.bookId)).for("update");
    if (!b) throw notFound("Book not found");
    if (b.isReferenceOnly) throw badRequest("Reference-only books cannot be issued (read in library only)");
    if (b.available <= 0) throw conflict("No copies available");
    const [s] = await tx.select().from(t.students).where(eq(t.students.id, d.studentId));
    if (!s || s.status !== "active") throw badRequest("Student is not active");
    const [dup] = await tx.select({ id: t.bookIssues.id }).from(t.bookIssues).where(and(eq(t.bookIssues.bookId, d.bookId), eq(t.bookIssues.studentId, d.studentId), isNull(t.bookIssues.returnedAt)));
    if (dup) throw conflict("Student already has this book");
    await tx.update(t.books).set({ available: b.available - 1 }).where(eq(t.books.id, b.id));
    const [i] = await tx.insert(t.bookIssues).values({ bookId: b.id, studentId: d.studentId, dueDate: addDays(today(), d.days), issuedBy: ctx.staff.id, note: d.note }).returning();
    return i;
  });
  await audit(ctx, "book.issued", "book", d.bookId, { studentId: d.studentId, issueId: issue.id });
  return issue;
}

export async function returnBook(ctx: StaffContext, issueId: string) {
  await ctx.db.transaction(async (tx) => {
    const [i] = await tx.select().from(t.bookIssues).where(eq(t.bookIssues.id, issueId)).for("update");
    if (!i) throw notFound();
    if (i.returnedAt) throw conflict("Already returned");
    await tx.update(t.bookIssues).set({ returnedAt: new Date(), returnedTo: ctx.staff.id }).where(eq(t.bookIssues.id, issueId));
    await tx.update(t.books).set({ available: sql`${t.books.available} + 1` }).where(eq(t.books.id, i.bookId));
  });
  await audit(ctx, "book.returned", "book_issue", issueId);
}

export async function openIssues(db: TenantDb, overdueOnly = false) {
  return db.select({ issue: t.bookIssues, book: { id: t.books.id, title: t.books.title }, student: { id: t.students.id, fullName: t.students.fullName, studentCode: t.students.studentCode } })
    .from(t.bookIssues).innerJoin(t.books, eq(t.books.id, t.bookIssues.bookId)).innerJoin(t.students, eq(t.students.id, t.bookIssues.studentId))
    .where(and(isNull(t.bookIssues.returnedAt), overdueOnly ? lt(t.bookIssues.dueDate, today()) : undefined)).orderBy(asc(t.bookIssues.dueDate));
}

export async function recentReturns(db: TenantDb) {
  return db.select({ issue: t.bookIssues, book: { title: t.books.title }, student: { fullName: t.students.fullName } })
    .from(t.bookIssues).innerJoin(t.books, eq(t.books.id, t.bookIssues.bookId)).innerJoin(t.students, eq(t.students.id, t.bookIssues.studentId))
    .where(sql`${t.bookIssues.returnedAt} is not null`).orderBy(desc(t.bookIssues.returnedAt)).limit(30);
}
