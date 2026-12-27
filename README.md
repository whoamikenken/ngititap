# NgitiTap — Multi-Tenant Dental Clinic Management System

Cloud-first, offline-resilient Progressive Web App (PWA) Dental Practice Management System built for small dental practices in the Philippines (designed for global portability).

## Architecture Overview

- **`backend/`**: Laravel JSON API (`/api/v1`), PostgreSQL 18 Row-Level Security (`FORCE ROW LEVEL SECURITY` with dual roles `ngititap_migrator` & `ngititap_app`), Redis caching/queues, MinIO private S3 storage, and Laravel Sanctum auth.
- **`frontend/`**: React 19 + TypeScript + Vite + Tailwind CSS + TanStack Query + Dexie.js + `vite-plugin-pwa` with strict Three-Zone UI isolation:
  - **Zone 1 (`/`)**: Customizable tenant clinic landing page with allowlisted templates and sanitized color/font tokens.
  - **Zone 2 (`/login`, `/patient/signup`)**: Locked system sign-in & RA 10173 patient onboarding (immune to clinic theming).
  - **Zone 3 (`/app/*`)**: Studio Ivory & Cobalt ("Hybrid Cobalt") authenticated workspace with Light/Dark mode, **Admin Studio** (12 full-width pill-nav modules), **Dentist Portal** (5 chairside views via Portal Switcher), and **Patient Mobile App** (6 responsive tabs).
- **Agent & Architecture Docs**: See [AGENT.md](AGENT.md), [GEMINI.md](GEMINI.md), and [docs/](docs/ARCHITECTURE.md).

---

## Prerequisites

- Docker & Docker Compose
- PHP 8.3+ (with `pdo_pgsql`, `pgsql`, `redis`, `mbstring`, `xml`, `curl`, `zip`, `bcmath`, `intl`) & Composer
- Node.js 20+ & npm

---

## Local Setup

### 1. Start Local Infrastructure (PostgreSQL 18, Redis 7, MinIO, Mailpit)

```bash
docker compose up -d
```

Services started:
- **PostgreSQL 18**: `localhost:5432` (databases `ngititap` & `ngititap_test`; roles `ngititap_migrator` & `ngititap_app`)
- **Redis 7**: `localhost:6379`
- **MinIO S3 API**: `http://localhost:9000` (Console: `http://localhost:9001`, private bucket `ngititap-private`)
- **Mailpit**: SMTP `localhost:1025`, Web UI `http://localhost:8025`

### 2. Setup Backend (`backend/`)

```bash
cd backend
composer install
cp .env.example .env
php artisan key:generate

# Run migrations via the privileged migrator role
php artisan migrate --database=pgsql_migrations

# Initialize the private MinIO S3 bucket (`ngititap-private`)
php artisan storage:init-private-bucket

# Seed demo clinics (smilecare, brighttooth, lumina & littlesmiles)
php artisan db:seed

# Run automated tests (including PostgreSQL RLS isolation tests as ngititap_app)
php artisan test

# Start the Laravel API server
php artisan serve --port=8000
```

### 3. Setup Frontend (`frontend/`)

```bash
cd frontend
npm install
cp .env.example .env

# Typecheck & production build
npx tsc --noEmit && npm run build

# Start the Vite dev server
npm run dev
```

---

## Testing Multi-Tenancy Locally (`smilecare`, `brighttooth`, `lumina`, `littlesmiles`)

All four demo clinics are seeded by `DatabaseSeeder`, each showcasing a distinct Zone 1 landing template. You can switch tenants either with `?clinic=<slug>` on `localhost:5173` (zero `/etc/hosts` config) or with wildcard subdomains via `lvh.me`:

### Query Parameter Mode (Instant on `localhost`)
- **SmileCare Dental Studio (`family_general` template, Teal theme, Reverse Trial)**:
  - Landing (Zone 1): `http://localhost:5173/?clinic=smilecare`
  - Locked Patient Signup (Zone 2): `http://localhost:5173/patient/signup?clinic=smilecare`
  - Sign-In (Zone 2): `http://localhost:5173/login?clinic=smilecare`
    - Owner (Admin Studio + Dentist Portal): `admin@smilecare.com` / `password`
    - Associate Dentist (Dentist Portal): `dentist@smilecare.com` / `password`
    - Patient (Patient Mobile App): `patient@smilecare.com` / `password`
- **BrightTooth Family & Braces (`orthodontics_implants` template, Indigo/Amber theme, Solo Plan)**:
  - Landing (Zone 1): `http://localhost:5173/?clinic=brighttooth`
  - Locked Patient Signup (Zone 2): `http://localhost:5173/patient/signup?clinic=brighttooth`
  - Staff Login (Zone 2): `http://localhost:5173/login?clinic=brighttooth` (`admin@brighttooth.com` / `password`)
- **Lumina Aesthetic & Cosmetic Dentistry (`cosmetic_aesthetic` template, Slate/Gold theme, Clinic Plan)**:
  - Landing (Zone 1): `http://localhost:5173/?clinic=lumina`
  - Locked Patient Signup (Zone 2): `http://localhost:5173/patient/signup?clinic=lumina`
  - Staff Login (Zone 2): `http://localhost:5173/login?clinic=lumina` (`admin@lumina.com` / `password`)
- **LittleSmiles Pediatric Dental Clinic (`pediatric_care` template, Teal/Terracotta theme, Solo Plan)**:
  - Landing (Zone 1): `http://localhost:5173/?clinic=littlesmiles`
  - Locked Patient Signup (Zone 2): `http://localhost:5173/patient/signup?clinic=littlesmiles`
  - Staff Login (Zone 2): `http://localhost:5173/login?clinic=littlesmiles` (`admin@littlesmiles.com` / `password`)

### Wildcard Subdomain Mode (`lvh.me` resolves to `127.0.0.1`)
- `http://smilecare.lvh.me:5173/`
- `http://brighttooth.lvh.me:5173/`
- `http://lumina.lvh.me:5173/`
- `http://littlesmiles.lvh.me:5173/`
