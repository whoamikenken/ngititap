# NgitiTap — Performance & Optimization Tasks (`tasks-performance.md`)

Prioritized engineering backlog derived from the Principal Performance & Database Architecture Audit of `backend/` (Laravel 12, PostgreSQL 18 RLS, Redis, MinIO/S3) and `frontend/` (React 19, Vite PWA, TanStack Query, Dexie).

> **Guardrails**:
> - **Never weaken PostgreSQL RLS** (`clinic_id`, `ENABLE`/`FORCE ROW LEVEL SECURITY`, `ngititap_app` tests).
> - **Always prefix Redis cache keys with `clinic:{clinic_id}:...`** and invalidate cleanly on mutations.
> - **Never cache `/api/v1/*` or signed S3/MinIO URLs in Service Worker Cache Storage**.
> - **Never auto-commit or push** — stage completed changes (`git add`) only.

---

## P0 — High-Impact Database & Query Efficiency

- [x] **PERF-DB-1: Replace Unbounded Full-Table Invoice Hydration (`withSum`) with Single SQL Aggregates**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/DashboardOverviewController.php:94-101`, `backend/app/Http/Controllers/Api/V1/BillingController.php:96-108`
  - Replace `Invoice::where('status', '!=', 'voided')->withSum('payments', 'amount_centavos')->get()` + PHP `->sum()` loops with a single PostgreSQL aggregate query (`LEFT JOIN (SELECT invoice_id, SUM(amount_centavos) AS paid FROM payments GROUP BY invoice_id)`) returning `total_billed_centavos`, `total_collected_centavos`, and `total_outstanding_centavos` in constant memory `O(1)`.
- [x] **PERF-DB-2: Push `ReportsController::summary()` & `commissions()` Aggregations from PHP Memory into PostgreSQL**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/ReportsController.php:70-156` (and `commissions()` / `birOrSummary()`)
  - Replace unbounded `->get()` hydration of all period invoices, payments, and appointments with SQL `SUM(...)`, `COUNT(*) FILTER (WHERE ...)`, `GROUP BY method`, and `GROUP BY DATE_TRUNC('day', paid_at AT TIME ZONE 'UTC')`.
- [x] **PERF-DB-3: Eliminate Sequential Full-Table Scans on `ILIKE '%...%'` & `CAST(id AS TEXT)` Search Filters**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/PatientController.php:66-75`, `BillingController.php:76-87`, `ConsentIntakeController.php:57-65,88-99`, `InventoryController.php:82-89`, `ReminderController.php:103-114`, `HmoClaimController.php:52-61`
  - Add a PostgreSQL migration enabling `pg_trgm` (`CREATE EXTENSION IF NOT EXISTS pg_trgm`) and adding `GIN (... gin_trgm_ops)` indexes on `patients` (`first_name`, `last_name`, `phone`, `email`, and full-name expression), `invoices` (`invoice_number`), `inventory_items` (`name`, `sku`), and `hmo_claims` (`hmo_provider`, `loa_number`).
  - Short-circuit exact UUID searches when the query matches UUID format instead of `CAST(id AS TEXT) ILIKE`.
- [x] **PERF-DB-4: Add Cursor/Offset Pagination Across High-Growth List Endpoints**
  - **Targets**: `PatientController::index`, `BillingController::index`, `ConsentIntakeController::index`, `InventoryController::index`, `LabCaseController::index`, `HmoClaimController::index`, `SterilizationLogController::index`, `ReminderController::index`
  - Replace hard `limit(100)` / `limit(200)` caps with proper `per_page` (default `25`–`50`, max `100`) and `page` pagination metadata while preserving backward compatibility for existing consumers.

---

## P0 — High-Impact Runtime Memory, Streaming & Async I/O

- [x] **PERF-MEM-1: Stream Clinical File Uploads & Logo Downloads Instead of Loading Full Bytes into PHP RAM**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/PatientFileController.php:114-135`, `ClinicStaffController.php:480`, `ClinicSettingsController.php:161`, `ClinicLandingController.php:84`
  - Replace `file_get_contents($realPath)` + `hash('sha256', $contents)` + `Storage::disk('s3')->put($key, $contents)` with `hash_file('sha256', $realPath)`, `$uploadedFile->getSize()`, and `Storage::disk('s3')->putFileAs(...)` (streamed upload).
  - Replace `$disk->get($logoPath)` in `ClinicLandingController::logo()` with `Storage::disk('public')->response($logoPath, null, [...])` (streamed response + `ETag` / `304 Not Modified`).
