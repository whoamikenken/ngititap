# Project Bootstrap: NgitiTap — Multi-Tenant Dental Clinic Management System (Phase-1 Foundation)

You are a Senior Full-Stack Architect setting up the local development environment and foundational multi-tenant vertical slice for **NgitiTap**, a cloud-first, offline-resilient Progressive Web App (PWA) Dental Practice Management System built for small dental practices in the Philippines (designed for future global portability).

## 1. Repository & Folder Structure

Keep the codebase strictly separated into sibling `backend/` and `frontend/` directories inside the repository root (no web monorepo workspace coupling PHP and Node together):

```text
ngititap/
├── docker-compose.yml          # PostgreSQL 18, Redis, MinIO (S3-compatible local storage), Mailpit
├── .gitignore
├── README.md                   # Exact local setup, migration, seed, and run commands
├── backend/                    # Laravel JSON API (PHP 8.3+, current active Laravel release)
└── frontend/                   # React + TypeScript + Vite PWA
```

Do NOT build native iOS/Android wrappers (no Capacitor/TWA). Keep the frontend strictly a responsive Web PWA.

---

## 2. Core Architectural Requirements

### A. Infrastructure (`docker-compose.yml`)

Create a clean Docker Compose setup for local services (while allowing `php artisan serve` and `npm run dev` to run natively on the host machine, or optional app containers):

1. **PostgreSQL (`postgres:18-alpine`)**:
   - Create an initialization SQL script (`docker/postgres/init.sql`) that sets up TWO database roles:
     - `ngititap_migrator` (privileged role used ONLY for running schema migrations and seeds).
     - `ngititap_app` (non-superuser, `NOBYPASSRLS` runtime role used by Laravel API & queue workers so PostgreSQL Row-Level Security is strictly enforced).
   - Also provision a `ngititap_test` database with the same dual-role setup for PHPUnit/Pest RLS isolation tests.
2. **Redis (`redis:7-alpine`)**: For Laravel queues, rate limiting, and tenant-keyed caching.
3. **MinIO**: Local S3-compatible object storage for intraoral photos, scanned paper charts, and sealed PDF consents (accessed only via short-lived signed URLs).
4. **Mailpit**: Local email testing.

### B. Backend (`backend/` — Laravel + PostgreSQL RLS)

1. **Dual DB Connections**:
   - Configure `config/database.php` so standard runtime requests use `ngititap_app`, while an explicit `pgsql_migrations` connection uses `ngititap_migrator`.

2. **Multi-Tenant Isolation (Shared Schema + PostgreSQL RLS)**:
   - Every tenant-scoped table (`clinic_memberships`, `clinic_landing_configs`, `patients`, `patient_consents`, `audit_logs`, and future clinical/ledger tables) MUST include `clinic_id` (UUID, indexed).
   - Enable `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` on tenant-scoped tables.
   - Policy pattern: `USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)`.
   - Create a `SetTenantContext` middleware/service that resolves the active clinic (from subdomain `Host` header, `X-Clinic-Slug` header for local dev convenience, or route parameter `{slug}`) and sets `SELECT set_config('app.current_clinic_id', ?, true)` inside a database transaction so pooled/persistent connections cannot leak tenant context across requests.
   - Apply an Eloquent Global Scope (`BelongsToClinic`) as an application-layer readable defense alongside database RLS.

3. **Foundational Schema (Vertical Slice 0)**:
   - `clinics`: `id` (UUID), `slug` (unique, e.g., `smilecare`), `name`, `tax_status` (`non_vat` | `vat_registered`), `default_tooth_notation` (`fdi` | `universal` | `palmer`, default `fdi`), `plan_tier` (`reverse_trial` | `free_capped` | `solo` | `clinic` | `pro`), `trial_ends_at`, `patient_cap` (default 50 on free fallback), timestamps.
   - `users`: Global authentication identity (`id`, `name`, `email`, `phone` normalized to `+63`, `password`, timestamps).
   - `clinic_memberships`: Links `user_id` to `clinic_id` with `role` (`owner`, `associate_dentist`, `hygienist`, `receptionist`, `patient`) and active status. *(Note: Receptionists will later be restricted via Laravel Policies from private clinical SOAP notes while viewing schedules and financial ledgers).*
   - `clinic_landing_configs`: `clinic_id`, `theme_tokens` (`JSONB` — validated CSS color hexes/font choices only, NO raw CSS/JS), `hero_title`, `hero_subtitle`, `about_text`, `services_json` (`JSONB`), `clinic_hours_json` (`JSONB`), `contact_info_json` (`JSONB`), `show_doctors_section` (bool), `updated_at`.
   - `patients`: `id` (UUID), `clinic_id`, `user_id` (nullable for walk-ins, linked when patient registers online), `first_name`, `last_name`, `birthdate`, `sex`, `phone` (`+63` format), `email`, `guardian_name` (for pediatrics), `life_threatening_allergies` (text/array for persistent red banner), `medical_history_json` (`JSONB`), `deleted_at` (soft-delete tombstone — NEVER hard-delete clinical records to respect 10-year RA 9484 retention).
   - `patient_consents`: Mandatory Philippine Data Privacy Act (RA 10173) consent log (`id`, `clinic_id`, `patient_id`, `consent_version`, `consented_at`, `ip_address`, `user_agent`).
   - `audit_logs`: Append-only table (`id`, `clinic_id`, `actor_user_id`, `action`, `auditable_type`, `auditable_id`, `metadata_json`, `ip_address`, `created_at`). Add a PostgreSQL trigger or rule preventing `UPDATE` and `DELETE` on `audit_logs`.

