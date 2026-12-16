/**
 * CONTROL DATABASE SCHEMA
 * Platform-level data only: tenants, subscriptions, platform admins, global config,
 * the shared news / current-affairs service, and platform audit logs.
 * NO student or tenant-private operational data lives here.
 */
import {
  pgTable, uuid, text, integer, boolean, timestamp, jsonb, numeric, date, uniqueIndex, index, serial,
} from "drizzle-orm/pg-core";

export const platformAdmins = pgTable("platform_admins", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull(),
  passwordHash: text("password_hash").notNull(),
  role: text("role").notNull().default("super_admin"), // super_admin | support | content_reviewer
  isActive: boolean("is_active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("platform_admins_email_uq").on(t.email)]);

export const platformSessions = pgTable("platform_sessions", {
  id: uuid("id").primaryKey().defaultRandom(),
  adminId: uuid("admin_id").notNull().references(() => platformAdmins.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("platform_sessions_token_uq").on(t.tokenHash)]);

export const subscriptionPlans = pgTable("subscription_plans", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  /** price in INR per billing cycle: { monthly, quarterly, half_yearly, yearly } */
  prices: jsonb("prices").$type<Record<string, number>>().notNull().default({}),
  maxStudents: integer("max_students").notNull().default(100),
  maxStaff: integer("max_staff").notNull().default(2),
  maxBranches: integer("max_branches").notNull().default(1),
  maxMembershipPlans: integer("max_membership_plans").notNull().default(10),
  features: jsonb("features").$type<string[]>().notNull().default([]),
  trialDays: integer("trial_days").notNull().default(14),
  isActive: boolean("is_active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("subscription_plans_code_uq").on(t.code)]);

export const tenants = pgTable("tenants", {
  id: uuid("id").primaryKey().defaultRandom(),
  libraryCode: text("library_code").notNull(), // human-friendly unique Library ID e.g. LIB-7K3Q9
  slug: text("slug").notNull(), // used in library login URL /l/<slug>
  name: text("name").notNull(),
  ownerName: text("owner_name").notNull(),
  mobile: text("mobile").notNull(),
  email: text("email").notNull(),
  address: text("address").notNull(),
  city: text("city").notNull(),
  state: text("state").notNull(),
  pinCode: text("pin_code").notNull(),
  logoUrl: text("logo_url"),
  coverUrl: text("cover_url"),
  seatCount: integer("seat_count").notNull().default(0),
  openingTime: text("opening_time").notNull().default("06:00"),
  closingTime: text("closing_time").notNull().default("22:00"),
  workingDays: jsonb("working_days").$type<number[]>().notNull().default([0, 1, 2, 3, 4, 5, 6]),
  gstNumber: text("gst_number"),
  /** pending | active | suspended | rejected */
  status: text("status").notNull().default("pending"),
  statusReason: text("status_reason"),
  // ---- tenant database mapping (credentials encrypted at rest with MASTER_ENCRYPTION_KEY) ----
  dbName: text("db_name").notNull(),
  dbUser: text("db_user"),
  dbPasswordEnc: text("db_password_enc"),
  dbHost: text("db_host"),
  dbPort: integer("db_port"),
  /** none | provisioning | ready | failed */
  provisionStatus: text("provision_status").notNull().default("none"),
  provisionError: text("provision_error"),
  schemaVersion: text("schema_version"),
  lastMigratedAt: timestamp("last_migrated_at", { withTimezone: true }),
  /** owner-controlled flag (mirrored from tenant settings) permitting audited support access */
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
}, (t) => [
  uniqueIndex("tenants_slug_uq").on(t.slug),
  uniqueIndex("tenants_code_uq").on(t.libraryCode),
  uniqueIndex("tenants_db_uq").on(t.dbName),
  index("tenants_status_idx").on(t.status),
]);

export const subscriptions = pgTable("subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  planId: uuid("plan_id").notNull().references(() => subscriptionPlans.id),
  /** trial | monthly | quarterly | half_yearly | yearly */
  cycle: text("cycle").notNull(),
  /** trial | active | expired | cancelled */
  status: text("status").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull().default("0"),
  isCurrent: boolean("is_current").notNull().default(true),
  notes: text("notes"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("subscriptions_tenant_idx").on(t.tenantId)]);

export const subscriptionPayments = pgTable("subscription_payments", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  subscriptionId: uuid("subscription_id").references(() => subscriptions.id),
  txnId: text("txn_id").notNull(),
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(),
  mode: text("mode").notNull(),
  reference: text("reference"),
  status: text("status").notNull().default("success"),
  paidAt: timestamp("paid_at", { withTimezone: true }).notNull().defaultNow(),
  recordedBy: uuid("recorded_by"),
}, (t) => [uniqueIndex("subscription_payments_txn_uq").on(t.txnId)]);

/** Aggregated, non-personal tenant statistics refreshed by the worker. */
export const tenantStats = pgTable("tenant_stats", {
  tenantId: uuid("tenant_id").primaryKey().references(() => tenants.id, { onDelete: "cascade" }),
  students: integer("students").notNull().default(0),
  activeStudents: integer("active_students").notNull().default(0),
  staff: integer("staff").notNull().default(0),
  todayAttendance: integer("today_attendance").notNull().default(0),
  monthCollection: numeric("month_collection", { precision: 14, scale: 2 }).notNull().default("0"),
  dbSizeBytes: numeric("db_size_bytes", { precision: 20, scale: 0 }).notNull().default("0"),
  refreshedAt: timestamp("refreshed_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Owner-approved, time-boxed, audited support access to tenant data. */
export const supportAccessGrants = pgTable("support_access_grants", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  adminId: uuid("admin_id").notNull().references(() => platformAdmins.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  /** requested | approved | denied | revoked */
  status: text("status").notNull().default("requested"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const supportTickets = pgTable("support_tickets", {
  id: uuid("id").primaryKey().defaultRandom(),
  tenantId: uuid("tenant_id").notNull().references(() => tenants.id, { onDelete: "cascade" }),
  subject: text("subject").notNull(),
  priority: text("priority").notNull().default("normal"),
  status: text("status").notNull().default("open"), // open | in_progress | resolved | closed
  messages: jsonb("messages").$type<{ by: "tenant" | "platform"; name: string; body: string; at: string }[]>().notNull().default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformAnnouncements = pgTable("platform_announcements", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  body: text("body").notNull(),
  level: text("level").notNull().default("info"), // info | warning | critical
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const globalSettings = pgTable("global_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const platformAuditLogs = pgTable("platform_audit_logs", {
  id: serial("id").primaryKey(),
  actorType: text("actor_type").notNull(), // platform_admin | system | public
  actorId: text("actor_id"),
  action: text("action").notNull(),
  tenantId: uuid("tenant_id"),
  entity: text("entity"),
  entityId: text("entity_id"),
  data: jsonb("data"),
  ip: text("ip"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("platform_audit_created_idx").on(t.createdAt), index("platform_audit_tenant_idx").on(t.tenantId)]);

export const jobRuns = pgTable("job_runs", {
  id: serial("id").primaryKey(),
  job: text("job").notNull(),
  status: text("status").notNull(), // running | success | failed
  details: jsonb("details"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
}, (t) => [index("job_runs_job_idx").on(t.job, t.startedAt)]);

// ---------------------------------------------------------------------------
// Current affairs & news (platform-level shared service)
// ---------------------------------------------------------------------------
export const newsSources = pgTable("news_sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  /** RSS/Atom feed URL or permitted API endpoint */
  url: text("url").notNull(),
  kind: text("kind").notNull().default("rss"), // rss | api
  category: text("category").notNull(),
  language: text("language").notNull().default("en"), // en | hi
  isActive: boolean("is_active").notNull().default(true),
  lastFetchedAt: timestamp("last_fetched_at", { withTimezone: true }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("news_sources_url_uq").on(t.url)]);

export const newsArticles = pgTable("news_articles", {
  id: uuid("id").primaryKey().defaultRandom(),
  sourceId: uuid("source_id").references(() => newsSources.id, { onDelete: "set null" }),
  sourceName: text("source_name").notNull(),
  url: text("url").notNull(),
  urlHash: text("url_hash").notNull(),
  titleKey: text("title_key").notNull(), // normalised title for near-duplicate detection
  title: text("title").notNull(),
  sourceExcerpt: text("source_excerpt"), // description provided by the feed itself
  publishedAt: timestamp("published_at", { withTimezone: true }).notNull(),
  category: text("category").notNull(),
  language: text("language").notNull().default("en"),
  // ---- AI-generated (always labelled as such in UI; requires review before publishing) ----
  summaryEn: text("summary_en"),
  summaryHi: text("summary_hi"),
  keyFacts: jsonb("key_facts").$type<string[]>(),
  examNotes: text("exam_notes"),
  aiModel: text("ai_model"),
  aiStatus: text("ai_status").notNull().default("pending"), // pending | done | failed | skipped
  aiError: text("ai_error"),
  /** draft | approved | rejected */
  status: text("status").notNull().default("draft"),
  isTop: boolean("is_top").notNull().default(false),
  reviewedBy: uuid("reviewed_by"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex("news_articles_url_uq").on(t.urlHash),
  index("news_articles_title_key_idx").on(t.titleKey),
  index("news_articles_pub_idx").on(t.publishedAt),
  index("news_articles_status_idx").on(t.status, t.publishedAt),
]);

export const quizzes = pgTable("quizzes", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull().default("daily"), // daily | weekly
  quizDate: date("quiz_date").notNull(),
  title: text("title").notNull(),
  status: text("status").notNull().default("draft"), // draft | published
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("quizzes_kind_date_uq").on(t.kind, t.quizDate)]);

export const quizQuestions = pgTable("quiz_questions", {
  id: uuid("id").primaryKey().defaultRandom(),
  quizId: uuid("quiz_id").references(() => quizzes.id, { onDelete: "cascade" }),
  articleId: uuid("article_id").references(() => newsArticles.id, { onDelete: "set null" }),
  question: text("question").notNull(),
  questionHi: text("question_hi"),
  options: jsonb("options").$type<string[]>().notNull(),
  optionsHi: jsonb("options_hi").$type<string[]>(),
  correctIndex: integer("correct_index").notNull(),
  explanation: text("explanation"),
  explanationHi: text("explanation_hi"),
  status: text("status").notNull().default("draft"), // draft | approved | rejected
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("quiz_questions_quiz_idx").on(t.quizId)]);
