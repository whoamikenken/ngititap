# NgitiTap System Architecture

## Overview
NgitiTap is a multi-tenant Dental Practice Management System built as a decoupled **Laravel JSON API** (`backend/`) and **React + TypeScript + Vite PWA** (`frontend/`), backed by **PostgreSQL 18**, **Redis 7**, and **MinIO (S3-compatible)**.

```text
Browser / PWA (React 19 + TanStack Query + Dexie)
   │  Host: {slug}.lvh.me  OR  X-Clinic-Slug: {slug}  OR  /api/v1/clinics/{slug}/...
   ▼
Laravel API (/api/v1)
   ├── SetTenantContext Middleware (resolves Clinic, starts DB transaction, sets app.current_clinic_id)
   ├── Sanctum Auth + Role/Policy Checks
   ├── Redis (tenant-keyed cache: clinic:{id}:landing, rate limiting, queues)
   └── PostgreSQL 18 (connected as ngititap_app with NOBYPASSRLS)
         └── Row-Level Security (FORCE ROW LEVEL SECURITY on all tenant tables)
```

---

## Dual-Role PostgreSQL Isolation Model

PostgreSQL is bootstrapped via `docker/postgres/init.sql` with two databases (`ngititap` and `ngititap_test`) and two roles:

| Role | Privileges | Laravel Connection | Usage |
| :--- | :--- | :--- | :--- |
| `ngititap_migrator` | Schema owner (`CREATE`, `ALTER`, `DROP`, `TRIGGER`, `BYPASSRLS` for seeding/migrations) | `pgsql_migrations` | `php artisan migrate --database=pgsql_migrations`, `DatabaseSeeder` |
| `ngititap_app` | `NOSUPERUSER`, `NOBYPASSRLS`, `SELECT/INSERT/UPDATE/DELETE` on tables | `pgsql` (default) | All HTTP API requests, queue jobs, and automated RLS isolation tests |

### Tenant Context Lifecycle
1. `SetTenantContext` resolves the active clinic using this priority order:
   1. Route parameter `{slug}` (e.g. `/api/v1/clinics/{slug}/landing`)
   2. `X-Clinic-Slug` request header (local dev & API clients)
   3. Subdomain extracted from `Host` header (e.g., `smilecare.ngititap.localhost`, `smilecare.lvh.me`, `smilecare.ngititap.com`)
2. The `clinics` table is non-RLS (tenant directory) so the clinic UUID can be looked up by `slug`.
3. `TenantContext` opens a database transaction on the default `pgsql` connection and executes:
   ```sql
   SELECT set_config('app.current_clinic_id', ?, true)
   ```
   Using `is_local = true` guarantees PostgreSQL automatically resets `app.current_clinic_id` when the transaction commits or rolls back—preventing cross-tenant bleed across persistent/pooled connections.
4. Models using the `BelongsToClinic` trait also apply an Eloquent global scope (`where clinic_id = current_clinic_id`) and automatically populate `clinic_id` on creation.

---

## Foundational Database Schema (Vertical Slice 0)

| Table | Tenant-Scoped (RLS) | Key Columns |
| :--- | :--- | :--- |
| `clinics` | No (directory) | `id` (UUID), `slug` (unique), `name`, `tax_status` (`non_vat`\|`vat_registered`), `default_tooth_notation` (`fdi`\|`universal`\|`palmer`), `plan_tier` (`reverse_trial`\|`free_capped`\|`solo`\|`clinic`\|`pro`), `trial_ends_at`, `patient_cap` |
| `users` | No (global identity) | `id` (UUID), `name`, `email` (unique), `phone` (`+63` E.164), `password` |
| `clinic_memberships` | **Yes** | `id` (UUID), `clinic_id`, `user_id`, `role` (`owner`, `associate_dentist`, `hygienist`, `receptionist`, `patient`), `is_active` |
| `clinic_landing_configs` | **Yes** | `id` (UUID), `clinic_id` (unique), `theme_tokens` (JSONB), `hero_title`, `hero_subtitle`, `about_text`, `services_json` (JSONB), `clinic_hours_json` (JSONB), `contact_info_json` (JSONB), `show_doctors_section` |
| `patients` | **Yes** | `id` (UUID), `clinic_id`, `user_id` (nullable), `first_name`, `last_name`, `birthdate`, `sex`, `phone` (`+63`), `email`, `guardian_name`, `life_threatening_allergies` (JSONB), `medical_history_json` (JSONB), `deleted_at` (soft-delete) |
| `patient_consents` | **Yes** | `id` (UUID), `clinic_id`, `patient_id`, `consent_version`, `consented_at`, `ip_address`, `user_agent` |
| `audit_logs` | **Yes** (+ append-only trigger) | `id` (UUID), `clinic_id`, `actor_user_id`, `action`, `auditable_type`, `auditable_id`, `metadata_json` (JSONB), `ip_address`, `created_at` |

---

## Frontend Three-Zone Architecture

1. **Zone 1 — Customizable Clinic Landing Page (`/`)**:
   - Hydrated from `GET /api/v1/clinics/{slug}/landing`.
   - Applies validated CSS custom properties (`--clinic-primary`, `--clinic-accent`) and allowlisted fonts only.
2. **Zone 2 — Locked System Auth & Onboarding (`/patient/signup`, `/login`)**:
   - Lives in `frontend/src/features/system-auth/`.
   - Ignores clinic theme tokens and custom layout toggles. Shows only the verified clinic name & monogram/logo badge.
3. **Zone 3 — Authenticated App Shell (`/app/*`)**:
   - Staff/clinic dashboard shell with Online/Offline status indicator, active clinic & role badge, and navigation for Phase-1 MVP modules (Schedule & Queue, 5-Surface FDI Odontogram, Treatment Plans, Billing Ledger & SC/PWD Math, Reminders, Settings/Landing Builder).
