# Security model

## Tenant isolation (defence in depth)

1. **Database level.**
   - Each library is a separate PostgreSQL database with its own LOGIN role.
   - `CONNECT` is revoked from PUBLIC, so library A's role cannot connect to library B's database.
     This is verified by `tests/isolation.test.ts`.
   - The application user for tenant pools is the tenant's own role, never the provisioning role.
2. **Request level.**
   - Every tenant API path carries the slug. `resolveTenant` resolves it against the control DB first,
     then reads the session **from that tenant's database**.
   - A session token from another library simply does not exist there, so the request gets 401.
   - Record IDs from another library resolve to 404, because the queries run against a different database.
3. **QR codes.**
   - Student QR payloads carry the library slug and a random per-student token.
   - A QR from library A scanned at library B is rejected.
   - The gate QR is HMAC-signed with a per-tenant key and expires every rotation window.
4. **Files.**
   - Private uploads (photos, documents) live under `priv:<tenantId>/…`.
   - They are served only through `/api/t/<slug>/files/…` after staff or student authentication of that tenant.
   - Services reject file references that point at another tenant's prefix.
5. **No frontend-only checks.**
   - Every API route declares its required permission and every service re-checks it.
   - The UI hiding a button is cosmetic.

## Authentication

| | |
|---|---|
| Passwords | bcrypt (cost 12). Minimum 8 characters with letters and numbers. |
| Sessions | 256-bit random tokens in httpOnly, SameSite=Lax cookies (Secure when `APP_URL` is https). Only a SHA-256 hash is stored. TTL: staff 12 h, student 30 d, admin 8 h. Changing a password revokes the user's other sessions. |
| Student OTP | 6 digits, stored as a keyed hash, 10-minute expiry. Sending is limited to 3 per number per 10 min and verification attempts are limited. Shown on screen only in development with the console SMS provider. |
| Rate limiting | Login and OTP endpoints are limited per IP and per identifier. The limiter is **in-memory per process**; behind several app instances, also add Nginx `limit_req` (see DEPLOYMENT.md). |
| CSRF | Middleware rejects non-GET `/api/*` requests whose `Origin`/`Referer` is not `APP_URL`. Webhooks and cron are exempt but authenticated by signature or secret. |

## Authorization (RBAC)

- **Permissions** are listed in `src/lib/permissions.ts`.
- **Roles:** the default roles are Owner, Manager, Receptionist, Attendance Operator, Accountant and Librarian.
  Owners can create custom roles.
- **No escalation:** a non-owner cannot grant a permission they do not hold. Only the owner can edit the owner account.
- **`students.basic`** (e.g. attendance operators) returns only name, code, photo and status: no mobile,
  address or documents. Credential fields (`password_hash`) are never returned by any API.

## Super Admin & private student data

- **No routine access.** The Super Admin panel shows tenant metadata, subscription state and **aggregate**
  counts (`tenant_stats`). It never reads student rows.
- **Support access needs owner approval.**
  1. Support access is requested from the admin panel with a reason.
  2. The **library owner must approve** it (Library → Billing & support).
  3. It is time-limited and can be revoked at any moment.
- **Support sessions are restricted.**
  - They have no refund, fee-collection, staff-management or student-editing permissions.
  - The request, approval, session start and every action are written to the platform audit log
    **and** the library's own audit log.

## Audit logging

- **Library actions:** staff actions on students, fees, refunds, attendance corrections, settings, roles, seat
  changes and support access go to the tenant `audit_logs`, with actor, IP and before/after data.
  The owner sees them under Audit log.
- **Platform actions:** approvals, suspensions, plan changes and support grants go to `platform_audit_logs`.

## Payments

- **Online payments** are created as gateway orders and recorded as **successful only after**:
  - the Razorpay checkout signature (`order_id|payment_id`, HMAC-SHA256 with the key secret) verifies on the server
    **and** a server-side fetch of the payment from Razorpay confirms the order ID and a captured/authorized status, **or**
  - a webhook arrives at `/api/webhooks/razorpay/<slug>` with a valid `X-Razorpay-Signature` over the raw body.

  Both paths are idempotent on the gateway payment ID.
- **UPI QR / deep link:** UPI payments outside the gateway cannot be verified automatically. The student
  sees a note, and staff confirm the payment manually after checking their bank app.
- **Gateway keys:** each library's secret is AES-256-GCM encrypted at rest, never sent to the browser,
  and never returned by any API (only a "configured" flag).

## Secrets

- **Storage:** all secrets come from environment variables (`.env`, never committed) or are encrypted in the database.
  Nothing is hard-coded.
- **Browser exposure:** no `NEXT_PUBLIC_*` variables carry secrets.
- **Rotating `MASTER_ENCRYPTION_KEY`** makes stored tenant DB passwords and gateway secrets unreadable.
  Treat it like a root key: back it up separately from the database backups.

## Messaging consent

- Students control their in-app, email, SMS and WhatsApp preferences in the portal.
- SMS and WhatsApp are only sent when the student has given **messaging consent**; the timestamp is recorded.
- Every attempt is logged with a dedupe key, so a job re-run never double-sends.
- Indian DLT registration for commercial SMS is the library's or platform's responsibility; see INTEGRATIONS.md.

## Content integrity (current affairs)

- **Sources:** only RSS feeds and APIs whose terms allow it. No scraping.
- **AI use:** AI receives only the article text and is instructed not to add facts.
- **Review:** output is unpublished until a human reviews it, and every item displays its source.
- **When AI is off:** with `AI_PROVIDER=none`, no AI text is generated at all; editors can still publish headlines with links.

## HTTP hardening

- **Security headers:** `X-Frame-Options: DENY`, `nosniff`, a strict Referrer-Policy, and a Permissions-Policy
  that allows the camera on the same origin only (for the scanner). `poweredByHeader` is off.
- **At the proxy:** add HSTS and a CSP at Nginx (see DEPLOYMENT.md).

## Reporting a vulnerability

Email the platform operator. Do not open public issues for security bugs.
