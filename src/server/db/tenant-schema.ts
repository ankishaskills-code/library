/**
 * TENANT DATABASE SCHEMA
 * Every library gets its own PostgreSQL database with exactly these tables.
 * Nothing here references other tenants — isolation is physical, not by tenant_id column.
 */
import {
  pgTable, uuid, text, integer, boolean, timestamp, jsonb, numeric, date, uniqueIndex, index, serial,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

const ts = (name: string) => timestamp(name, { withTimezone: true });
const money = (name: string) => numeric(name, { precision: 12, scale: 2 });

export const settings = pgTable("settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const branches = pgTable("branches", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  address: text("address"),
  phone: text("phone"),
  isMain: boolean("is_main").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const roles = pgTable("roles", {
  id: uuid("id").primaryKey().defaultRandom(),
  key: text("key").notNull(),
  name: text("name").notNull(),
  permissions: jsonb("permissions").$type<string[]>().notNull().default([]),
  isSystem: boolean("is_system").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("roles_key_uq").on(t.key)]);

export const staff = pgTable("staff", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email"),
  mobile: text("mobile").notNull(),
  passwordHash: text("password_hash").notNull(),
  roleId: uuid("role_id").notNull().references(() => roles.id),
  branchId: uuid("branch_id").references(() => branches.id),
  isOwner: boolean("is_owner").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  lastLoginAt: ts("last_login_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("staff_mobile_uq").on(t.mobile), uniqueIndex("staff_email_uq").on(t.email)]);

export const sessions = pgTable("sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userType: text("user_type").notNull(), // staff | student
  userId: uuid("user_id").notNull(),
  tokenHash: text("token_hash").notNull(),
  expiresAt: ts("expires_at").notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  /** set when a platform admin uses an owner-approved support grant */
  supportGrantId: uuid("support_grant_id"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("sessions_token_uq").on(t.tokenHash), index("sessions_user_idx").on(t.userType, t.userId)]);

export const otpCodes = pgTable("otp_codes", {
  id: uuid("id").primaryKey().defaultRandom(),
  mobile: text("mobile").notNull(),
  codeHash: text("code_hash").notNull(),
  purpose: text("purpose").notNull().default("student_login"),
  attempts: integer("attempts").notNull().default(0),
  expiresAt: ts("expires_at").notNull(),
  consumedAt: ts("consumed_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("otp_mobile_idx").on(t.mobile, t.createdAt)]);

// ---------------------------------------------------------------------------
// Students & memberships
// ---------------------------------------------------------------------------
export const students = pgTable("students", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentCode: text("student_code").notNull(),
  fullName: text("full_name").notNull(),
  photoUrl: text("photo_url"),
  mobile: text("mobile").notNull(),
  whatsapp: text("whatsapp"),
  email: text("email"),
  dob: date("dob"),
  gender: text("gender"),
  address: text("address"),
  city: text("city"),
  guardianName: text("guardian_name"),
  guardianMobile: text("guardian_mobile"),
  emergencyContact: text("emergency_contact"),
  enrollmentDate: date("enrollment_date").notNull().default(sql`CURRENT_DATE`),
  /** pending (online registration awaiting approval) | active | inactive | left */
  status: text("status").notNull().default("active"),
  branchId: uuid("branch_id").references(() => branches.id),
  passwordHash: text("password_hash"),
  /** random secret embedded in the student QR; rotating it invalidates old ID cards */
  qrToken: text("qr_token").notNull(),
  idVerified: boolean("id_verified").notNull().default(false),
  notifyPrefs: jsonb("notify_prefs").$type<{ email: boolean; sms: boolean; whatsapp: boolean; inApp: boolean }>()
    .notNull().default({ email: true, sms: true, whatsapp: true, inApp: true }),
  /** explicit opt-in required for WhatsApp/SMS marketing-type messages */
  messagingConsentAt: ts("messaging_consent_at"),
  source: text("source").notNull().default("staff"), // staff | online
  notes: text("notes"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("students_code_uq").on(t.studentCode),
  uniqueIndex("students_qr_uq").on(t.qrToken),
  index("students_mobile_idx").on(t.mobile),
  index("students_name_idx").on(t.fullName),
  index("students_status_idx").on(t.status),
]);

export const studentDocuments = pgTable("student_documents", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // aadhaar | photo_id | admission_form | other
  fileUrl: text("file_url").notNull(),
  fileName: text("file_name").notNull(),
  uploadedBy: uuid("uploaded_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const membershipPlans = pgTable("membership_plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  description: text("description"),
  durationDays: integer("duration_days").notNull(),
  fee: money("fee").notNull(),
  admissionFee: money("admission_fee").notNull().default("0"),
  securityDeposit: money("security_deposit").notNull().default("0"),
  dailyHours: numeric("daily_hours", { precision: 4, scale: 1 }), // null = unlimited
  entryStart: text("entry_start"), // HH:MM
  entryEnd: text("entry_end"),
  /** any | ac | non_ac */
  seatCategory: text("seat_category").notNull().default("any"),
  /** fixed | flexible */
  seatMode: text("seat_mode").notNull().default("flexible"),
  /** full | morning | evening | night | custom */
  shift: text("shift").notNull().default("full"),
  isRenewable: boolean("is_renewable").notNull().default(true),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const memberships = pgTable("memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").notNull().references(() => membershipPlans.id),
  planName: text("plan_name").notNull(), // snapshot
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  fee: money("fee").notNull(),
  shift: text("shift").notNull().default("full"),
  dailyHours: numeric("daily_hours", { precision: 4, scale: 1 }),
  entryStart: text("entry_start"),
  entryEnd: text("entry_end"),
  /** active | expired | cancelled | upcoming */
  status: text("status").notNull().default("active"),
  autoRenew: boolean("auto_renew").notNull().default(false),
  renewedFromId: uuid("renewed_from_id"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("memberships_student_idx").on(t.studentId), index("memberships_end_idx").on(t.endDate, t.status)]);

// ---------------------------------------------------------------------------
// Seats
// ---------------------------------------------------------------------------
export const floors = pgTable("floors", {
  id: uuid("id").primaryKey().defaultRandom(),
  branchId: uuid("branch_id").references(() => branches.id),
  name: text("name").notNull(),
  layoutImageUrl: text("layout_image_url"),
  gridCols: integer("grid_cols").notNull().default(10),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const seats = pgTable("seats", {
  id: uuid("id").primaryKey().defaultRandom(),
  floorId: uuid("floor_id").notNull().references(() => floors.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  room: text("room"),
  category: text("category").notNull().default("non_ac"), // ac | non_ac
  /** active | maintenance | disabled */
  status: text("status").notNull().default("active"),
  posX: integer("pos_x").notNull().default(0),
  posY: integer("pos_y").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("seats_floor_code_uq").on(t.floorId, t.code)]);

/**
 * Seat allocations. An EXCLUDE constraint (added in a custom migration) guarantees that
 * no seat is double-booked for overlapping dates within the same shift.
 */
export const seatAllocations = pgTable("seat_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  seatId: uuid("seat_id").notNull().references(() => seats.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").references(() => students.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").references(() => memberships.id, { onDelete: "set null" }),
  shift: text("shift").notNull().default("full"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  /** allocated | reserved */
  kind: text("kind").notNull().default("allocated"),
  /** active | released */
  status: text("status").notNull().default("active"),
  note: text("note"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("seat_alloc_seat_idx").on(t.seatId), index("seat_alloc_student_idx").on(t.studentId)]);

// ---------------------------------------------------------------------------
// Attendance
// ---------------------------------------------------------------------------
export const scannerDevices = pgTable("scanner_devices", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  lastSeenAt: ts("last_seen_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const attendanceSessions = pgTable("attendance_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  sessionDate: date("session_date").notNull(),
  entryAt: ts("entry_at").notNull(),
  exitAt: ts("exit_at"),
  durationMinutes: integer("duration_minutes"),
  entryMethod: text("entry_method").notNull().default("qr"), // qr | gate_qr | manual
  exitMethod: text("exit_method"),
  entryBy: uuid("entry_by"),
  exitBy: uuid("exit_by"),
  entryDevice: text("entry_device"),
  exitDevice: text("exit_device"),
  isLate: boolean("is_late").notNull().default(false),
  isEarlyExit: boolean("is_early_exit").notNull().default(false),
  /** open | closed | auto_closed | corrected */
  status: text("status").notNull().default("open"),
  correctionNote: text("correction_note"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  // A student can only ever have ONE open session — enforced by the database.
  uniqueIndex("attendance_one_open_uq").on(t.studentId).where(sql`status = 'open'`),
  index("attendance_date_idx").on(t.sessionDate),
  index("attendance_student_date_idx").on(t.studentId, t.sessionDate),
]);

/** Raw log of every scan attempt, including rejected ones — forensic trail against manipulation. */
export const attendanceScans = pgTable("attendance_scans", {
  id: serial("id").primaryKey(),
  studentId: uuid("student_id"),
  rawCode: text("raw_code"),
  result: text("result").notNull(), // entry | exit | rejected | duplicate
  reason: text("reason"),
  staffId: uuid("staff_id"),
  device: text("device"),
  ip: text("ip"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("attendance_scans_created_idx").on(t.createdAt)]);

// ---------------------------------------------------------------------------
// Fees & payments
// ---------------------------------------------------------------------------
export const charges = pgTable("charges", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  membershipId: uuid("membership_id").references(() => memberships.id, { onDelete: "set null" }),
  /** admission | membership | monthly | deposit | additional | late_fee */
  type: text("type").notNull(),
  description: text("description").notNull(),
  amount: money("amount").notNull(),
  discount: money("discount").notNull().default("0"),
  paidAmount: money("paid_amount").notNull().default("0"),
  dueDate: date("due_date").notNull(),
  /** unpaid | partial | paid | waived | cancelled */
  status: text("status").notNull().default("unpaid"),
  lateFeeAppliedAt: ts("late_fee_applied_at"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("charges_student_idx").on(t.studentId), index("charges_due_idx").on(t.dueDate, t.status)]);

export const payments = pgTable("payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  txnId: text("txn_id").notNull(),
  receiptNo: integer("receipt_no"),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "restrict" }),
  amount: money("amount").notNull(),
  /** cash | upi | bank_transfer | card | online */
  mode: text("mode").notNull(),
  reference: text("reference"),
  /** pending | success | failed | refunded | partially_refunded */
  status: text("status").notNull().default("success"),
  gateway: text("gateway"),
  gatewayOrderId: text("gateway_order_id"),
  gatewayPaymentId: text("gateway_payment_id"),
  /** amount not yet allocated to any charge = advance / credit */
  unallocated: money("unallocated").notNull().default("0"),
  refundedAmount: money("refunded_amount").notNull().default("0"),
  notes: text("notes"),
  receivedBy: uuid("received_by"),
  paidAt: ts("paid_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("payments_txn_uq").on(t.txnId),
  uniqueIndex("payments_receipt_uq").on(t.receiptNo),
  uniqueIndex("payments_gateway_order_uq").on(t.gatewayOrderId),
  index("payments_student_idx").on(t.studentId),
  index("payments_paid_idx").on(t.paidAt),
]);

export const paymentAllocations = pgTable("payment_allocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id, { onDelete: "cascade" }),
  chargeId: uuid("charge_id").notNull().references(() => charges.id, { onDelete: "cascade" }),
  amount: money("amount").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const refunds = pgTable("refunds", {
  id: uuid("id").primaryKey().defaultRandom(),
  paymentId: uuid("payment_id").notNull().references(() => payments.id),
  amount: money("amount").notNull(),
  mode: text("mode").notNull(),
  reason: text("reason").notNull(),
  refundedBy: uuid("refunded_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------
export const notificationTemplates = pgTable("notification_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  event: text("event").notNull(),
  channel: text("channel").notNull(), // in_app | email | sms | whatsapp
  subject: text("subject"),
  body: text("body").notNull(),
  /** provider template id (needed for WhatsApp Business / DLT-registered SMS) */
  providerTemplateId: text("provider_template_id"),
  isEnabled: boolean("is_enabled").notNull().default(true),
  updatedAt: ts("updated_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("notif_tpl_event_channel_uq").on(t.event, t.channel)]);

export const notifications = pgTable("notifications", {
  id: uuid("id").primaryKey().defaultRandom(),
  recipientType: text("recipient_type").notNull(), // student | staff
  recipientId: uuid("recipient_id").notNull(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  link: text("link"),
  readAt: ts("read_at"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("notifications_recipient_idx").on(t.recipientType, t.recipientId, t.createdAt)]);

export const notificationLogs = pgTable("notification_logs", {
  id: serial("id").primaryKey(),
  event: text("event").notNull(),
  channel: text("channel").notNull(),
  studentId: uuid("student_id"),
  recipient: text("recipient"),
  /** queued | sent | failed | skipped */
  status: text("status").notNull(),
  provider: text("provider"),
  providerRef: text("provider_ref"),
  error: text("error"),
  /** idempotency key, e.g. expiry_3d:<membershipId> — prevents duplicate reminders */
  dedupeKey: text("dedupe_key"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("notif_logs_created_idx").on(t.createdAt), uniqueIndex("notif_logs_dedupe_uq").on(t.dedupeKey, t.channel)]);

// ---------------------------------------------------------------------------
// Books & reading resources
// ---------------------------------------------------------------------------
export const books = pgTable("books", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  author: text("author"),
  publisher: text("publisher"),
  category: text("category"),
  isbn: text("isbn"),
  imageUrl: text("image_url"),
  quantity: integer("quantity").notNull().default(1),
  available: integer("available").notNull().default(1),
  rackNumber: text("rack_number"),
  description: text("description"),
  isReferenceOnly: boolean("is_reference_only").notNull().default(false),
  lowStockThreshold: integer("low_stock_threshold").notNull().default(0),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("books_title_idx").on(t.title)]);

export const bookIssues = pgTable("book_issues", {
  id: uuid("id").primaryKey().defaultRandom(),
  bookId: uuid("book_id").notNull().references(() => books.id, { onDelete: "cascade" }),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  issuedAt: ts("issued_at").notNull().defaultNow(),
  dueDate: date("due_date").notNull(),
  returnedAt: ts("returned_at"),
  issuedBy: uuid("issued_by"),
  returnedTo: uuid("returned_to"),
  note: text("note"),
}, (t) => [index("book_issues_open_idx").on(t.bookId, t.returnedAt)]);

export const newspapers = pgTable("newspapers", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  language: text("language").notNull().default("Hindi"),
  availableDays: jsonb("available_days").$type<number[]>().notNull().default([0, 1, 2, 3, 4, 5, 6]),
  subscriptionValidTill: date("subscription_valid_till"),
  copies: integer("copies").notNull().default(1),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const magazines = pgTable("magazines", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  category: text("category"),
  publication: text("publication"),
  issueDate: date("issue_date"),
  copies: integer("copies").notNull().default(1),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Communication & engagement
// ---------------------------------------------------------------------------
export const notices = pgTable("notices", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  category: text("category").notNull().default("general"), // general | announcement | urgent | holiday | exam
  isPinned: boolean("is_pinned").notNull().default(false),
  publishAt: ts("publish_at").notNull().defaultNow(),
  expiresAt: ts("expires_at"),
  notifyStudents: boolean("notify_students").notNull().default(false),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const examEvents = pgTable("exam_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  organisation: text("organisation"),
  examDate: date("exam_date").notNull(),
  applicationDeadline: date("application_deadline"),
  link: text("link"),
  notes: text("notes"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const feedback = pgTable("feedback", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
  kind: text("kind").notNull().default("feedback"), // feedback | complaint
  category: text("category"),
  subject: text("subject").notNull(),
  message: text("message").notNull(),
  rating: integer("rating"),
  status: text("status").notNull().default("open"), // open | in_progress | resolved | closed
  response: text("response"),
  respondedBy: uuid("responded_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const studyMaterials = pgTable("study_materials", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  /** material | pdf | pyq */
  kind: text("kind").notNull().default("material"),
  subject: text("subject"),
  exam: text("exam"),
  year: integer("year"),
  fileUrl: text("file_url"),
  externalUrl: text("external_url"),
  description: text("description"),
  uploadedBy: uuid("uploaded_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const holidays = pgTable("holidays", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  date: date("date").notNull(),
  isClosed: boolean("is_closed").notNull().default(true),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("holidays_date_uq").on(t.date)]);

export const maintenanceLogs = pgTable("maintenance_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  area: text("area"),
  description: text("description"),
  cost: money("cost").notNull().default("0"),
  status: text("status").notNull().default("open"), // open | in_progress | done
  loggedAt: date("logged_at").notNull().default(sql`CURRENT_DATE`),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const expenses = pgTable("expenses", {
  id: uuid("id").primaryKey().defaultRandom(),
  category: text("category").notNull(), // electricity | rent | internet | salary | newspaper | maintenance | other
  amount: money("amount").notNull(),
  expenseDate: date("expense_date").notNull(),
  mode: text("mode").notNull().default("cash"),
  note: text("note"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("expenses_date_idx").on(t.expenseDate)]);

export const visitors = pgTable("visitors", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  mobile: text("mobile"),
  purpose: text("purpose").notNull(),
  inAt: ts("in_at").notNull().defaultNow(),
  outAt: ts("out_at"),
  convertedStudentId: uuid("converted_student_id"),
  createdBy: uuid("created_by"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

export const quotes = pgTable("quotes", {
  id: uuid("id").primaryKey().defaultRandom(),
  text: text("text").notNull(),
  author: text("author"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Student engagement with platform current-affairs content (ids reference control DB)
// ---------------------------------------------------------------------------
export const savedArticles = pgTable("saved_articles", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  articleId: uuid("article_id").notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("saved_articles_uq").on(t.studentId, t.articleId)]);

export const quizAttempts = pgTable("quiz_attempts", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  quizId: uuid("quiz_id").notNull(),
  quizTitle: text("quiz_title").notNull(),
  score: integer("score").notNull(),
  total: integer("total").notNull(),
  answers: jsonb("answers").$type<Record<string, number>>().notNull(),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("quiz_attempts_uq").on(t.studentId, t.quizId)]);

export const studySessions = pgTable("study_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  minutes: integer("minutes").notNull(),
  label: text("label"),
  createdAt: ts("created_at").notNull().defaultNow(),
});

// ---------------------------------------------------------------------------
// Audit
// ---------------------------------------------------------------------------
export const auditLogs = pgTable("audit_logs", {
  id: serial("id").primaryKey(),
  actorType: text("actor_type").notNull(), // staff | student | system | platform_support
  actorId: text("actor_id"),
  actorName: text("actor_name"),
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  data: jsonb("data"),
  ip: text("ip"),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [index("audit_created_idx").on(t.createdAt), index("audit_entity_idx").on(t.entity, t.entityId)]);
