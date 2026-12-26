# NgitiTap Production Deployment & Hardening Checklist

Use this checklist before promoting **NgitiTap** to staging or production. Every item aligns with the non-negotiable architectural invariants in [AGENT.md](../AGENT.md) and [COMPLIANCE_AND_SECURITY.md](COMPLIANCE_AND_SECURITY.md).

---

## 1. HTTPS, DNS & Wildcard Clinic Subdomains

- [ ] **1st-Level Wildcard DNS & TLS**: Configure apex (`ngititap.com`) and 1st-level wildcard (`*.ngititap.com`) DNS records with a valid wildcard TLS certificate (Cloudflare Universal SSL or ACME DNS-01). Keep all clinic tenants at 1st-level subdomains (`{slug}.ngititap.com`).
- [ ] **Strict TLS & HSTS**: Enforce TLS 1.2+ (prefer TLS 1.3), HTTP-to-HTTPS permanent redirects, and `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- [ ] **Lock Down `TRUSTED_PROXIES`**: Replace `TRUSTED_PROXIES=*` with the exact comma-separated CIDR ranges of your Cloudflare edge / load balancer so arbitrary clients cannot spoof `X-Forwarded-For`, `X-Forwarded-Proto`, or `CF-Connecting-IP`.
- [ ] **Verify Client IP Propagation**: Confirm `ResolveCloudflareClientIp` + `TrustProxies` record the caller's real public IP in `patient_consents.ip_address` (RA 10173 evidence), `audit_logs.ip_address`, and Laravel rate limiters (`auth-login`, `patient-register`).
- [ ] **Lock Down CORS & Sanctum**:
  - Update `backend/config/cors.php` `allowed_origins_patterns` for the production root domain and remove local dev origins (`localhost`, `lvh.me`) if serving strictly production builds.
  - Set `SANCTUM_STATEFUL_DOMAINS` to the production apex and wildcard domain (`ngititap.com,*.ngititap.com`).
- [ ] **Reserved Subdomain Parity**: Verify reserved labels (`www`, `api`, `app`, `admin`, `ngititap`, `mail`, `dev`, `staging`, `status`, `docs`, `support`, `billing`) stay synchronized between `backend/app/Tenancy/TenantContext.php` and `frontend/src/lib/tenant.ts`.

---

## 2. Managed PostgreSQL 18 & Dual-Role RLS Isolation

- [ ] **Dual Database Roles Provisioned**:
  - `ngititap_migrator`: Schema owner used **only** inside CI/CD release jobs (`php artisan migrate --database=pgsql_migrations --force`). Do **not** inject migrator credentials into web API or queue worker containers.
  - `ngititap_app`: Runtime role with `NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, and `SELECT/INSERT/UPDATE/DELETE` privileges only.
- [ ] **Verify Role & RLS Invariants Post-Deploy**:
  ```sql
  -- Must return ngititap_app with rolsuper = false and rolbypassrls = false
  SELECT current_user, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user;

  -- Every tenant-scoped table must have relrowsecurity = true AND relforcerowsecurity = true
  SELECT relname, relrowsecurity, relforcerowsecurity
  FROM pg_class
  WHERE relname IN (
    'clinic_memberships', 'clinic_landing_configs', 'patients',
    'patient_consents', 'audit_logs'
  );
  ```
- [ ] **Verify Append-Only `audit_logs` Trigger**: Confirm `audit_logs_append_only` trigger exists and blocks both `UPDATE` and `DELETE`.
- [ ] **Enforce Database TLS**: Set `DB_SSLMODE=verify-full` (or managed provider CA bundle) on both `pgsql` and `pgsql_migrations`.
- [ ] **Connection Pooling Safety (PgBouncer / RDS Proxy)**: Use **transaction pooling** mode. NgitiTap sets `set_config('app.current_clinic_id', ?, true)` (transaction-local), preventing cross-tenant context bleed across pooled connections.
- [ ] **Encrypted Backups & RA 9484 Retention**: Enable automated daily snapshots + Point-in-Time Recovery (PITR) with KMS encryption, and establish an archival retention policy covering the Philippine **10-year clinical record retention** mandate (RA 9484).

---

## 3. Private Object Storage (AWS S3 / Cloudflare R2)