4. **Initial API Endpoints (`/api/v1`)**:
   - `GET /api/v1/clinics/{slug}/landing` — Public, cached per `clinic_id` (`clinic:{id}:landing`). Returns safe JSON config + clinic name/logo for the customizable clinic landing page.
   - `POST /api/v1/clinics/{slug}/patients/register` — Public, rate-limited endpoint powering the **Locked Patient Account Creation UI**. Strictly validates demographics, `+63` mobile number, password, and mandatory `ra_10173_privacy_consent = true` (reject if false). Inside one transaction (with tenant context set): creates/links `users` + `clinic_memberships` (`patient` role) + `patients` + `patient_consents` + writes an `audit_logs` entry.
   - `POST /api/v1/auth/login` & `POST /api/v1/auth/logout` — Laravel Sanctum authentication returning clinic memberships and roles.
   - `PATCH /api/v1/clinic/landing-config` — Authenticated (`owner` role only) endpoint to update customizable landing page JSON tokens and bust that clinic's cache key.

5. **Automated RLS Isolation Test**:
   - Write a Pest/PHPUnit feature test running as `ngititap_app` that seeds **Clinic A** and **Clinic B**, sets context to Clinic A, and proves queries on `patients` and `audit_logs` cannot read or mutate Clinic B's rows—and proves `audit_logs` throws a DB error on `UPDATE`/`DELETE`.

### C. Frontend (`frontend/` — React + TypeScript + Vite PWA)

1. **Tech Stack**:
   - React 19 + TypeScript (strict mode), Vite, Tailwind CSS, React Router, TanStack Query, Dexie.js (IndexedDB wrapper prepared for tenant-scoped offline outbox/cache), and `vite-plugin-pwa`.

2. **Tenant Resolution Utility**:
   - Resolve `clinicSlug` from subdomain in production/local wildcard (`{slug}.ngititap.localhost` or `{slug}.lvh.me`) with a clean query/env fallback (`?clinic=smilecare`) so `localhost:5173` works immediately without `/etc/hosts` friction.

3. **Strict Two-Zone UI Architecture**:
   - **Zone 1 — Customizable Clinic Landing Page (`/`)**:
     - Renders `<ClinicLandingRenderer />` hydrated from `GET /api/v1/clinics/{slug}/landing`.
     - Applies clinic branding strictly via scoped CSS custom properties (`--clinic-primary`, `--clinic-accent`) validated against safe color formats—never `dangerouslySetInnerHTML` or arbitrary clinic scripts.
     - Displays toggleable sections (Hero, Services, Clinic Hours, Contact) and a clear CTA button leading to `/patient/signup`.
   - **Zone 2 — Locked System Auth & Onboarding (`/patient/signup`, `/login`)**:
     - Renders `<PatientSignupFlow />` from a locked system UI directory (`src/features/system-auth/`).
     - **Non-customizable layout & fields**: Ignores clinic theme overrides and custom sections; displays ONLY the verified clinic's name and logo badge at the top for trust context.
     - Includes standardized fields (First/Last Name, `+63` Mobile Number, Email, Birthdate, Optional Guardian Name, Life-Threatening Allergies quick flag, Password) plus an explicit **Data Privacy Act of 2012 (RA 10173)** consent checkbox gate before calling `POST /api/v1/clinics/{slug}/patients/register`.
   - **Zone 3 — Authenticated App Shell Stub (`/app/*`)**:
     - Protected staff/clinic dashboard shell showing an Online/Offline connectivity badge, active clinic & role badge, and placeholder navigation tabs for Phase-1 MVP modules (Schedule & Queue, 5-Surface FDI Odontogram, Treatment Plans, Billing Ledger & SC/PWD Math, Reminders, Settings/Landing Builder).

4. **Multi-Tenant PWA Cache Safety**:
   - Configure TanStack Query keys, Dexie database naming (`ngititap_${clinicId}`), and Service Worker runtime caching so **Clinic A's** landing config or authenticated patient records are never served to **Clinic B**. Do NOT cache authenticated `/api/v1/*` clinical responses in the shared browser Cache Storage API.

---

## 3. Database Seeder (Immediate Local Demo)

Create a `DatabaseSeeder` that populates two distinct demo clinics so multi-tenancy and customizable landing pages can be tested side-by-side immediately:

1. **`smilecare`** ("SmileCare Dental Studio" — Teal theme, Reverse Trial, Metro Manila hours, owner `dr.santos@smilecare.test`).
2. **`brighttooth`** ("BrightTooth Family & Braces" — Indigo/Amber theme, Solo plan, braces-focused hero copy, owner `dr.reyes@brighttooth.test`).

## 4. Execution Plan (Do This Step-by-Step)

1. Scaffold the root `docker-compose.yml`, `docker/postgres/init.sql`, `.gitignore`, and `README.md`.
2. Scaffold `backend/` (Laravel), configure `.env.example` for Postgres (`ngititap_app` + `ngititap_migrator`), Redis, and MinIO, and implement the migrations, PostgreSQL RLS policies, append-only audit trigger, `SetTenantContext` middleware, controllers, form requests, seeder, and RLS Pest/PHPUnit tests.
3. Scaffold `frontend/` (Vite + React + TS + Tailwind + PWA), implement tenant slug resolution (`*.lvh.me` + `?clinic=` fallback), `<ClinicLandingRenderer />`, the locked `<PatientSignupFlow />`, and the `<ClinicWorkspaceShell />` with tenant-isolated Dexie storage.
4. Run migrations, seeds, backend RLS tests, and frontend typecheck/build (`tsc --noEmit && npm run build`) to verify everything passes cleanly, then output the exact URLs to test `smilecare` vs `brighttooth` locally.