# Granth: multi-tenant library & study-room SaaS

Granth is a platform for paid reading libraries and study rooms in India. Every library gets its own
**separate PostgreSQL database** and database role. The platform's own data lives in a central control database.

| Surface | URL | Who |
|---|---|---|
| Marketing site + library sign-up | `/`, `/register` | public |
| Super Admin platform | `/admin` | platform staff |
| Library panel (owner + staff) | `/l/<slug>/dashboard` | library owner, manager, receptionist, accountant, librarian, attendance operator, or custom roles |
| Entrance display (rotating QR) | `/l/<slug>/gate` | a tablet/TV at the door |
| Student portal (installable PWA) | `/l/<slug>/student` | students |

## Quick start (development)

Requirements: Node 22+, PostgreSQL 16 (with `pg_dump`/`pg_restore` on PATH for backups).

```bash
npm install
```

```bash
cp .env.example .env
```

Edit `.env`: set the two database URLs plus SESSION_SECRET and MASTER_ENCRYPTION_KEY (`openssl rand -base64 48`).

```bash
npm run db:migrate
```

```bash
npm run db:seed
```

```bash
npm run dev
```

Run the background jobs (reminders, auto check-out, news, backups) in a second terminal:

```bash
npm run worker
```

`db:seed` always creates the platform defaults: subscription plans, news sources and the Super Admin.
With `ENABLE_DEMO_SEED=true` **and** `NODE_ENV` other than `production`, it also creates two demo
libraries with realistic sample data. Demo data is never created in production.

### Demo accounts (development only)

| Role | Where | Login | Password |
|---|---|---|---|
| Super Admin | `/admin/login` | `admin@granth.local` | `Admin@12345` |
| Owner, Saraswati Library | `/l/saraswati/login` | `9876500001` | `Owner@12345` |
| Owner, Gyandeep Study Point | `/l/gyandeep/login` | `9876500002` | `Owner@12345` |
| Staff (receptionist / attendance operator / accountant) | same | `9811100001..3` (saraswati), `9822200001..3` (gyandeep) | `Staff@12345` |
| Student | `/l/saraswati/student/login` | `9811110000` | `Student@12345` |
| Student | `/l/gyandeep/student/login` | `9822210000` | `Student@12345` |

Students can also log in with an OTP. With `SMS_PROVIDER=console` in development, the OTP is printed in
the server log and shown on the login screen.

## Scripts

| Command | What it does |
|---|---|
| `npm run db:migrate` | migrate the control DB, then every tenant DB (`-- --tenant <slug>` for one) |
| `npm run db:seed` | platform defaults (+ demo libraries in development) |
| `npm run worker` | scheduled jobs; `npm run worker -- --run=<job>` runs one job once |
| `npm run backup` | `pg_dump` of the control DB and every library DB |
| `npm run restore -- --tenant <slug> --file <dump> --yes` | restore one library without touching the others |
| `npm run tenant:drop -- --tenant <slug> --confirm <slug>` | permanently delete a library's database (CLI only) |
| `npm test` | tenant-isolation and workflow tests against a running, seeded server |
| `npm run test:ui` | renders every page as every role in a headless browser (needs Playwright) |
| `npm run typecheck` | TypeScript check |

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system design, tenancy model, database design, modules
- [docs/SECURITY.md](docs/SECURITY.md): tenant isolation, RBAC, audit, payments, privacy
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): Linux VPS deployment (Docker Compose or systemd + Nginx)
- [docs/BACKUP.md](docs/BACKUP.md): backups, off-site copies, restore and disaster recovery
- [docs/INTEGRATIONS.md](docs/INTEGRATIONS.md): SMTP, SMS, WhatsApp, Razorpay, AI and news (which need paid keys)
- [docs/TESTING.md](docs/TESTING.md): automated and manual test plan
- [docs/ROADMAP.md](docs/ROADMAP.md): assumptions, known limitations, next steps