- [ ] **Block All Public Access**: Enable "Block all public access" at the bucket and account level (`ngititap-private`). Clinical media (intraoral photos, X-rays, scanned charts, sealed RA 10173 consent PDFs) must be accessed **exclusively** via short-lived pre-signed URLs (5-minute TTL).
- [ ] **Server-Side Encryption**: Enforce default SSE-S3 / SSE-KMS encryption and HTTPS-only bucket policies (`aws:SecureTransport = true`).
- [ ] **Strict Bucket CORS Policy**: Permit only `GET`/`PUT` from `https://*.ngititap.com` (never `*`) for direct pre-signed uploads/downloads.
- [ ] **Tenant-Prefixed Storage Keys**: Verify all clinical objects live under `clinics/{clinic_id}/patients/{patient_id}/...`.
- [ ] **Lifecycle & Retention Rules**:
  - Abort incomplete multipart uploads after `1 day`.
  - Enable bucket versioning and transition older clinical archives to colder storage tiers (`Glacier Instant Retrieval` / R2 infrequent access) rather than auto-deleting, preserving RA 9484 10-year retention compliance.
  - Keep sealed consent PDFs under Object Lock (Compliance/Governance mode) where supported.

---

## 4. Redis TLS & Tenant Cache Hygiene

- [ ] **TLS & Auth Enabled**: Connect to managed Redis 7 over TLS (`REDIS_SCHEME=tls` / `rediss://`) with a strong `REDIS_PASSWORD` and private VPC networking (no public internet exposure).
- [ ] **Separate Eviction Policies**:
  - **Queue Redis**: `maxmemory-policy noeviction` so reminder and background jobs are never silently dropped under memory pressure.
  - **Cache Redis**: `maxmemory-policy allkeys-lru` (or separate logical DB / instance).
- [ ] **Tenant Key Prefixing**: Confirm every tenant-scoped cache entry uses `clinic:{clinic_id}:...` (e.g. `clinic:{id}:landing`) and that landing config updates bust the exact key.

---

## 5. Queue Workers, Scheduler & Process Supervision

- [ ] **Dedicated Queue Worker Supervision**: Run queue workers under Supervisor, systemd, or a container deployment with automatic restarts and graceful shutdown:
  ```ini
  [program:ngititap-worker]
  process_name=%(program_name)s_%(process_num)02d
  command=php /var/www/ngititap/backend/artisan queue:work redis --sleep=3 --tries=3 --backoff=10,60,300 --max-time=3600 --memory=256
  autostart=true
  autorestart=true
  stopasgroup=true
  killasgroup=true
  stopwaitsecs=30
  numprocs=2
  user=www-data
  redirect_stderr=true
  stdout_logfile=/var/log/ngititap/worker.log
  ```
- [ ] **Graceful Deploy Restarts**: Run `php artisan queue:restart` on every deployment after migrations complete so workers pick up new code without killing in-flight jobs.
- [ ] **Scheduler Cron**: Configure a single scheduler runner executing `* * * * * php /var/www/ngititap/backend/artisan schedule:run >> /dev/null 2>&1`.
- [ ] **Failed Job Monitoring**: Alert on failed jobs (`failed_jobs` table / log alerts) and verify every tenant-scoped queued job re-establishes `TenantContext::runInTransaction($clinic, ...)` inside `handle()`.

---

## 6. Application, PWA & Philippine Compliance Verification

- [ ] **Production Laravel Hardening**:
  - `APP_ENV=production`, `APP_DEBUG=false`, rotated `APP_KEY`, `LOG_LEVEL=warning` (or `info` shipped to centralized structured logs — never log passwords, tokens, or raw patient PHI).
  - Build production caches during image build/deploy: `php artisan config:cache && php artisan route:cache && php artisan view:cache`.
  - Health probe configured on `GET /up`.
- [ ] **PWA & Offline Cache Safety**:
  - Confirm `frontend/dist` is built cleanly (`npx tsc --noEmit && npm run build`) and served with immutable caching for hashed `/assets/*` and `no-cache` for `index.html` and `sw.js`.
  - Verify Service Worker Workbox config keeps `/api/v1/*` strictly `NetworkOnly` (zero authenticated clinical responses in Cache Storage).
  - Verify Dexie databases remain isolated per clinic (`ngititap_${clinicId}`) and TanStack Query clears on logout/tenant switch.
- [ ] **Philippine Data Privacy Act (RA 10173) Readiness**:
  - Data Protection Officer (DPO) contact published on clinic privacy notices.
  - Incident response runbook covers the NPC 72-hour breach notification requirement.
  - Zone 2 (`/patient/signup`, `/login`) remains locked and uniform across all clinics.
