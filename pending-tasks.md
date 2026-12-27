# NgitiTap — Pending Tasks Backlog (Stitch Dental Clinic Admin Dashboard Parity)

Gap analysis and complete implementation backlog comparing Stitch project **`Dental Clinic Admin Dashboard`** (`projects/1512260199622598983`, 54 screens + `Hybrid Cobalt / Studio Ivory & Cobalt` Design System) against NgitiTap's current Zone 3 workspace (`main` @ `334c3af`).

> **Mandatory Guardrails for Every Task** (see [AGENT.md](AGENT.md)):
> - **PostgreSQL RLS**: Every new tenant-scoped table (`inventory_items`, `lab_cases`, etc.) MUST have `clinic_id` (UUID, indexed), `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `BelongsToClinic` global scope, and PHPUnit RLS tests run as `ngititap_app` (`NOBYPASSRLS`).
> - **Clinical Record Retention (RA 9484)**: NEVER hard-delete clinical records; use `SoftDeletes` (`deleted_at`).
> - **Immutable Audit Logging**: Every mutation MUST append to `audit_logs` (protected by DB trigger).
> - **Strict RBAC**: Patients MUST NEVER read private `clinical_notes` (SOAP notes) or other patients' records; receptionists MUST NEVER read/mutate private `clinical_notes`; associate dentists see only their own commissions on `/reports/my-commissions`.
> - **Zone 2 Stays Locked**: Do **NOT** theme, dark-mode, or restyle `frontend/src/features/system-auth/` (`/login`, `/patient/signup`). Studio Ivory & Cobalt + Dark Mode apply strictly to Zone 3 (`/app/*`).
> - **PWA Cache Safety**: TanStack Query keys include `clinicSlug`/`clinicId`; Dexie stays `ngititap_${clinicId}`; Service Worker stays `NetworkOnly` for `/api/v1/*` and signed S3/MinIO URLs.

---

## Stitch Source Assessment — `Dental Clinic Admin Dashboard` (`projects/1512260199622598983`)

- **Design System**: `Hybrid Cobalt — Design System` / **`Studio Ivory & Cobalt`** (`assets/canvas_node_node_18203020830650395010`)
  - **Light Palette**: `#FFF8F5` warm ivory ground, `#FFFFFF` cards, `#FCF2EB`/`#F6ECE6`/`#F0E6E0`/`#EAE1DA` warm tonal ladder, `#00288E` cobalt primary (`#DDE1FF` container), `#525C87` secondary, `#006D30` success, `#9B4500` warning, `#BA1A1A` error, `1px` `#C4C5D5` borders.
  - **Dark Palette**: `#17130F` warm dark ground, `#110D0A`/`#1F1B17`/`#231F1B`/`#2E2925`/`#393430` warm dark ladder, `#B8C4FF` cobalt-light primary (`#1E40AF` container), `#79DB8D` success, `#FFB68E` warning, `#FFB4AB` error, `1px` `#444653` borders.
  - **Typography**: **Crimson Pro** (page titles & financial KPIs), **Lato** (schedules, charts, tables, controls), **Spline Sans Mono** (FDI tooth codes, SC/PWD math, invoice numbers).
  - **Layout**: Full-width horizontal top navigation bar with pill-shaped (`rounded-full`) tabs freeing a 12-column bento workspace (`24px` margins, `20px` gaps), `16px` card corners, `10px` controls, `150ms`/`220ms` calm transitions, plus responsive mobile bottom navigation (`390px`) for Dentist & Patient mobile PWAs.
- **Screen Coverage Gap Matrix (54 Stitch Screens = 27 unique flows × Light/Dark)**:
  | Stitch Flow | Desktop / Mobile | Current NgitiTap Status | Action Needed |
  | :--- | :--- | :--- | :--- |
  | **Operations Overview** | Desktop (L/D) | **Missing** | Build `/api/v1/dashboard/overview` + 12-col Bento Overview home tab |
  | **Dentists & Roster** | Desktop (L/D) | **Partial** (basic staff list in Settings) | Add PRC license, specialty, commission bps, availability + top-level workspace |
  | **Inventory & Lab Tracking** | Desktop (L/D) | **Missing** | Add `inventory_items` + `lab_cases` tables (RLS), APIs, tests & workspace UI |
  | **Reports & Commissions** | Desktop (L/D) | **Missing** | Add `/api/v1/reports/{summary,commissions,my-commissions}` + workspace UI + CSV export |
  | **Digital Consent & Intake** | Desktop (L/D) | **Missing** (no admin console) | Add `/api/v1/consents` + chairside capture + admin compliance workspace |
  | **Dentist Portal** (5 screens: Dashboard, Schedule, Patients & History, Chairside Odontogram, Reports & Commission) | Desktop + Mobile `390px` (L/D) | **Missing** | Build dedicated Dentist Portal (default for `associate_dentist`, switchable for `owner`) + Mobile bottom nav |
  | **Patient Mobile App** (6 screens: Home & Schedule, Treatment History & Care, X-Rays & Attachments, Book a Visit, Edit Profile, Digital Consent & Intake) | Mobile `390px` + Desktop (L/D) | **Minimal** (read-only profile card only) | Add full self-service `/api/v1/patient/me/*` endpoints + 6-tab responsive Patient Portal |
  | **Existing 7 Admin Modules** (Patients, Schedule, Odontogram, Treatments, Billing, Reminders, Settings) | Desktop (L/D) | **Built** (cool slate sidebar, light only) | Restyle to Studio Ivory & Cobalt + full Light/Dark Mode + horizontal pill top-bar shell |

---

## Task Group 1 — Backend: Inventory & Lab Tracking (RLS + Audit Logs)

- [x] Migration: `inventory_items` (`id` UUID PK, `clinic_id` UUID indexed FK, `sku`, `name`, `category` [`consumable`, `instrument`, `medication`, `implant`, `orthodontic`, `other`], `unit`, `quantity_on_hand` int, `reorder_level` int, `unit_cost_centavos` bigint, `supplier_name`, `expires_at` nullable date, `notes`, timestamps, `softDeletesTz`) and `lab_cases` (`id` UUID PK, `clinic_id` UUID indexed FK, `patient_id` UUID FK, `dentist_user_id` nullable UUID FK, `lab_name`, `case_type`, `tooth_fdi` nullable smallint, `shade` nullable string, `status` [`ordered`, `in_production`, `received`, `delivered`, `cancelled`], `sent_at` nullable timestamptz, `due_at` nullable timestamptz, `received_at` nullable timestamptz, `lab_fee_centavos` bigint default 0, `notes`, timestamps, `softDeletesTz`) — both with `ENABLE` + `FORCE ROW LEVEL SECURITY` and `tenant_isolation_policy`.
- [x] Models (`InventoryItem`, `LabCase` with `BelongsToClinic`, `HasUuids`, `SoftDeletes`), Form Requests, `InventoryController` (`/api/v1/inventory`, `POST /api/v1/inventory/{id}/adjust` stock delta + low-stock indicator, soft-delete) and `LabCaseController` (`/api/v1/lab-cases`, status transition endpoint, soft-delete), all writing `audit_logs`, staff RBAC (`patient` blocked with `403`).
- [x] PHPUnit feature tests (`InventoryAndLabTest.php`) covering PostgreSQL RLS isolation as `ngititap_app`, stock adjustments & negative-stock guards, low-stock filter, lab case lifecycle transitions, RA 9484 soft-delete, and RBAC.
- [x] Update `docs/API_CONTRACTS.md`.

---

## Task Group 2 — Backend: Dentist Profiles/Roster, Operations Overview & Reports/Commissions

- [x] Migration: Add nullable practitioner profile fields to `clinic_memberships` (`prc_license_number`, `specialty`, `commission_rate_bps` int default 0 [0–10000 basis points], `availability_json` jsonb, `chair_assignment`) — preserving existing RLS policies.
- [x] Extend `ClinicStaffController` (`GET /api/v1/clinic/staff`, `POST /api/v1/clinic/staff/invite`, `PATCH /api/v1/clinic/staff/{membershipId}`) so owners can view/update practitioner PRC license, specialty, commission rate (bps), chair assignment, and weekly availability (also expose read-only `GET /api/v1/clinic/dentists` for staff/patient booking selectors).
- [x] `DashboardOverviewController` (`GET /api/v1/dashboard/overview`): returns live tenant-scoped KPIs (today's appointments & walk-in queue breakdown, active patients & cap utilization, today & month collections + outstanding AR in centavos, pending reminders, low-stock inventory count, active/overdue lab cases, recent `audit_logs` feed, plus dentist-scoped `my_today_appointments` when caller is a dentist).
- [x] `ReportsController`:
  - `GET /api/v1/reports/summary` (`owner` / `receptionist` / `associate_dentist` scoped appropriately): revenue, VAT/Non-VAT & SC/PWD discount totals, collections by payment method, outstanding AR, appointment completion & no-show counts over `from`/`to` date range.
  - `GET /api/v1/reports/commissions` (`owner` only; non-owners `403`): exact integer-centavo commission payout breakdown per dentist based on `commission_rate_bps` and paid invoices / completed treatments.
  - `GET /api/v1/reports/my-commissions` (`owner`, `associate_dentist`, `hygienist`): personal commission & completed visits statement scoped strictly to `auth()->id()`.
- [x] Seed richer demo data in `DatabaseSeeder.php` (add `dentist@smilecare.com` / `password` as `associate_dentist` with PRC license & 30% commission, `patient@smilecare.com` / `password` linked to Clarissa Mendoza with RA 10173 consent + sample appointment, plus sample inventory items incl. 1 low-stock alert, lab cases, and invoices so all portals have rich live data immediately).
- [x] PHPUnit feature tests (`OverviewAndReportsTest.php`) covering RLS as `ngititap_app`, exact centavo commission math, RBAC, and overview KPIs.
- [x] Update `docs/API_CONTRACTS.md`.

---

## Task Group 3 — Backend: Digital Consent & Intake Admin + Full Patient Self-Service Portal APIs

- [x] Admin `ConsentIntakeController`:
  - `GET /api/v1/consents`: lists clinic RA 10173 consent records joined with patient demographics, consent version, IP/user-agent, and fresh 5-minute signed URL for sealed PDF (`sealed_pdf_file_id`). Supports search & missing-consent filter.
  - `POST /api/v1/patients/{patientId}/consents`: records chairside/walk-in RA 10173 digital consent, generates and persists sealed RA 10173 PDF via `SealedConsentPdfService`, writes `audit_logs`.
- [x] Patient Self-Service APIs (strictly scoped to `auth()->id()`'s own `patients` record in the active clinic via RLS + `user_id` check; NEVER expose private `clinical_notes` or other patients!):
  - `PATCH /api/v1/patient/me`: patient updates own contact phone (`+63` normalized), email, `guardian_name`, `life_threatening_allergies`, and `medical_history_json` + `audit_logs`.
  - `GET /api/v1/patient/me/appointments`, `POST /api/v1/patient/me/appointments` (self-service visit booking with conflict check), `POST /api/v1/patient/me/appointments/{appointmentId}/cancel` (cancel own scheduled visit).
  - `GET /api/v1/patient/me/treatments`: read-only view of patient's own treatment plans & odontogram summary (strictly zero `clinical_notes` SOAP data!).
  - `GET /api/v1/patient/me/files`: read-only list of patient's own `patient_files` (X-rays, intraoral photos, sealed consent PDFs) with fresh 5-minute signed URLs.
  - `GET /api/v1/patient/me/consents` & `POST /api/v1/patient/me/consents`: view signed RA 10173 consents (with sealed PDF signed URL) and submit updated medical intake / consent renewal.
- [x] PHPUnit feature tests (`ConsentAndPatientPortalTest.php`) proving RLS as `ngititap_app`, cross-patient isolation (`403`/`404`), zero SOAP note leakage to patients, self-service booking/cancellation, profile editing, and sealed consent PDF generation.
- [x] Update `docs/API_CONTRACTS.md`.

---

## Task Group 4 — Frontend: Studio Ivory & Cobalt Design System, Light/Dark Mode & Horizontal Top-Bar Shell

- [x] Load **Crimson Pro** (600/700), **Lato** (400/700), and **Spline Sans Mono** (400/500/600) in `frontend/index.html` and add `.hc-workspace-scope` Light (`#FFF8F5` ivory / `#00288E` cobalt) and Dark (`#17130F` warm dark / `#B8C4FF` cobalt-light) CSS variables + typography helpers in `frontend/src/index.css` — scoped strictly to Zone 3 (`/app/*`) so Zone 1 templates and Zone 2 locked auth remain completely unaffected.
- [x] Create `frontend/src/lib/workspaceTheme.ts` (`useWorkspaceTheme` hook persisting `light` / `dark` in `localStorage` with accessible Light/Dark toggle button).
- [x] Refactor `frontend/src/features/workspace/ClinicWorkspaceShell.tsx` to match Stitch's **Editorial Studio Operations** shell:
  - Full-width horizontal top navigation bar with pill-shaped (`rounded-full`) navigation tabs (`Operations Overview`, `Patients & Charts`, `Schedule & Queue`, `5-Surface FDI Odontogram`, `Treatment Plans`, `Billing Ledger`, `Inventory & Lab`, `Reports & Commissions`, `Digital Consent`, `Reminders`, `Dentists & Roster`, `Settings`), freeing the entire horizontal canvas for a 12-column bento workspace.
  - Role-aware portal switching:
    - `owner`: Admin Dashboard default + one-click toggle to **Dentist Portal** preview.
    - `associate_dentist` / `hygienist`: **Dentist Portal** default (with access to clinical modules).
    - `receptionist`: Admin front-desk navigation (excluding owner-only Settings/Commissions and server-blocked private SOAP notes).
    - `patient`: Full 6-tab **Patient Portal / Mobile PWA** (with responsive `390px` bottom navigation bar + Light/Dark toggle).
  - Keep connectivity indicator, Dexie outbox status badge + **Sync Now** button, View Public Page link, and Sign Out button cleanly integrated in the top bar.

---

## Task Group 5 — Frontend: New Admin Modules & Role Portals (Light + Dark Mode, Desktop + Mobile `390px`)

- [x] **Operations Overview** (`frontend/src/features/overview/OperationsOverviewView.tsx`): 12-column Studio Ivory & Cobalt bento dashboard showing live KPIs (`Crimson Pro` metrics + `Spline Sans Mono` figures), live walk-in queue preview, low-stock & overdue lab alerts, plan capacity meter, and recent `audit_logs` timeline with quick jumps to each module.
- [x] **Dentists & Roster** (`frontend/src/features/roster/DentistsRosterView.tsx`): Dedicated top-level practitioner & staff directory with PRC license #, specialty, commission rate %, chair assignment, weekly availability editor, and owner-only invite/role/status controls (reusing last-active-owner `422` guard).
- [x] **Inventory & Lab Tracking** (`frontend/src/features/inventory/InventoryLabView.tsx`): Dual-tab Inventory & Dental Lab workspace with low-stock warning pills, stock restock/consume adjustment modal, SKU/expiry tracking, and dental lab case lifecycle tracker (`ordered` → `in_production` → `received` → `delivered`) linked to patient & FDI tooth.
- [x] **Reports & Commissions** (`frontend/src/features/reports/ReportsCommissionsView.tsx`): Date-range filtered financial & operational analytics (revenue, BIR VAT/Non-VAT & SC/PWD discounts, payment method breakdown, collections vs AR), per-dentist commission payout table (`Spline Sans Mono` centavo math), and client-side CSV export.
- [x] **Digital Consent & Intake** (`frontend/src/features/consents/DigitalConsentIntakeView.tsx`): RA 10173 compliance registry showing all signed consents, missing-consent alerts, sealed PDF 5-minute signed URL viewer, and chairside digital consent capture modal for walk-in patients.
- [x] **Dentist Portal** (`frontend/src/features/dentist/DentistPortalView.tsx`): Dedicated 5-view portal (`My Dashboard`, `My Schedule`, `My Patients & History`, `Chairside Odontogram`, `My Reports & Commission`) with responsive `1280px` desktop pill bar + `390px` mobile bottom tab bar in both Light & Dark Mode.
- [x] **Patient Mobile & Desktop Portal** (`frontend/src/features/patients/PatientPortalView.tsx` + subviews): Full 6-tab responsive PWA matching Stitch's 6 Patient Mobile App screens (`Home & Schedule`, `Treatment History & Care`, `X-Rays & Attachments` with 5-min signed URLs, `Book a Visit`, `Edit Profile`, `Digital Consent & Intake`) with persistent red allergy alert banner, `390px` mobile bottom tab bar, and Light/Dark Mode.

---

## Task Group 6 — Frontend: Dark Mode & Studio Ivory Polish Across Existing Modules + Tests & Visual UX Audit

- [x] Polish existing 7 Zone 3 views (`PatientDirectoryView`, `ScheduleQueueView`, `OdontogramChartView`, `ClinicalWorkspaceView`, `BillingLedgerView`, `RemindersQueueView`, `ClinicSettingsView`) so every view renders crisply in Studio Ivory & Cobalt **both Light Mode and Dark Mode** with readable contrast and `Spline Sans Mono` numeric/FDI alignment.
- [x] Update plain demo credentials hint in `LoginFlow.tsx` (optional: keep Zone 2 strictly unthemed/locked) and update `AGENT.md` + `README.md` with new demo dentist & patient accounts.
- [x] Add Vitest unit tests + expand Playwright E2E suite covering Operations Overview, Inventory & Lab, Reports & Commissions, Digital Consent, Dentists & Roster, Dentist Portal, 6-tab Patient Mobile App (`390×844`), Light/Dark Mode toggle, and strict Zone 2 lock.
- [x] Run full verification gauntlet (Pint, PHPUnit RLS/RBAC, `oxlint`, `tsc --noEmit`, Vitest, `vite build`, Playwright E2E) + live visual screenshot audit across Light & Dark Mode at Desktop (`1280×1024`) and Mobile (`390×884`), and check off all completed items cleanly.
