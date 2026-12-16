import "server-only";
import { sql } from "drizzle-orm";
import type { TenantDb } from "../db/tenant";
import type { Column, Row } from "../exports";
import type { Permission } from "@/lib/permissions";

export interface ReportDef { key: string; title: string; description: string; perm: Permission; advanced?: boolean; columns: Column[]; run: (db: TenantDb, from: string, to: string) => Promise<Row[]> }

const rows = async (db: TenantDb, q: ReturnType<typeof sql>) => (await db.execute(q)).rows as Row[];

export const REPORTS: ReportDef[] = [
  {
    key: "daily_attendance", title: "Daily Attendance", description: "Every entry/exit session in the period", perm: "attendance.view",
    columns: [{ key: "session_date", header: "Date", format: "date" }, { key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "entry_at", header: "Entry", format: "datetime", width: 1.4 }, { key: "exit_at", header: "Exit", format: "datetime", width: 1.4 }, { key: "duration", header: "Minutes", format: "number" }, { key: "flags", header: "Flags", width: 1.4 }],
    run: (db, from, to) => rows(db, sql`select a.session_date::text, s.student_code, s.full_name, a.entry_at, a.exit_at, a.duration_minutes as duration,
      concat_ws(', ', case when a.is_late then 'late' end, case when a.is_early_exit then 'early exit' end, case when a.status <> 'closed' then a.status end, case when a.entry_method <> 'qr' then a.entry_method end) as flags
      from attendance_sessions a join students s on s.id = a.student_id where a.session_date between ${from} and ${to} order by a.entry_at`),
  },
  {
    key: "student_attendance", title: "Student-wise Attendance & Study Hours", description: "Days present, total and average study hours per student", perm: "attendance.view",
    columns: [{ key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "days", header: "Days present", format: "number" }, { key: "hours", header: "Total hours", format: "number" }, { key: "avg_hours", header: "Avg hrs/day", format: "number" }, { key: "late", header: "Late", format: "number" }, { key: "early", header: "Early exits", format: "number" }],
    run: (db, from, to) => rows(db, sql`select s.student_code, s.full_name, count(distinct a.session_date)::int as days,
      round(coalesce(sum(a.duration_minutes),0)/60.0, 1) as hours, round(coalesce(sum(a.duration_minutes),0)/60.0/greatest(count(distinct a.session_date),1), 1) as avg_hours,
      count(*) filter (where a.is_late)::int as late, count(*) filter (where a.is_early_exit)::int as early
      from students s left join attendance_sessions a on a.student_id = s.id and a.session_date between ${from} and ${to}
      where s.status = 'active' group by s.id order by hours desc`),
  },
  {
    key: "absentees", title: "Absence Report", description: "Active members with no attendance in the selected period", perm: "attendance.view",
    columns: [{ key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "mobile", header: "Mobile" }, { key: "last_visit", header: "Last visit", format: "date" }],
    run: (db, from, to) => rows(db, sql`select s.student_code, s.full_name, s.mobile, (select max(session_date)::text from attendance_sessions x where x.student_id = s.id) as last_visit
      from students s where s.status = 'active' and exists (select 1 from memberships m where m.student_id = s.id and m.status in ('active','upcoming') and m.end_date >= ${from})
      and not exists (select 1 from attendance_sessions a where a.student_id = s.id and a.session_date between ${from} and ${to}) order by s.full_name`),
  },
  {
    key: "active_students", title: "Active Students", description: "Students with status active and their current membership", perm: "students.view",
    columns: [{ key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "mobile", header: "Mobile" }, { key: "plan_name", header: "Plan", width: 1.5 }, { key: "end_date", header: "Valid till", format: "date" }, { key: "seat", header: "Seat" }],
    run: (db) => rows(db, sql`select s.student_code, s.full_name, s.mobile, m.plan_name, m.end_date::text,
      (select st.code from seat_allocations sa join seats st on st.id = sa.seat_id where sa.student_id = s.id and sa.status='active' and current_date between sa.start_date and sa.end_date limit 1) as seat
      from students s left join lateral (select * from memberships mm where mm.student_id = s.id and mm.status <> 'cancelled' order by end_date desc limit 1) m on true
      where s.status = 'active' order by s.full_name`),
  },
  {
    key: "inactive_students", title: "Inactive / Left Students", description: "Students marked inactive or left", perm: "students.view",
    columns: [{ key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "mobile", header: "Mobile" }, { key: "status", header: "Status" }, { key: "updated_at", header: "Updated", format: "date" }],
    run: (db) => rows(db, sql`select student_code, full_name, mobile, status, updated_at from students where status in ('inactive','left') order by updated_at desc`),
  },
  {
    key: "new_admissions", title: "New Admissions", description: "Students enrolled in the period", perm: "students.view",
    columns: [{ key: "enrollment_date", header: "Date", format: "date" }, { key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "mobile", header: "Mobile" }, { key: "source", header: "Source" }, { key: "plan_name", header: "First plan", width: 1.5 }],
    run: (db, from, to) => rows(db, sql`select s.enrollment_date::text, s.student_code, s.full_name, s.mobile, s.source,
      (select plan_name from memberships m where m.student_id = s.id order by start_date asc limit 1) as plan_name
      from students s where s.enrollment_date between ${from} and ${to} order by s.enrollment_date`),
  },
  {
    key: "membership_expiry", title: "Membership Expiry", description: "Memberships ending within the period (renewal follow-up list)", perm: "students.view",
    columns: [{ key: "end_date", header: "Expires", format: "date" }, { key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 2 }, { key: "mobile", header: "Mobile" }, { key: "plan_name", header: "Plan", width: 1.5 }, { key: "renewed", header: "Renewed?" }],
    run: (db, from, to) => rows(db, sql`select m.end_date::text, s.student_code, s.full_name, s.mobile, m.plan_name,
      case when exists (select 1 from memberships n where n.student_id = s.id and n.start_date > m.end_date - 1 and n.status <> 'cancelled' and n.id <> m.id) then 'yes' else 'no' end as renewed
      from memberships m join students s on s.id = m.student_id where m.status in ('active','expired') and m.end_date between ${from} and ${to} order by m.end_date`),
  },
  {
    key: "fee_collection", title: "Fee Collection", description: "All payments received in the period", perm: "reports.finance",
    columns: [{ key: "paid_at", header: "Date", format: "datetime", width: 1.4 }, { key: "receipt_no", header: "Receipt" }, { key: "txn_id", header: "Transaction ID", width: 1.6 }, { key: "full_name", header: "Student", width: 1.8 }, { key: "mode", header: "Mode" }, { key: "amount", header: "Amount", format: "money" }, { key: "refunded_amount", header: "Refunded", format: "money" }, { key: "received_by", header: "Received by" }],
    run: (db, from, to) => rows(db, sql`select p.paid_at, p.receipt_no, p.txn_id, s.full_name, p.mode, p.amount, p.refunded_amount, st.name as received_by
      from payments p join students s on s.id = p.student_id left join staff st on st.id = p.received_by
      where p.status in ('success','refunded','partially_refunded') and (p.paid_at at time zone 'Asia/Kolkata')::date between ${from} and ${to} order by p.paid_at`),
  },
  {
    key: "monthly_revenue", title: "Monthly Revenue vs Expenses", description: "Net collection and expenses per month", perm: "reports.finance",
    columns: [{ key: "month", header: "Month" }, { key: "collection", header: "Collection", format: "money" }, { key: "refunds", header: "Refunds", format: "money" }, { key: "expenses", header: "Expenses", format: "money" }, { key: "net", header: "Net", format: "money" }],
    run: (db, from, to) => rows(db, sql`with months as (select generate_series(date_trunc('month', ${from}::date), date_trunc('month', ${to}::date), interval '1 month') m)
      select to_char(m, 'Mon YYYY') as month,
        (select coalesce(sum(amount),0) from payments p where p.status in ('success','refunded','partially_refunded') and date_trunc('month', p.paid_at at time zone 'Asia/Kolkata') = m) as collection,
        (select coalesce(sum(r.amount),0) from refunds r where date_trunc('month', r.created_at at time zone 'Asia/Kolkata') = m) as refunds,
        (select coalesce(sum(amount),0) from expenses e where date_trunc('month', e.expense_date) = m) as expenses,
        (select coalesce(sum(amount),0) from payments p where p.status in ('success','refunded','partially_refunded') and date_trunc('month', p.paid_at at time zone 'Asia/Kolkata') = m)
          - (select coalesce(sum(r.amount),0) from refunds r where date_trunc('month', r.created_at at time zone 'Asia/Kolkata') = m)
          - (select coalesce(sum(amount),0) from expenses e where date_trunc('month', e.expense_date) = m) as net
      from months order by m`),
  },
  {
    key: "payment_modes", title: "Payment Mode Report", description: "Collection split by payment mode", perm: "reports.finance",
    columns: [{ key: "mode", header: "Mode" }, { key: "count", header: "Payments", format: "number" }, { key: "total", header: "Total", format: "money" }],
    run: (db, from, to) => rows(db, sql`select mode, count(*)::int as count, sum(amount - refunded_amount) as total from payments
      where status in ('success','partially_refunded') and (paid_at at time zone 'Asia/Kolkata')::date between ${from} and ${to} group by mode order by total desc`),
  },
  {
    key: "pending_fees", title: "Pending & Overdue Fees", description: "Outstanding dues by charge (overdue first)", perm: "fees.view",
    columns: [{ key: "due_date", header: "Due", format: "date" }, { key: "student_code", header: "ID" }, { key: "full_name", header: "Student", width: 1.8 }, { key: "mobile", header: "Mobile" }, { key: "description", header: "For", width: 2 }, { key: "outstanding", header: "Outstanding", format: "money" }, { key: "overdue_days", header: "Days overdue", format: "number" }],
    run: (db) => rows(db, sql`select c.due_date::text, s.student_code, s.full_name, s.mobile, c.description, (c.amount - c.discount - c.paid_amount) as outstanding,
      greatest(current_date - c.due_date, 0) as overdue_days from charges c join students s on s.id = c.student_id
      where c.status in ('unpaid','partial') order by c.due_date`),
  },
  {
    key: "seat_occupancy", title: "Seat Occupancy", description: "Current status of every seat", perm: "seats.view",
    columns: [{ key: "floor", header: "Floor" }, { key: "code", header: "Seat" }, { key: "category", header: "Type" }, { key: "status", header: "Status" }, { key: "student", header: "Allocated to", width: 2 }, { key: "shift", header: "Shift" }, { key: "end_date", header: "Until", format: "date" }],
    run: (db) => rows(db, sql`select f.name as floor, s.code, s.category, s.status, st.full_name as student, a.shift, a.end_date::text
      from seats s join floors f on f.id = s.floor_id
      left join seat_allocations a on a.seat_id = s.id and a.status = 'active' and current_date between a.start_date and a.end_date
      left join students st on st.id = a.student_id order by f.sort_order, s.code`),
  },
  {
    key: "books_inventory", title: "Books Inventory", description: "Stock, availability and low-stock flags", perm: "books.view",
    columns: [{ key: "title", header: "Title", width: 2.5 }, { key: "author", header: "Author", width: 1.5 }, { key: "category", header: "Category" }, { key: "rack_number", header: "Rack" }, { key: "quantity", header: "Qty", format: "number" }, { key: "available", header: "Available", format: "number" }, { key: "flag", header: "Flag" }],
    run: (db) => rows(db, sql`select title, author, category, rack_number, quantity, available,
      concat_ws(', ', case when is_reference_only then 'reference' end, case when available <= low_stock_threshold then 'low stock' end) as flag from books order by title`),
  },
  {
    key: "staff_activity", title: "Staff Activity", description: "Audit trail of staff actions", perm: "audit.view",
    columns: [{ key: "created_at", header: "When", format: "datetime", width: 1.4 }, { key: "actor_name", header: "Staff", width: 1.3 }, { key: "action", header: "Action", width: 1.6 }, { key: "entity", header: "Entity" }, { key: "ip", header: "IP" }],
    run: (db, from, to) => rows(db, sql`select created_at, coalesce(actor_name, actor_type) as actor_name, action, entity, ip from audit_logs
      where (created_at at time zone 'Asia/Kolkata')::date between ${from} and ${to} order by created_at desc limit 5000`),
  },
  {
    key: "expenses", title: "Expenses", description: "Expense entries in the period", perm: "reports.finance",
    columns: [{ key: "expense_date", header: "Date", format: "date" }, { key: "category", header: "Category" }, { key: "amount", header: "Amount", format: "money" }, { key: "mode", header: "Mode" }, { key: "note", header: "Note", width: 2 }],
    run: (db, from, to) => rows(db, sql`select expense_date::text, category, amount, mode, note from expenses where expense_date between ${from} and ${to} order by expense_date`),
  },
];

