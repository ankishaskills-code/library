# Architecture

## Overview

```
                    ┌──────────────── Next.js 15 (App Router, one process) ──────────────────┐
 Browser / PWA ───▶ │ middleware (CSRF origin check)                                          │
                    │ Server Components (pages)  ──┐                                          │
                    │ /api/t/[slug]/[...path] ─────┼─▶ auth/context: resolve tenant ─▶ session │
                    │ /api/admin/[...path]   ──────┘      ─▶ RBAC ─▶ feature gate ─▶ service  │
                    └─────────┬───────────────────────────────────────┬──────────────────────┘
                              │                                       │
                     control DB (granth_control)          tenant DBs (granth_t_<slug>_xxxx)
                     tenants, subscriptions, admins,       one database + one LOGIN role per library
                     news, quizzes, support, audit         students, fees, attendance, seats, books …
                              ▲                                       ▲
                    worker process (node-cron, IST): reminders, expiries, auto check-out,
                    news collection + AI enrichment, quizzes, subscription expiry, nightly backups
```

- **Stack:**
  - Next.js 15 / React 19 / TypeScript.
  - Tailwind CSS v4.
  - PostgreSQL 16 through **Drizzle ORM** and node-postgres.
  - zod for validation.
  - pdfkit (receipts, ID cards, monthly PDF) and exceljs (exports).
  - html5-qrcode (camera scanning) and node-cron (worker).
- **Why Drizzle instead of Prisma:** a database per tenant means thousands of dynamic connection
  pools. Drizzle is a thin, schema-typed layer over `pg` with no generated client or engine process.
  It runs the same SQL migrations against any tenant database at provisioning time, which is the core requirement.
  Prisma's per-datasource client model makes dynamic tenants awkward.
- **One codebase, two processes:** `web` (Next.js) and `worker` (`npm run worker`). Both are stateless
  apart from the uploads directory (`STORAGE_DIR`) and the backups directory (`BACKUP_DIR`).

## Multi-tenancy model

| Concern | Implementation |
|---|---|
| Data separation | Each library has its own database `granth_t_<slug>_<rand>`, owned by its own role `…_app` (LOGIN, no superuser/createdb/createrole). `REVOKE ALL ON DATABASE … FROM PUBLIC`, so other tenant roles cannot even connect. |
| Credentials | Each tenant role's random password is stored **AES-256-GCM encrypted** with `MASTER_ENCRYPTION_KEY` in `tenants.db_password_enc`. |
| Connections | `src/server/db/tenant.ts` keeps an LRU cache of `pg` pools keyed by tenant (`TENANT_POOL_CACHE`, `TENANT_POOL_MAX`). |
| Provisioning | `src/server/db/provision.ts`: create role → create database → lock schema → run tenant migrations → seed defaults (roles, plans, templates, settings, seat layout, owner). It is idempotent and resumable; the Super Admin can retry a failed provisioning. |
| Migrations | `drizzle/control/*` and `drizzle/tenant/*`. `npm run db:migrate` applies the control migrations, then loops over every tenant and records `schema_version` per tenant. |
| Request routing | Each tenant API URL carries the slug (`/api/t/<slug>/…`). `resolveTenant(slug)` loads the tenant from the control DB and rejects suspended, unprovisioned or unknown tenants. It then opens the session **from that tenant's database**. A cookie from library A is not a session row in library B's database, so it cannot authenticate there. |
| Cookies | `g_staff_<slug>`, `g_stu_<slug>`, `g_admin`: httpOnly, SameSite=Lax, Secure on https. The token is random; only its SHA-256 hash is stored. |

## Database design

**Control DB tables:**
- Platform admins and sessions: `platform_admins`, `platform_sessions`.
- Tenants and their billing: `subscription_plans`, `tenants`, `subscriptions`, `subscription_payments`, `tenant_stats` (aggregates only).
- Support: `support_access_grants`, `support_tickets`.
- Platform settings and audit: `platform_announcements`, `global_settings`, `platform_audit_logs`, `job_runs`.
- Shared content: `news_sources`, `news_articles`, `quizzes`, `quiz_questions`.

**Tenant DB tables, by area:**