- [x] **PERF-ASYNC-1: Move Sealed Consent PDF Generation & S3 Writes Out of Synchronous DB Transactions**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/ConsentIntakeController.php:234-265`, `PatientRegistrationController.php`, `PatientPortalController.php:522`
  - Ensure S3/MinIO object uploads (`put`) never execute while holding an open PostgreSQL write transaction; for high-concurrency clinics, support post-commit sealing or queued `GenerateSealedConsentPdfJob` with immediate status feedback.

---

## P1 — Caching & Query Consolidation

- [x] **PERF-CACHE-1: Consolidate `/api/v1/dashboard/overview` Queries & Add Short-TTL Tenant Redis Cache**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/DashboardOverviewController.php:58-215`
  - Remove per-request `Schema::hasTable('inventory_items')` and `Schema::hasTable('lab_cases')` calls (adds 2 unnecessary `information_schema` queries on every dashboard load).
  - Consolidate single-table counts using PostgreSQL `COUNT(*) FILTER (WHERE ...)` (cutting ~18 queries down to ~6).
  - Cache clinic-level KPIs & `sidebar_counts` in Redis under `clinic:{clinic_id}:overview:v1` (30–60s TTL) with targeted invalidation on patient/appointment/invoice/inventory/consent mutations.
- [x] **PERF-CACHE-2: Stop Minting Up to 400 S3 Pre-Signed URLs Per `GET /api/v1/consents` Request**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/ConsentIntakeController.php:105-110, 310`
  - Return `sealed_pdf_file_id` and `signature_file_id` in list responses and mint 5-minute signed URLs on-demand when a staff member opens a consent PDF/signature (`GET /api/v1/consents/{consentId}/signed-url`), eliminating ~400 synchronous HMAC signing operations per page load.
- [x] **PERF-CACHE-3: Cache Public/Staff Dentist Roster (`clinic:{clinic_id}:dentists:v1`)**
  - **Targets**: `backend/app/Http/Controllers/Api/V1/ClinicStaffController.php:115`
  - Cache read-only active dentist list (`GET /api/v1/clinic/dentists`) in Redis with `clinic:{clinic_id}:dentists:v1` (5-min TTL) and bust on staff invite/update/avatar upload.

---

## P0/P1 — Frontend Bundle Splitting & Runtime Rendering

- [x] **PERF-FE-1: Code-Split Zone 3 Modules & Role Portals via `React.lazy()` + Vite `manualChunks`**
  - **Targets**: `frontend/src/features/workspace/ClinicWorkspaceShell.tsx:46-61`, `frontend/src/App.tsx:3-7`, `frontend/vite.config.ts`
  - Convert all 12 Zone 3 Admin modules (`OperationsOverviewView`, `PatientDirectoryView`, `ScheduleQueueView`, `OdontogramChartView`, `ClinicalWorkspaceView`, `BillingLedgerView`, `InventoryLabView`, `ReportsCommissionsView`, `DigitalConsentIntakeView`, `RemindersQueueView`, `DentistsRosterView`, `ClinicSettingsView`), `DentistPortalView`, `PatientPortalView`, and Zone 2 routes (`LoginFlow`, `PatientSignupFlow`, `ResetPasswordFlow`) to `React.lazy()` wrapped in `<Suspense>`.
  - Configure `build.rolldownOptions.output.codeSplitting` (or `manualChunks`) in `frontend/vite.config.ts` to separate vendor chunks (`react`, `@tanstack/react-query`, `dexie`, `lucide-react`) so the initial entry chunk drops from **1,171 KB** (`270 KB` gzip) to **< 250 KB** (`< 80 KB` gzip).
- [x] **PERF-FE-2: Isolate 15-Second Footer Clock into `<FooterLiveClock />` to Stop Full Workspace Re-Renders**
  - **Targets**: `frontend/src/features/workspace/ClinicWorkspaceShell.tsx:234-239, 434-441`
  - Extract the `now` state and `setInterval(..., 15_000)` out of the 1,793-line root `ClinicWorkspaceShell` into a dedicated memoized `<FooterLiveClock />` leaf component so ticking the clock never re-renders the active clinical module tree.
- [x] **PERF-FE-3: Debounce Search Inputs Across Directory, Billing, Inventory, Consents & Reminders**
  - **Targets**: `frontend/src/features/patients/PatientDirectoryView.tsx:108-112`, `BillingLedgerView.tsx`, `InventoryLabView.tsx`, `DigitalConsentIntakeView.tsx`, `RemindersQueueView.tsx`
  - Introduce a reusable `useDebouncedValue(value, 250)` hook so typing a 12-character patient name triggers **1** API query instead of **12** concurrent `ILIKE` database queries.
- [x] **PERF-FE-4: Configure Explicit `staleTime` & `gcTime` Defaults on TanStack Query Client**
  - **Targets**: `frontend/src/App.tsx:10-17`, `frontend/src/features/workspace/ClinicWorkspaceShell.tsx:304-315`
  - Set sensible `staleTime: 30_000` defaults on `QueryClient` and `staleTime: 60_000` on `overview` / `quickPatients` queries to prevent redundant background refetches on every tab switch.
