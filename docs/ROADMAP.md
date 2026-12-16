# Assumptions, limitations & roadmap

## Decisions & assumptions

| Topic | Decision |
|---|---|
| ORM | Drizzle instead of Prisma: it handles dynamic per-tenant connections and SQL migrations cleanly (ARCHITECTURE.md). |
| Tenant addressing | Path-based (`/l/<slug>`, `/api/t/<slug>`). Custom domains or subdomains can be added later by mapping the Host header to a slug in middleware; the isolation logic does not change. |
| Time zone | All business dates are IST (`Asia/Kolkata`). Dates are stored as `date`, timestamps as `timestamptz`. |
| Currency | INR only. Amounts are kept to the paisa and shown as ₹. |
| Student identity | Mobile number per library. The same person at two libraries has two separate, unlinked accounts, which is intentional for privacy. |
| Student login | OTP (needs SMS) or a password the student sets (at self-registration or in Profile after an OTP login). Staff can also set a portal password from the student profile (needed when SMS is not configured). |
| Membership dates | Inclusive. A 30-day plan starting on the 1st ends on the 30th. Renewal starts the day after the current end. |
| Fee allocation | FIFO to the oldest due charge. Excess becomes advance credit. Refunds use credit first. |
| Seats | A seat is allocated per membership period. The database forbids overlaps. Shifts are informational, not separate seat slots. |
| Payments | Each library uses its own Razorpay account. The UPI QR needs manual confirmation (it cannot be verified automatically). |
| SaaS billing | The Super Admin records subscription payments; online SaaS billing is not built yet. |
| AI | Optional, provider-agnostic, human review is mandatory. The platform works fully without AI. |
| News | Only configured RSS feeds; publishers' terms must be checked before enabling a feed. No scraping. |
| File storage | Local disk (`STORAGE_DIR`) behind authenticated routes. Swap for S3 by replacing `src/server/storage.ts`. |
| Demo data | Only when `ENABLE_DEMO_SEED=true` and not production. |
| Languages | UI in English. Current-affairs content in English and Hindi. Full UI i18n is on the roadmap. |

## Known limitations

- **Rate limiting** is in-memory, per process. With several web instances, rely on Nginx `limit_req` or
  move the limiter to Redis or Postgres.
- **Background jobs** run in one worker process (node-cron). Do not run two workers, or jobs run twice.
  Sends are deduplicated, but stats and backups would duplicate. A Postgres advisory-lock leader election is a small follow-up.
- **Tenant pools:** each library keeps a small pool (`TENANT_POOL_MAX`). With hundreds of active libraries, put
  **PgBouncer** (transaction mode) in front of PostgreSQL and raise `max_connections` accordingly.
- **Offline PWA:** the student app shows cached pages offline. The staff scanner needs connectivity, since
  scans are not queued offline.
- **Biometric and RFID attendance** are not implemented. The scan API accepts any reader that types a QR
  payload (HID keyboard-wedge scanners work today).
- **Email/SMS/WhatsApp delivery receipts** from providers are not ingested; the log shows send status only.
- **Online SaaS payments, invoices with GST numbering for the platform, and coupon codes** are not built.

## Roadmap (suggested order)

1. Online subscription billing for libraries (Razorpay subscriptions on the platform account), with GST invoices.
2. Redis-backed rate limiting and job queue (BullMQ) with leader election. A metrics endpoint (Prometheus).
3. Custom domains / subdomains per library, with automatic TLS (Caddy on-demand TLS).
4. Hindi UI (next-intl), then other Indian languages.
5. Offline scan queue for the scanner station. RFID and biometric device integrations.
6. Native app wrappers (TWA for Android) for the student portal, with push notifications (Web Push / FCM).
7. Parent/guardian view and alerts (attendance, dues).
8. Study-group and seat-swap marketplace between students of the same library.
9. Library analytics benchmarks across the platform (aggregated and anonymised; opt-in).
10. S3-compatible storage adapter and point-in-time recovery (WAL archiving with pgBackRest) for large deployments.