| Area | Tables |
|---|---|
| Config | `settings` (JSON per key), `branches` |
| People & access | `roles` (permission arrays), `staff`, `sessions`, `otp_codes`, `audit_logs` |
| Students | `students` (+ `qr_token`, notification prefs, consent timestamp), `student_documents` |
| Membership | `membership_plans`, `memberships` (status `upcoming/active/expired/cancelled`, renewal chain) |
| Seats | `floors`, `seats`, `seat_allocations`, protected by an `EXCLUDE USING gist (seat_id WITH =, daterange WITH &&)` constraint, so the database itself prevents double allocation |
| Attendance | `scanner_devices`, `attendance_sessions` (unique partial index: one open session per student), `attendance_scans` (raw log) |
| Money | `charges` → `payment_allocations` ← `payments` → `refunds` |
| Messaging | `notification_templates`, `notifications` (in-app), `notification_logs` (every channel attempt, with dedupe key) |
| Content & ops | `books`, `book_issues`, `newspapers`, `magazines`, `notices`, `exam_events`, `feedback`, `study_materials`, `holidays`, `maintenance_logs`, `expenses`, `visitors`, `quotes`, `saved_articles`, `quiz_attempts`, `study_sessions` |

### Money model

- **Amounts:** stored as `numeric(12,2)` and computed in integer paise.
- **Charges:** a charge (membership fee, admission, deposit, late fee, other) has `amount`, `discount`, `paid_amount` and a status.
- **Payments:** allocated FIFO to the oldest open charges. Any excess is **advance credit**
  (`payments.unallocated`), applied automatically to the next charge, for example on renewal.
- **Refunds:** consume advance credit first, then reverse allocations newest-first, which re-opens those charges.
- **Online payments:** only recorded after a server-side Razorpay signature check, or a webhook with a valid
  HMAC signature. A payment is **never** marked successful on the client's word.
- **Receipts:** each receipt has a sequential per-library number and a PDF.

### Attendance model

- **Student QR:** `GRANTH:S:<slug>:<qr_token>`. The token is random and per student, and can be rotated, which invalidates lost cards.
- **Gate QR:** `GRANTH:G:<slug>:<window>:<hmac>`. It rotates every N seconds and is signed with a key derived per tenant.
  A student scans it from the portal to check in. Screenshots expire.
- **Scan toggles entry and exit.**
  - Duplicate scans within `duplicateScanSeconds` are ignored.
  - Scans outside opening hours and scans for expired memberships are refused or flagged, as configured.
  - Open sessions are auto-closed after closing time.
- **Corrections** need a reason and are written to the audit log.

## Modules (source map)

| Path | Contents |
|---|---|
| `src/server/db/` | schemas, tenant pool cache, provisioning |
| `src/server/auth/` | sessions, `resolveTenant`, `requireStaff/Student/Admin` |
| `src/server/services/` | business logic: students, fees, attendance, seats, books, staff, plans, notify, news, reports, documents, gateway, tenants … |
| `src/server/adapters/` | provider-independent adapters: messaging (SMTP/MSG91/Twilio/Meta WhatsApp/console), AI (OpenAI-compatible/Gemini/none), payments (Razorpay). RSS news collection lives in `services/news.ts` |
| `src/server/api/` | small router + tenant and admin route tables (each route declares its permission) |
| `src/lib/` | shared types: permissions, features, resource definitions, time (IST) helpers |
| `src/app/` | pages: `/admin`, `/l/[slug]/dashboard`, `/l/[slug]/student`, `/l/[slug]/gate`, `/register` |
| `src/worker/` | cron schedule, jobs, backup |
| `scripts/` | migrate, seed, backup, restore, drop-tenant |
| `tests/` | HTTP tests for tenant isolation and workflows |

## Subscription & feature gating

- **Plans:** subscription plans (Starter / Professional / Business, editable by the Super Admin) define:
  - limits: students, staff, branches, plans;
  - feature flags (`src/lib/features.ts`).
- **Enforcement on the server:**
  - `requireFeature` / `hasFeature` gate the features.
  - `requireWritable` puts a library into read-only mode once its subscription ends plus `SUBSCRIPTION_GRACE_DAYS` (default 3; the worker marks it expired).
  - Students can still view their own data in read-only mode.
- **The UI** hides gated features, but enforcement is always on the server.

## Current affairs pipeline

1. The worker fetches **RSS feeds configured by the Super Admin** (legitimate sources only; no scraping). It
   de-duplicates by URL hash and normalised title.
2. If an AI provider is configured, it writes a neutral summary in English and Hindi, key points,
   exam relevance and up to 3 MCQs, **using only the article's own text**. Outputs are marked
   `ai_generated`, and the status stays `pending_review`.
3. A platform editor reviews, edits and publishes. Only published items reach students. Each one
   always shows its source name, date and link, with the label "AI-assisted summary · reviewed".
4. Daily and weekly quizzes are built from published MCQs and also need publishing. A monthly
   compilation PDF is generated on demand.
