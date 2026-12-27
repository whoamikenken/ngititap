# AGENT.md — NgitiTap Engineering & Agent Handbook

This document is the primary operational reference for AI coding agents and engineers working on **NgitiTap**, a cloud-first, offline-resilient Progressive Web App (PWA) Dental Practice Management System built for small dental practices in the Philippines (designed for future global portability).

For deeper context, read:
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — Multi-tenant PostgreSQL RLS, dual DB roles, and Three-Zone frontend architecture.
- [docs/COMPLIANCE_AND_SECURITY.md](docs/COMPLIANCE_AND_SECURITY.md) — Philippine RA 10173 (Data Privacy Act), RA 9484 (10-year retention), append-only audit logs, and theme sanitization.
- [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md) — `/api/v1` endpoints, tenant headers, authentication, and caching.
- [docs/FRONTEND_PWA_GUIDE.md](docs/FRONTEND_PWA_GUIDE.md) — Tenant slug resolution, locked auth UI, Dexie isolation, and Service Worker cache safety.

---

## 1. Repository Structure

Strictly keep PHP (`backend/`) and Node/React (`frontend/`) separated as sibling directories. Do **not** couple them in a single npm/composer monorepo workspace, and do **not** add native mobile wrappers (no Capacitor, Cordova, or TWA).

```text
ngititap/
├── AGENT.md                        # Primary agent instructions (this file)
├── GEMINI.md                       # Gemini agent entry point
├── README.md                       # Local setup, migration, seed, and run commands
├── docker-compose.yml              # PostgreSQL 18, Redis 7, MinIO, Mailpit
├── docker/
│   └── postgres/
│       └── init.sql                # Dual-role PostgreSQL bootstrap (ngititap_migrator & ngititap_app)
├── docs/                           # Deep-dive context docs for agents & engineers
├── backend/                        # Laravel 12+ JSON API (PHP 8.3+)
└── frontend/                       # React 19 + TypeScript + Vite PWA
```

---

## 2. Non-Negotiable Architectural Invariants

1. **PostgreSQL Row-Level Security (RLS) Is Mandatory**:
   - Every tenant-scoped table (`clinic_memberships`, `clinic_landing_configs`, `patients`, `patient_consents`, `audit_logs`, and all future clinical/ledger tables) MUST have a `clinic_id` UUID column (indexed).
   - Every tenant-scoped table MUST have both `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`.
   - Policy pattern:
     ```sql
     USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
     WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
     ```
   - **Dual DB Roles**:
     - Runtime API, queue workers, and RLS tests MUST use `ngititap_app` (`NOSUPERUSER`, `NOBYPASSRLS`).
     - Migrations and seeders MUST use the explicit `pgsql_migrations` connection (`ngititap_migrator`).
     - Never switch the default `pgsql` connection to a superuser or `BYPASSRLS` role.
   - **Transaction-Scoped Tenant Context**:
     - Always set `SELECT set_config('app.current_clinic_id', ?, true)` (the third argument `true` scopes it to the current transaction) inside a DB transaction so persistent/pooled connections never leak tenant context.
   - **Defense in Depth**:
     - Pair PostgreSQL RLS with the Eloquent `BelongsToClinic` global scope on tenant-scoped models.

2. **Append-Only Audit Logging**:
   - `audit_logs` has a PostgreSQL trigger blocking `UPDATE` and `DELETE` at the database level. Never disable or drop this trigger.

3. **Clinical Record Retention (RA 9484)**:
   - Never hard-delete `patients` or future clinical records. Always use `SoftDeletes` (`deleted_at` tombstones).

4. **Philippine Data Privacy Act (RA 10173)**:
   - Public patient registration MUST reject requests unless `ra_10173_privacy_consent` is explicitly `true`, and MUST record a `patient_consents` row (`consent_version`, `consented_at`, `ip_address`, `user_agent`) in the same transaction.
   - Phone numbers MUST be normalized to Philippine E.164 format (`+639XXXXXXXXX`).

