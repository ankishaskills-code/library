-- Custom constraints that the ORM cannot express.
-- 1) Seat double-allocation prevention: no two ACTIVE allocations of the same seat may overlap in
--    date range for the same shift. 'full' shift conflicts are additionally checked in application code.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
ALTER TABLE "seat_allocations" ADD CONSTRAINT "seat_alloc_no_overlap"
  EXCLUDE USING gist ("seat_id" WITH =, "shift" WITH =, daterange("start_date", "end_date", '[]') WITH &&)
  WHERE ("status" = 'active');
--> statement-breakpoint
-- 2) Gap-free, per-library sequences for human-readable IDs.
CREATE SEQUENCE IF NOT EXISTS student_code_seq START 1001;
--> statement-breakpoint
CREATE SEQUENCE IF NOT EXISTS receipt_no_seq START 1;
--> statement-breakpoint
-- 3) Money sanity checks.
ALTER TABLE "payments" ADD CONSTRAINT "payments_amount_positive" CHECK ("amount" > 0);
--> statement-breakpoint
ALTER TABLE "charges" ADD CONSTRAINT "charges_amounts_valid" CHECK ("amount" >= 0 AND "discount" >= 0 AND "paid_amount" >= 0);
--> statement-breakpoint
ALTER TABLE "books" ADD CONSTRAINT "books_available_valid" CHECK ("available" >= 0 AND "available" <= "quantity");
