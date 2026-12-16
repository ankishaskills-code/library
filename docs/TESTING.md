# Testing

## Automated tests

The suites drive the **real HTTP API** of a running, seeded server, using two demo libraries:
`saraswati` and `gyandeep`.

```bash
npm run build && npm start
```

In another terminal (`TEST_BASE_URL` defaults to `http://localhost:3000`):

```bash
npm test
```

**Requirements:**
- `NODE_ENV` other than production when seeding, with `ENABLE_DEMO_SEED=true`.
- The test process reads `.env`, so it can connect to PostgreSQL directly for the DB-level isolation check.

The workflow tests temporarily set the library's hours to 00:00–23:59 and the duplicate-scan window to
10 s, and restore both afterwards.
They create uniquely named students each run, so they can be re-run.

### `tests/isolation.test.ts`: tenant isolation

| Test | Proves |
|---|---|
| DB level | Library A's DB role cannot connect to library B's database; it gets `permission denied`. |
| Staff session | A's staff cookie is rejected by B's API, including a cookie renamed to B's cookie name. |
| Cross-tenant IDs | A student or payment ID from A gives 404 on B, for read, rotate-QR and update. |
| QR | A's student QR scanned at B is rejected ("different library"); rewriting the slug gives "unknown QR". |
| Student session | A student cannot use staff APIs or another library, and cannot download another student's receipt. |
| Platform admin | An admin session gets 401 on tenant APIs; the health view contains no student data. |
| RBAC | The attendance operator sees no mobile numbers and cannot record payments; the receptionist cannot refund or manage staff. |
| CSRF | A POST from a foreign origin, or with no origin, gets 403. |

### `tests/workflows.test.ts`: business workflows

| Test | Covers |
|---|---|
| Enrollment | A student, membership, charges and a free seat are created together. |
| Portal password | Staff sets a student's password (validated, audited); the student logs in with it; the other library gets 404. |
| QR attendance | Entry, then a duplicate inside the window is ignored, then exit after the window. |
| Correction | A reason is required (422); the correction appears in the audit log. |
| Fees | Partial payment, overpayment becoming advance credit, the receipt PDF, a refund taken from credit. |
| Renewal | Starts the day after the current end; status `upcoming`; advance credit is applied automatically. |
| Seats | A second allocation of the same seat for overlapping dates gives 409 (database EXCLUDE constraint). |
| Online payment | No gateway gives 400; a forged checkout signature gives 400; an unsigned webhook is rejected. Nothing is marked paid. |

**Last run:** 16/16 passing.

Backup and restore were also verified:
- a library was restored over a modified copy;
- a library was restored onto a server where its database **and** role had been dropped;
- the full suite was run against the restored database.

### `tests/ui-smoke.cjs`: every page, every role (browser)

```bash
npm run test:ui
```

It opens every page in a headless browser as each of these:
- the owner, receptionist, attendance operator and accountant;
- a student (phone-sized viewport);
- the Super Admin;
- an anonymous visitor.

It fails on any HTTP error, error boundary or browser console error.
Run `node tests/ui-smoke.cjs all` with `SHOTS_DIR=…` to also save screenshots.

It needs Playwright with Chromium. It is not a package dependency, so install it where you run the test:

```bash
npm i -D playwright && npx playwright install chromium
```

This test found and fixed a class of bugs the API tests cannot see: Server Components passing callbacks to
Client Components. Last run: all pages pass. Modal flows were checked by hand in the browser (collect a fee →
receipt opens and the modal closes; create a plan).

## Manual test plan (UI)

1. **Registration:** `/register`, the 8-step form. The Super Admin approves in Admin → Libraries, and the
   database is provisioned. The owner logs in at `/l/<slug>/login`.
2. **Library setup:**
   - Settings: branding colour and logo, hours, UPI ID.
   - Plans: edit the defaults and add one.
   - Seats: add a floor, then bulk-add seats.
3. **Enroll a student** with a plan, a seat and a part payment. Check the student profile tabs and print the ID card.
4. **Attendance:**
   - On a phone, open Attendance → Scanner and scan the ID-card QR: entry, then exit.
   - Open `/l/<slug>/gate` on a second screen. The student scans it from the portal (Attendance → Scan entrance QR).
5. **Fees:** collect the remaining due, download the receipt, refund part of it, check Fees → Dues.
6. **Student portal** at `/l/<slug>/student/login`:
   - OTP login (the dev OTP is shown).
   - Install as an app ("Add to Home screen").
   - Check the home screen, attendance heatmap, fees, news, quiz, timer and feedback.
7. **Renewal:** renew from the profile. The new membership starts after the old one, and the seat is kept.
8. **Staff:**
   - Create a receptionist and log in as them. Fees → Refund is absent, and calling the API directly gives 403.
   - Create a custom role.
9. **Reports:** export each report as CSV, Excel and PDF.
10. **Current affairs:**
    1. Admin → Jobs → run `news-collect` (with AI configured, run `news-enrich`).
    2. Review and publish in Admin → News.
    3. The student sees the item with its source.
11. **Subscription:**
    - Admin → Subscriptions: assign a plan that lacks `seats`. The seat menu disappears, and the API gives 402.
    - Let the plan expire: the library becomes read-only.
12. **Support access:**
    1. Admin requests access.
    2. The owner approves it in Billing & support.
    3. The admin opens a support session and gets restricted permissions. Every action is audited.
    4. The owner revokes it, and the session ends.