5. **Strict Two-Zone Public UI + Authenticated App Shell**:
   - **Zone 1 (`/`)**: Customizable `<ClinicLandingRenderer />`. Only allow validated CSS hex colors (`#RRGGBB`) and allowlisted font tokens via scoped CSS custom properties (`--clinic-primary`, `--clinic-accent`). Never allow raw CSS, raw JS, or `dangerouslySetInnerHTML`.
   - **Zone 2 (`/patient/signup`, `/login`)**: Locked system UI in `frontend/src/features/system-auth/`. Must ignore clinic theme overrides and custom sections; render only the verified clinic name and logo badge for trust context.
   - **Zone 3 (`/app/*`)**: Authenticated Studio Ivory & Cobalt ("Hybrid Cobalt") workspace shell with Light/Dark mode toggle, connectivity & Dexie outbox sync indicator, active clinic & role badge, and role-aware portals:
     - **Admin Studio** (owners, receptionists, and clinical staff): 12 horizontal pill-nav modules (Operations Overview, Patients & Charts, Schedule & Queue, 5-Surface FDI Odontogram, Treatment Plans & SOAP, Billing Ledger & SC/PWD Math, Inventory & Lab Tracking, Reports & Commissions, Digital Consent & Intake, Reminders, Dentists & Roster, and Owner-only Settings / Landing Builder).
     - **Dentist Portal** (associate dentists, hygienists, and owners via the Portal Mode Switcher): 5 focused chairside views (My Dashboard, My Schedule, My Patients & History, Chairside Odontogram shortcut, and My Commissions).
     - **Patient Mobile App** (patient role): 6 responsive tabs (Home & Schedule, Book Visit, Treatment History, X-Rays & Attachments, Edit Profile, and Digital Consent) with persistent allergy alerts.

6. **Multi-Tenant PWA Cache Safety**:
   - TanStack Query keys MUST include `clinicSlug` or `clinicId`.
   - Dexie IndexedDB databases MUST be named per-tenant: `ngititap_${clinicId}`.
   - Service Worker MUST NOT cache authenticated `/api/v1/*` clinical endpoints in Cache Storage.

---

## 3. Standard Development & Verification Commands

### Infrastructure
```bash
docker compose up -d
```

### Backend (`backend/`)
```bash
# Run migrations using the privileged migrator connection
php artisan migrate --database=pgsql_migrations

# Seed demo clinics (smilecare, brighttooth, lumina & littlesmiles)
php artisan db:seed

# Run full test suite (including PostgreSQL RLS isolation tests as ngititap_app)
php artisan test

# Start API server
php artisan serve --port=8000
```

### Frontend (`frontend/`)
```bash
# Install dependencies
npm install

# Typecheck & production build
npx tsc --noEmit && npm run build

# Start Vite dev server
npm run dev
```

---

## 4. Coding Conventions

- **Backend**:
  - PHP 8.3+ strict types (`declare(strict_types=1);`), Form Requests for all validation, Laravel Policies for RBAC (e.g., future receptionist restrictions on SOAP notes), and explicit JSON resource/array responses under `/api/v1`.
  - Keep database migrations PostgreSQL-native (UUID primary keys, `jsonb`, explicit RLS policies and triggers).
- **Frontend**:
  - React 19 + TypeScript strict mode (`noUnusedLocals`, `noUnusedParameters`, strict null checks).
  - Keep Zone 2 auth components strictly isolated inside `src/features/system-auth/`.
  - Use semantic HTML, accessible form labels/error associations (`aria-describedby`, `aria-invalid`), and Baseline web platform features.

---

## 5. Demo Accounts & Tenants (Seeded Locally)

| Clinic Slug | Clinic Name | Landing Template | Plan Tier | Role | Email | Password |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `smilecare` | SmileCare Dental Studio | `family_general` | `reverse_trial` | Owner | `admin@smilecare.com` | `password` |
| `smilecare` | SmileCare Dental Studio | `family_general` | `reverse_trial` | Associate Dentist | `dentist@smilecare.com` | `password` |
| `smilecare` | SmileCare Dental Studio | `family_general` | `reverse_trial` | Patient | `patient@smilecare.com` | `password` |
| `brighttooth` | BrightTooth Family & Braces | `orthodontics_implants` | `solo` | Owner | `admin@brighttooth.com` | `password` |
| `lumina` | Lumina Aesthetic & Cosmetic Dentistry | `cosmetic_aesthetic` | `clinic` | Owner | `admin@lumina.com` | `password` |
| `littlesmiles` | LittleSmiles Pediatric Dental Clinic | `pediatric_care` | `solo` | Owner | `admin@littlesmiles.com` | `password` |
