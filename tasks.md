# NgitiTap — Project Roadmap & Task Backlog

Tracks completed vertical slices and all remaining Phase-1 MVP, offline resilience, testing, and DevOps tasks.

> **Mandatory Guardrails for Every Task** (see [AGENT.md](AGENT.md)):
> - Every new tenant-scoped table MUST have `clinic_id` (UUID, indexed), `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `BelongsToClinic` global scope, and a PHPUnit RLS test run as `ngititap_app`.
> - Clinical records MUST use `SoftDeletes` (`deleted_at`) — NEVER hard-delete (RA 9484 10-year retention).
> - Mutations MUST append to `audit_logs` (append-only, protected by DB trigger).
> - Never cache authenticated `/api/v1/*` responses in the Service Worker; keep Dexie databases scoped to `ngititap_${clinicId}`.

---

## Completed

- [x] **Vertical Slice 0 — Phase-1 Foundation**
  - [x] Docker infrastructure (`docker-compose.yml`, PostgreSQL 18 dual roles `ngititap_migrator` & `ngititap_app`, Redis 7, MinIO + `storage:init-private-bucket`, Mailpit)
  - [x] Laravel API v1 (`/clinics/{slug}/landing`, `/clinics/{slug}/patients/register`, `/auth/login`, `/auth/logout`, `/auth/me`, `/clinic/landing-config`)
  - [x] PostgreSQL RLS isolation tests & append-only `audit_logs` trigger tests
  - [x] React 19 + TypeScript + Vite PWA Three-Zone UI (Zone 1 Landing, Zone 2 Locked Auth & RA 10173 Signup, Zone 3 App Shell)
  - [x] Agent & project context docs (`AGENT.md`, `GEMINI.md`, `README.md`, `docs/*`)
  - [x] Initial root Git commit (`41f5d28`)
- [x] **Vertical Slice 1 — Patient Directory, Clinical Chart & Patient Portal**
  - [x] Staff patient CRUD + walk-ins + RA 9484 soft-delete archive/restore (`/api/v1/patients*`)
  - [x] `patient_cap` enforcement on `free_capped` / expired `reverse_trial` plans
  - [x] Patient portal self-view (`/api/v1/patient/me`)
  - [x] Persistent red allergy alert banner (`AllergyAlertBanner`) & Dexie `patientsCache`
  - [x] Automated RLS & RBAC feature tests (`PatientDirectoryTest`)
- [x] Commit Vertical Slice 1 (`Patient Directory, Clinical Chart & Patient Portal`) to Git

---

## Pending — Phase-1 MVP Core Modules

### Vertical Slice 2 — Schedule & Walk-In Queue
- [x] Migration: `appointments` table (`id`, `clinic_id`, `patient_id`, `dentist_user_id`, `chair_label`, `scheduled_start`, `scheduled_end`, `status` [`scheduled`, `checked_in`, `in_chair`, `completed`, `cancelled`, `no_show`], `visit_type` [`appointment`, `walk_in`], `notes`, timestamps, `softDeletes`) + PostgreSQL RLS policies
- [x] Backend: `Appointment` model (`BelongsToClinic`, `SoftDeletes`), Form Requests, `AppointmentController` (`/api/v1/appointments`, status transition endpoint, dentist/date filters, `audit_logs`)
- [x] Backend: PHPUnit RLS & scheduling conflict/status tests as `ngititap_app`
- [x] Frontend: Daily schedule & live walk-in queue UI in Zone 3 (`Schedule` tab) with quick check-in/in-chair/complete transitions and Dexie offline cache
- [x] Docs: Update [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md)

### Vertical Slice 3 — 5-Surface FDI Odontogram
- [x] Migration: `odontogram_entries` table (`id`, `clinic_id`, `patient_id`, `recorded_by_user_id`, `tooth_fdi` [11–48, 51–85], `surface` [`occlusal`, `mesial`, `distal`, `buccal`, `lingual`, `whole`], `condition_code`, `notes`, `recorded_at`, timestamps, `softDeletes`) + PostgreSQL RLS policies
- [x] Backend: `OdontogramEntry` model, `OdontogramController` (`GET/POST /api/v1/patients/{patientId}/odontogram`, `DELETE` soft-delete, `audit_logs`), RBAC blocking `receptionist` from clinical mutations
- [x] Backend: PHPUnit RLS & notation mapping tests
- [x] Frontend: Interactive 5-surface dental chart component supporting `fdi`, `universal`, and `palmer` display modes (`clinics.default_tooth_notation`) with color-coded conditions and offline Dexie outbox queueing
- [x] Docs: Update [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md)

### Vertical Slice 4 — Treatment Plans & Private Clinical SOAP Notes (RBAC)
- [x] Migration: `treatment_plans`, `treatment_items`, and `clinical_notes` (Subjective, Objective, Assessment, Plan) tables with `clinic_id`, `SoftDeletes`, and PostgreSQL RLS policies
- [x] Backend: Laravel Policies strictly blocking `receptionist` role from reading or mutating private `clinical_notes` while permitting `owner`, `associate_dentist`, and `hygienist`
- [x] Backend: `TreatmentPlanController` and `ClinicalNoteController` (`/api/v1/patients/{patientId}/treatment-plans`, `/api/v1/patients/{patientId}/clinical-notes`) with `audit_logs`
- [x] Backend: PHPUnit RLS + RBAC tests proving `receptionist` receives `403 Forbidden` on clinical SOAP notes
- [x] Frontend: Treatment plan builder (phased procedures, cost estimates, approval status) and SOAP notes editor inside the Patient Chart
- [x] Docs: Update [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md)

### Vertical Slice 5 — Billing Ledger & Philippine BIR / SC-PWD Math
- [x] Migration: `invoices`, `invoice_items`, and `payments` tables (`clinic_id`, `patient_id`, `tax_status_snapshot`, `is_senior_or_pwd`, `senior_pwd_id_number`, `subtotal_centavos`, `vat_centavos`, `discount_centavos`, `total_centavos`, `status` [`draft`, `issued`, `partially_paid`, `paid`, `voided`], `void_reason`, timestamps) + PostgreSQL RLS policies (no hard-deletes)
- [x] Backend: `PhilippineBillingCalculator` service (exact integer centavo math for `non_vat` vs `vat_registered` + **20% Senior Citizen / PWD discount & 12% VAT exemption**)
- [x] Backend: `BillingController` (`/api/v1/invoices`, `/api/v1/invoices/{id}/payments`, `/api/v1/invoices/{id}/void`) with `audit_logs` and installment ledger balance tracking
- [x] Backend: Unit tests for all BIR VAT / Non-VAT / SC-PWD edge cases + PHPUnit RLS tests
- [x] Frontend: Billing Ledger UI in Zone 3 (`Billing Ledger & SC/PWD Math` tab) with live receipt preview, SC/PWD toggle, and installment payment recording
- [x] Docs: Update [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md)

### Vertical Slice 6 — Private Clinical Media & Sealed Consent PDFs (MinIO / S3)
- [x] Migration: `patient_files` table (`id`, `clinic_id`, `patient_id`, `uploaded_by_user_id`, `category` [`intraoral_photo`, `xray`, `scanned_chart`, `sealed_consent_pdf`], `storage_key`, `mime_type`, `size_bytes`, `sha256_hash`, timestamps, `softDeletes`) + PostgreSQL RLS policies
- [x] Backend: `PatientFileController` uploading strictly to private `s3` disk (`ngititap-private`) under `clinics/{clinic_id}/patients/{patient_id}/...` and returning **short-lived signed URLs** (e.g. 5-minute TTL)
- [x] Backend: Sealed RA 10173 consent PDF generator attached to `patient_consents`
- [x] Backend: PHPUnit RLS & signed-URL tests
- [x] Frontend: Clinical media gallery & upload dropzone inside the Patient Chart (never caching signed clinical media in Service Worker)

### Vertical Slice 7 — Reminders & Background Jobs (Redis Queues)
- [x] Migration: `reminders` table (`id`, `clinic_id`, `patient_id`, `appointment_id`, `type` [`appointment_24h`, `recall_6m`, `braces_adjustment`], `channel` [`email`, `sms`], `scheduled_for`, `sent_at`, `status`, timestamps) + PostgreSQL RLS policies
- [x] Backend: Tenant-safe queued job (`SendPatientReminderJob`) that re-establishes `TenantContext::runInTransaction($clinic, ...)` inside the worker, sends via Mailpit (and pluggable SMS adapter), and logs to `audit_logs`
- [x] Backend: Console scheduler (`reminders:dispatch`) and PHPUnit job tests
- [x] Frontend: Reminders queue & recall tracker in Zone 3 (`Reminders` tab)

### Vertical Slice 8 — Clinic Settings, Staff Invites & Full Landing Builder
- [x] Backend: Staff invitation & role management endpoints (`owner` only: invite, change role, deactivate `clinic_memberships`, prevent removing last active `owner`)
- [x] Backend: Clinic profile settings endpoint (`tax_status`, `default_tooth_notation`, `name`)
- [x] Frontend: Expand Zone 3 `Settings / Landing Builder` tab to edit `about_text`, `services_json`, `clinic_hours_json`, `contact_info_json`, `show_doctors_section`, clinic tax/notation settings, and staff roster

---

## Pending — Offline Resilience, Testing & DevOps

### Cloudflare Dev Domain & Automatic Clinic Subdomains (`ngititap.live`)
- [x] Cloudflare & Tunnel: Create `ngititap-dev` Cloudflare Tunnel via `cloudflared` and configure proxied DNS `CNAME` records for `ngititap.live` (`@`) and `*.ngititap.live` (`*`) (staying on 1st-level subdomains for Cloudflare Free Universal SSL), routing both to `http://127.0.0.1:5173` (optional: add Cloudflare Access Zero Trust policy to restrict public access to dev)
- [x] Frontend: Add env-gated HTTPS HMR config (`hmr: { clientPort: 443 }`) in `frontend/vite.config.ts`, tighten DNS-label slug regex in `frontend/src/lib/tenant.ts` to max 63 characters (RFC 1035), and show a clean "Clinic not found" view when an unknown `*.ngititap.live` subdomain returns `404`
- [x] Backend: Allow `ngititap.live` and `*.ngititap.live` in `backend/config/cors.php` and `SANCTUM_STATEFUL_DOMAINS` (`backend/.env.example`), and configure `$middleware->trustProxies(...)` in `backend/bootstrap/app.php` so HTTPS scheme and real client IPs (RA 10173 `patient_consents.ip_address`, rate limiting) are preserved behind Cloudflare
- [x] Clinic Provisioning: Add clinic onboarding API endpoint / Artisan command with strict DNS-safe unique slug validation (max 63 chars, rejecting reserved slugs `www`, `api`, `app`, `admin`, `ngititap`, `mail`, `dev`, `staging`) that provisions `clinics`, default `clinic_landing_configs`, and owner `clinic_memberships` in one transaction so `https://{slug}.ngititap.live` activates automatically via wildcard DNS

### Offline Outbox Sync Engine
- [x] Implement Dexie `outbox` background sync worker in `frontend/src/lib/sync.ts` with idempotency keys (`X-Idempotency-Key`), exponential backoff, and online-event auto-flush
- [x] Add backend idempotency middleware for offline-capable clinical mutation endpoints (`POST /api/v1/patients`, odontogram entries, appointment status updates)
- [x] Show pending outbox count badge and manual "Sync Now" button in Zone 3 header

### Automated Frontend & E2E Tests
- [x] Add Vitest + Testing Library in `frontend/` with unit tests for:
  - Tenant slug resolution (`?clinic=`, `*.lvh.me`, `*.ngititap.localhost`, fallback)
  - Hex color & font token sanitizer
  - Client-side SC/PWD billing preview math
- [x] Add Playwright E2E tests covering:
  - Zone 1 side-by-side branding (`smilecare` vs `brighttooth`)
  - Zone 2 locked patient signup + RA 10173 consent rejection/acceptance
  - Zone 3 login, walk-in patient creation, allergy banner, and cross-tenant isolation

### CI/CD & Production Hardening
- [x] Add `.github/workflows/ci.yml` running:
  - PostgreSQL 18 service container initialized with `docker/postgres/init.sql`
  - `cd backend && php artisan migrate --database=pgsql_migrations && php artisan test`
  - `cd frontend && npm ci && npm run lint && npx tsc --noEmit && npm run build`
- [x] Add Laravel Pint (`./vendor/bin/pint --test`) check to CI
- [x] Add production deployment checklist (HTTPS wildcard subdomains, managed PostgreSQL with `ngititap_app` `NOBYPASSRLS`, S3/R2 private bucket CORS & lifecycle, Redis TLS, queue worker supervision)