export const getReport = (key: string) => REPORTS.find((r) => r.key === key);

/** Dashboard analytics (last 30 days). */
export async function dashboardSeries(db: TenantDb, todayStr: string) {
  const attendance = (await db.execute<{ day: string; visits: number; hours: number }>(sql`
    with d as (select generate_series(${todayStr}::date - 13, ${todayStr}::date, interval '1 day')::date as day)
    select to_char(d.day, 'DD Mon') as day, (select count(distinct student_id) from attendance_sessions a where a.session_date = d.day)::int as visits,
      (select round(coalesce(sum(duration_minutes),0)/60.0) from attendance_sessions a where a.session_date = d.day)::int as hours
    from d order by d.day`)).rows;
  const revenue = (await db.execute<{ month: string; collection: number; expenses: number }>(sql`
    with m as (select generate_series(date_trunc('month', ${todayStr}::date) - interval '5 months', date_trunc('month', ${todayStr}::date), interval '1 month') m)
    select to_char(m, 'Mon') as month,
      (select coalesce(sum(amount - refunded_amount),0) from payments p where p.status in ('success','partially_refunded') and date_trunc('month', p.paid_at at time zone 'Asia/Kolkata') = m)::float as collection,
      (select coalesce(sum(amount),0) from expenses e where date_trunc('month', e.expense_date) = m)::float as expenses
    from m order by m`)).rows;
  const hourly = (await db.execute<{ hour: string; entries: number }>(sql`
    select lpad(extract(hour from entry_at at time zone 'Asia/Kolkata')::text, 2, '0') || ':00' as hour, count(*)::int as entries
    from attendance_sessions where session_date > ${todayStr}::date - 30 group by 1 order by 1`)).rows;
  const plans = (await db.execute<{ name: string; count: number }>(sql`
    select plan_name as name, count(*)::int as count from memberships where status = 'active' group by plan_name order by count desc limit 8`)).rows;
  return { attendance, revenue, hourly, plans };
}
