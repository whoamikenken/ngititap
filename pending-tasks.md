# NgitiTap — Pending Tasks Backlog (Pre-Production Deployment & Hardening)

All completed development tasks have been archived to [complete-tasks.md](complete-tasks.md).
The remaining open tasks below track the **27 pre-production deployment & hardening items** from [docs/PRODUCTION_CHECKLIST.md](docs/PRODUCTION_CHECKLIST.md).

---

## 1. HTTPS, DNS & Wildcard Clinic Subdomains (6 tasks)

- [ ] **1st-Level Wildcard DNS & TLS**: Configure apex (`ngititap.com`) and 1st-level wildcard (`*.ngititap.com`) DNS records with a valid wildcard TLS certificate (Cloudflare Universal SSL or ACME DNS-01). Keep all clinic tenants at 1st-level subdomains (`{slug}.ngititap.com`).
- [ ] **Strict TLS & HSTS**: Enforce TLS 1.2+ (prefer TLS 1.3), HTTP-to-HTTPS permanent redirects, and `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- [ ] **Lock Down `TRUSTED_PROXIES`**: Replace `TRUSTED_PROXIES=*` with the exact comma-separated CIDR ranges of your Cloudflare edge / load balancer so arbitrary clients cannot spoof `X-Forwarded-For`, `X-Forwarded-Proto`, or `CF-Connecting-IP`.
- [ ] **Verify Client IP Propagation**: Confirm `ResolveCloudflareClientIp` + `TrustProxies` record the caller's real public IP in `patient_consents.ip_address` (RA 10173 evidence), `audit_logs.ip_address`, and Laravel rate limiters (`auth-login`, `patient-register`).
- [ ] **Lock Down CORS & Sanctum**: Update `backend/config/cors.php` `allowed_origins_patterns` for the production root domain (removing local dev origins if serving strictly production builds) and set `SANCTUM_STATEFUL_DOMAINS` to `ngititap.com,*.ngititap.com`.
- [ ] **Reserved Subdomain Parity**: Verify reserved labels (`www`, `api`, `app`, `admin`, `ngititap`, `mail`, `dev`, `staging`, `status`, `docs`, `support`, `billing`) stay synchronized between `backend/app/Tenancy/TenantContext.php` and `frontend/src/lib/tenant.ts`.

---

## 2. Managed PostgreSQL 18 & Dual-Role RLS Isolation (6 tasks)

- [ ] **Dual Database Roles Provisioned**: Separate `ngititap_migrator` (CI/CD migrations only) from `ngititap_app` (`NOSUPERUSER`, `NOCREATEDB`, `NOCREATEROLE`, `NOBYPASSRLS`, DML privileges only).
- [ ] **Verify Role & RLS Invariants Post-Deploy**: Confirm `current_user = ngititap_app` (`rolsuper = false`, `rolbypassrls = false`) and every tenant-scoped table has `relrowsecurity = true` and `relforcerowsecurity = true`.
- [ ] **Verify Append-Only `audit_logs` Trigger**: Confirm `audit_logs_append_only` trigger exists and blocks both `UPDATE` and `DELETE`.
- [ ] **Enforce Database TLS**: Set `DB_SSLMODE=verify-full` (or managed provider CA bundle) on both `pgsql` and `pgsql_migrations`.
- [ ] **Connection Pooling Safety (PgBouncer / RDS Proxy)**: Configure **transaction pooling** mode so transaction-local `set_config('app.current_clinic_id', ?, true)` never bleeds across pooled connections.
- [ ] **Encrypted Backups & RA 9484 Retention**: Enable automated daily snapshots + Point-in-Time Recovery (PITR) with KMS encryption and establish a 10-year clinical record archival policy (RA 9484).

---

## 3. Private Object Storage — AWS S3 / Cloudflare R2 (5 tasks)

- [ ] **Block All Public Access**: Enable "Block all public access" on `ngititap-private` so clinical media & sealed RA 10173 consent PDFs are served exclusively via 5-minute pre-signed URLs.
- [ ] **Server-Side Encryption**: Enforce default SSE-S3 / SSE-KMS encryption and HTTPS-only bucket policies (`aws:SecureTransport = true`).
- [ ] **Strict Bucket CORS Policy**: Permit only `GET`/`PUT` from `https://*.ngititap.com` (never `*`).
- [ ] **Tenant-Prefixed Storage Keys**: Verify all clinical objects live under `clinics/{clinic_id}/patients/{patient_id}/...`.
- [ ] **Lifecycle & Retention Rules**: Abort incomplete multipart uploads after 1 day, enable bucket versioning + cold archival tiers (no auto-delete, preserving RA 9484 10-year retention), and enable Object Lock on sealed consent PDFs where supported.

---

## 4. Redis TLS & Tenant Cache Hygiene (3 tasks)

- [ ] **TLS & Auth Enabled**: Connect to managed Redis 7 over TLS (`REDIS_SCHEME=tls` / `rediss://`) with a strong `REDIS_PASSWORD` inside a private VPC.
- [ ] **Separate Eviction Policies**: Set `maxmemory-policy noeviction` for Queue Redis and `maxmemory-policy allkeys-lru` for Cache Redis.
- [ ] **Tenant Key Prefixing**: Confirm all tenant-scoped cache entries use `clinic:{clinic_id}:...` and invalidate cleanly on landing/settings updates.

---

## 5. Queue Workers, Scheduler & Process Supervision (4 tasks)

- [ ] **Dedicated Queue Worker Supervision**: Run `php artisan queue:work redis --sleep=3 --tries=3 --backoff=10,60,300 --max-time=3600 --memory=256` under Supervisor, systemd, or container orchestration (`numprocs=2`).
- [ ] **Graceful Deploy Restarts**: Run `php artisan queue:restart` on every deployment after migrations complete.
- [ ] **Scheduler Cron**: Configure a single scheduler runner executing `* * * * * php /var/www/ngititap/backend/artisan schedule:run >> /dev/null 2>&1`.
- [ ] **Failed Job Monitoring**: Alert on failed jobs (`failed_jobs` table / log alerts) and verify every tenant-scoped queued job re-establishes `TenantContext::runInTransaction($clinic, ...)` inside `handle()`.

---

## 6. Application, PWA & Philippine Compliance Verification (3 tasks)

- [ ] **Production Laravel Hardening**: Set `APP_ENV=production`, `APP_DEBUG=false`, rotated `APP_KEY`, structured logging without PHI/tokens, production caches (`config:cache`, `route:cache`, `view:cache`), and health probe on `GET /up`.
- [ ] **PWA & Offline Cache Safety**: Serve built `frontend/dist` with immutable caching on `/assets/*`, `no-cache` on `index.html` & `sw.js`, strict `NetworkOnly` on `/api/v1/*`, per-clinic Dexie DBs (`ngititap_${clinicId}`), and TanStack Query clear on logout/tenant switch.
- [ ] **Philippine Data Privacy Act (RA 10173) Readiness**: Publish clinic DPO contact on privacy notices, maintain an NPC 72-hour breach notification runbook, and verify Zone 2 (`/patient/signup`, `/login`, `/reset-password`) remains uniform across all clinics.
