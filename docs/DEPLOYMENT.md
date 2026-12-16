# Deploying on a Linux VPS

- **Target:** a single Ubuntu 24.04 / Debian 12 VPS, 2 vCPU / 4 GB RAM, which comfortably runs
  ~100 small libraries.
- **Scaling:** for more, move PostgreSQL to its own server or a managed service and run several `web`
  instances behind Nginx. The app is stateless apart from `STORAGE_DIR`; put that on shared storage.

Choose **A. Docker Compose** (simplest) or **B. systemd + native PostgreSQL**. Both need the reverse proxy
from section C.

---

## A. Docker Compose

1. Install Docker:

   ```bash
   curl -fsSL https://get.docker.com | sh
   ```

2. Copy the code to the server, e.g. to `/opt/granth`, then create `.env`:

   ```bash
   cd /opt/granth && cp .env.example .env
   ```

3. Edit `.env`. These values matter for compose:

   ```ini
   NODE_ENV=production
   APP_URL=https://app.example.in
   POSTGRES_PASSWORD=<long random>
   CONTROL_DATABASE_URL=postgres://granth:<same password>@db:5432/granth_control
   PROVISION_DATABASE_URL=postgres://granth:<same password>@db:5432/postgres
   TENANT_DB_HOST=db
   SESSION_SECRET=<openssl rand -base64 48>
   MASTER_ENCRYPTION_KEY=<openssl rand -base64 48>
   ENABLE_DEMO_SEED=false
   STORAGE_DIR=/data/storage
   BACKUP_DIR=/data/backups
   ```

4. Build and start:

   ```bash
   docker compose build
   ```

   ```bash
   docker compose up -d db
   ```

   ```bash
   docker compose run --rm migrate
   ```

   ```bash
   docker compose run --rm migrate npm run db:seed
   ```

   ```bash
   docker compose up -d web worker
   ```

   In production the seed **requires** these two values in `.env`. They create the first Super Admin and
   are only used when no admin with that email exists yet. Remove them from `.env` afterwards and change the password after
   the first login:

   ```ini
   SUPERADMIN_EMAIL=you@example.in
   SUPERADMIN_PASSWORD=<strong password>
   ```

**Upgrades:**

```bash
git pull && docker compose build && docker compose run --rm migrate && docker compose up -d web worker
```

Migrations are forward-only and run for the control DB and every library DB.

---

## B. systemd + native PostgreSQL

1. Install PostgreSQL 16, Node 22 and Nginx:

   ```bash
   sudo apt install -y postgresql-16 postgresql-client-16 nginx
   ```

   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash - && sudo apt install -y nodejs
   ```

2. Create the platform role. It needs `CREATEDB CREATEROLE` to provision libraries, but **not** superuser:

   ```bash
   sudo -u postgres psql -c "CREATE ROLE granth LOGIN CREATEDB CREATEROLE PASSWORD 'change-me'"
   ```

   ```bash
   sudo -u postgres psql -c "CREATE DATABASE granth_control OWNER granth"
   ```

3. Create the app user and folders, then build:

   ```bash
   sudo useradd -r -m -d /opt/granth granth
   ```

   ```bash
   sudo mkdir -p /var/lib/granth/storage /var/backups/granth && sudo chown -R granth /var/lib/granth /var/backups/granth
   ```

   Copy the code to `/opt/granth`, create `.env` (as above but with `localhost` hosts,
   `STORAGE_DIR=/var/lib/granth/storage` and `BACKUP_DIR=/var/backups/granth`), then:

   ```bash
   cd /opt/granth && npm ci && npm run build && npm run db:migrate && npm run db:seed
   ```

4. Add `/etc/systemd/system/granth-web.service`:

   ```ini
   [Unit]
   Description=Granth web
   After=network.target postgresql.service

   [Service]
   User=granth
   WorkingDirectory=/opt/granth
   EnvironmentFile=/opt/granth/.env
   ExecStart=/usr/bin/npm start -- -p 3000 -H 127.0.0.1
   Restart=always
   NoNewPrivileges=true
   ProtectSystem=full

   [Install]
   WantedBy=multi-user.target
   ```

5. Add `/etc/systemd/system/granth-worker.service`. It is the same, except:
   - `Description=Granth worker`
   - `ExecStart=/usr/bin/npm run worker`

6. Enable both:

   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now granth-web granth-worker
   ```

**Logs:** `journalctl -u granth-web -f` and `journalctl -u granth-worker -f`.

---

## C. Reverse proxy, TLS and firewall

`/etc/nginx/sites-available/granth`:

```nginx
limit_req_zone $binary_remote_addr zone=auth:10m rate=10r/m;

server {
  server_name app.example.in;
  client_max_body_size 12m;   # photo/document uploads

  add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

  location ~ ^/api/(t/[^/]+/(auth|student/auth)|admin/auth|register) {
    limit_req zone=auth burst=10 nodelay;
    proxy_pass http://127.0.0.1:3000;
    include /etc/nginx/proxy_params;
  }
  location / {
    proxy_pass http://127.0.0.1:3000;
    include /etc/nginx/proxy_params;      # sets Host, X-Real-IP, X-Forwarded-For/Proto
  }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/granth /etc/nginx/sites-enabled/ && sudo nginx -t && sudo systemctl reload nginx
```

```bash
sudo apt install -y certbot python3-certbot-nginx && sudo certbot --nginx -d app.example.in
```

```bash
sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
```

- **`APP_URL`** must exactly match the public origin (`https://app.example.in`). It drives the CSRF origin check,
  secure cookies, links in messages and QR codes.
- **PostgreSQL** must not be exposed publicly. In compose it is not published; natively, keep
  `listen_addresses = 'localhost'`.
- **The camera scanner** needs HTTPS, because browsers only allow camera access on secure origins.

## D. Production checklist

- [ ] `NODE_ENV=production`, `ENABLE_DEMO_SEED=false`, strong `SESSION_SECRET` and `MASTER_ENCRYPTION_KEY`, the latter backed up offline
- [ ] HTTPS working, `APP_URL` correct
- [ ] Worker running: check Admin → Jobs for recent runs
- [ ] Nightly backup appears in `BACKUP_DIR`, off-site copy configured (BACKUP.md), restore tested once
- [ ] SMTP configured (password reset, receipts); SMS and WhatsApp as needed (INTEGRATIONS.md)
- [ ] Super Admin password changed; extra admins created with least-privilege roles
- [ ] News sources reviewed: only feeds whose terms permit use are active
- [ ] Monitoring: uptime check on `/api/health`, disk space alerts, optional `SENTRY_DSN`

## E. Optional: system cron instead of the worker

Every job can also be triggered over HTTP:

```bash
curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://app.example.in/api/cron/membership-daily
```

The job names are listed in `src/worker/index.ts`. Use either the worker or cron, not both.
