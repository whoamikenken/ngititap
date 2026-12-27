# NgitiTap — Completed Tasks Archive

Completed backlog items moved from [pending-tasks.md](pending-tasks.md) after full backend, frontend, Playwright E2E, and live Cloudflare HTTPS visual UI/UX verification on `main`.

> **Guardrails Preserved Across Every Change** (see [AGENT.md](AGENT.md)):
> - **Zone 1 (`/`) only**: Custom templates hydrate strictly from validated API JSON fields (`clinic`, `landing`) and allowlisted CSS custom properties (`--clinic-primary`, `--clinic-accent`) + allowlisted font/template tokens (`alata-instrument`, `family_general`, `cosmetic_aesthetic`, `orthodontics_implants`, `pediatric_care`, `classic`). Zero raw CSS, zero raw JS, zero `dangerouslySetInnerHTML`, zero unverified external image URLs.
> - **Zone 2 (`/login`, `/patient/signup`) stays locked**: Zero styling/theme overrides in `frontend/src/features/system-auth/` (only plain demo account email hints updated in `LoginFlow.tsx`). All template CTAs route into Zone 2 via `withTenantPath(...)`.
> - **Tenant isolation & RLS**: PostgreSQL RLS (`ngititap_app` `NOBYPASSRLS`), `BelongsToClinic`, Redis `clinic:{clinic_id}:landing` cache invalidation, and append-only `audit_logs` remain intact.

---

## Completed Release — Zone 1 Stitch Design System Templates & 4 Seeded Demo Clinics (2026-12-27)

### Stitch Source Reference & Fidelity Note
- **Stitch Project**: `Dental Clinic Landing Page Designs` (`projects/1909767797265795417`)
- **Design System**: `Dental Care — Design System` (`assets/canvas_node_node_9755016552947975460`)
  - **Style**: Modern Clinical Minimalism — tonal surface layering (`#F7FAF9` surface, `#F1F4F3` low, `#FFFFFF` lowest, `#EBEEEE` container, `1px` `#BEC9C8` outline-variant borders), calm `150ms`/`250ms` transitions respecting `prefers-reduced-motion`, pill CTAs (`rounded-full`), `16px`–`32px` card corners, `tabular-nums` for hours/pricing/metrics.
  - **Typography Pairing (`alata-instrument`)**: **Alata** (display & headlines), **Instrument Sans** (body, forms, nav), **Red Hat Mono** (tabular metrics, codes, pricing).
- **Transparent Fidelity Note**: `StitchMCP:download_file` hit an environment stdio JSON-RPC line-length limit (`inbound JSON-RPC frame exceeded the configured maximum line length`) on raw per-screen HTML files (`node_17446057134341998292`, etc.). Fidelity was therefore engineered and audited directly against Stitch's complete exported `Dental Care — Design System` (`design-system.json`, containing all light/dark surface tokens, typography scales, motion curves, voice guidelines, and canonical HTML sticker sheets for Accordion, Button, Card, and Input Field) and our structured `SPEC.md` blueprint across Desktop (`1280×800`) and Mobile (`390×844`) — design-system-faithful rather than a pixel-exact diff against raw Stitch screen HTML.

| Template Key | Specialty | Assigned Demo Clinic | Live Subdomain |
| :--- | :--- | :--- | :--- |
| `family_general` | Family & General Dentistry | `smilecare` | `https://smilecare.ngititap.live` |
| `orthodontics_implants` | Orthodontics & Implants | `brighttooth` | `https://brighttooth.ngititap.live` |
| `cosmetic_aesthetic` | Cosmetic & Aesthetic Dentistry | `lumina` | `https://lumina.ngititap.live` |
| `pediatric_care` | Pediatric Dental Care | `littlesmiles` | `https://littlesmiles.ngititap.live` |
| `classic` | Built-in default fallback | Default fallback | — |

---

### Task Group 1 — Backend: Allowlisted Zone 1 Templates, Font Pairing & Clinic Provisioning

- [x] **Allowlisted Template & Font Tokens**:
  - Added `ALLOWED_TEMPLATES = ['classic', 'family_general', 'cosmetic_aesthetic', 'orthodontics_implants', 'pediatric_care']` and `'alata-instrument'` to `ALLOWED_FONTS` in `backend/app/Models/ClinicLandingConfig.php`.
- [x] **API Validation & Response**:
  - Updated `backend/app/Http/Requests/Api/V1/UpdateLandingConfigRequest.php` to validate `theme_tokens.template` (`Rule::in(ClinicLandingConfig::ALLOWED_TEMPLATES)`) and updated `theme_tokens.font`, rejecting invalid values with `422`.
  - Updated `backend/app/Http/Controllers/Api/V1/ClinicLandingController.php` (`show` & `update`) to sanitize `theme_tokens.template` (falling back to `'classic'`) and omitted/non-string keys safely, preserve omitted `theme_tokens` keys on partial patches, bust `clinic:{clinic_id}:landing` Redis cache, and append `audit_logs` on update.
- [x] **Clinic Provisioning (`clinic:provision`)**:
  - Added optional `--template=family_general` flag to `backend/app/Console/Commands/ProvisionClinic.php` and `template` validation to `backend/app/Services/ClinicProvisioningService.php` with default Dental Care tokens (`#005454`, `#14B8A6`, `alata-instrument`, validated `template`).
- [x] **Backend Feature Tests**:
  - Expanded `ApiV1FoundationTest.php`, `ClinicSettingsAndStaffTest.php`, and `ClinicProvisioningTest.php` covering template switching, `'alata-instrument'` font validation, `422` rejection of invalid template keys, `'classic'` fallback, partial patches, cache busting, and `--template=...` provisioning.

---

### Task Group 2 — Seed 2 Additional Sample Clinics (4 Demo Clinics Total)

- [x] **Updated `backend/database/seeders/DatabaseSeeder.php`** with 4 dedicated live demo clinics (all using owner email `admin@<slug>.com` and password `password`):
  1. **`smilecare`** — *SmileCare Dental Studio* (`admin@smilecare.com`, `reverse_trial`, `non_vat`, `family_general`, `alata-instrument`, `#005454` / `#14B8A6`)
  2. **`brighttooth`** — *BrightTooth Family & Braces* (`admin@brighttooth.com`, `solo`, `vat_registered`, `orthodontics_implants`, `alata-instrument`, `#4338CA` / `#F59E0B`)
  3. **`lumina`** — *Lumina Aesthetic & Cosmetic Dentistry* (`admin@lumina.com`, `clinic`, `vat_registered`, `patient_cap: 2500`, `cosmetic_aesthetic`, `alata-instrument`, `#1E293B` / `#C2854C`, BGC Taguig, 2 sample patients incl. allergy record)
  4. **`littlesmiles`** — *LittleSmiles Pediatric Dental Clinic* (`admin@littlesmiles.com`, `solo`, `non_vat`, `patient_cap: 500`, `pediatric_care`, `alata-instrument`, `#0F6E6E` / `#D97757`, Alabang Muntinlupa, 2 pediatric sample patients with `guardian_name` & allergies)
- [x] **Re-seeded & verified live subdomains**: Ran `php artisan db:seed && php artisan cache:clear` on `ngititap` and confirmed all 4 clinics resolve live over `https://{slug}.ngititap.live`.

---

### Task Group 3 — Frontend: Dental Care Design System Primitives & 4 Responsive Templates (Desktop `1280px` + Mobile `390px`)

- [x] **Design System Extraction & Spec**: Synthesized Stitch's `Dental Care — Design System` (`design-system.json`) into full Desktop (`1280px`) + Mobile (`390px`) template specifications (`SPEC.md`). *(See Transparent Fidelity Note above regarding `StitchMCP:download_file` JSON-RPC frame limit.)*
- [x] **Typography & Zone 1 Design System Tokens**:
  - Loaded **Alata**, **Instrument Sans**, and **Red Hat Mono** cleanly in `frontend/index.html` and added `.font-clinic-alata-instrument`, `.dc-landing-scope`, tonal surfaces, `color-mix()` tenant bridge, and `prefers-reduced-motion` rules in `frontend/src/index.css`.
  - Added `AllowedClinicTemplate` and `'alata-instrument'` to `frontend/src/types/api.ts`, and `ALLOWED_TEMPLATES` + `sanitizeTemplateToken()` to `frontend/src/lib/tenant.ts`.
- [x] **Shared Safe Zone 1 Design System Primitives** (`frontend/src/features/landing/components/`):
  - Implemented `types.ts`, `LandingPillButton.tsx`, `LandingAccordionGroup.tsx` (native `<details name>`/`<summary>`), `LandingServiceCard.tsx`, `LandingHeader.tsx` (with accessible mobile drawer), `LandingMobileStickyCta.tsx`, `LandingHoursContactSection.tsx`, and `LandingFooter.tsx`.
- [x] **Implemented 5 Lazy-Loaded Responsive React Templates** under `frontend/src/features/landing/templates/`:
  - [x] `FamilyGeneralTemplate.tsx` (`family_general`)
  - [x] `CosmeticAestheticTemplate.tsx` (`cosmetic_aesthetic`)
  - [x] `OrthodonticsImplantsTemplate.tsx` (`orthodontics_implants`)
  - [x] `PediatricCareTemplate.tsx` (`pediatric_care`)
  - [x] `ClassicLandingTemplate.tsx` (`classic` fallback)
  - Refactored `ClinicLandingRenderer.tsx` with `React.lazy` + `Suspense`, sanitized CSS custom properties, and 4-clinic localhost preview bar.
- [x] **Localhost Preview Bar & Login Demo Hints**:
  - Updated localhost preview bar in `ClinicLandingRenderer.tsx` for all 4 demo clinics.
  - Updated plain demo account hint text ONLY in `frontend/src/features/system-auth/LoginFlow.tsx` (zero Zone 2 styling/theme edits).

---

### Task Group 4 — Zone 3 Landing Builder: Visual Template & Font Selector

- [x] **Updated `frontend/src/features/settings/LandingBuilderPanel.tsx`**:
  - Added 5-card visual **Landing Page Template** selector with descriptions, active indicator, and direct "Open Live Page" preview link.
  - Added `'alata-instrument'` (*Alata + Instrument Sans — Dental Care Default*) to the font dropdown.
  - Persists `theme_tokens.template` and `theme_tokens.font` via `PATCH /api/v1/clinic/landing-config`, invalidating `['clinic', clinicSlug, 'landing']` immediately.

---

### Task Group 5 — Automated Tests, Docs & Live Desktop + Mobile Verification

- [x] **Vitest Unit Tests**:
  - Updated `sanitizer.test.ts` and `ClinicLandingRenderer.test.tsx`; added `LandingFoundation.test.tsx`, `FamilyAndOrthoTemplates.test.tsx`, and `CosmeticAndPediatricTemplates.test.tsx`.
- [x] **Playwright E2E Tests (Desktop `1280×800` + Mobile `390×844`)**:
  - Extended `frontend/e2e/zone1-branding.spec.ts` and `frontend/e2e/zone2-patient-signup.spec.ts` covering all 4 demo clinics across Desktop and Mobile viewports, interactive plan filters/age-stage tabs/native accordions/mobile drawer, zero horizontal overflow, 404 handling, and locked Zone 2 auth UI.
- [x] **Documentation**:
  - Updated `docs/API_CONTRACTS.md`, `AGENT.md`, and `README.md`.
- [x] **Full Verification Gauntlet & Live Visual UI/UX Audit**:
  - **Backend**: `./vendor/bin/pint --test` passed; `php artisan test` **98/98 passed** (1,393 assertions).
  - **Frontend**: `npm run lint` (`oxlint`: 0 warnings, 0 errors across 61 files); `npx tsc --noEmit` clean; `npm test` (Vitest: **7/7 files, 65/65 tests passed**); `npm run build` clean (all 5 lazy template chunks + PWA SW emitted).
  - **Playwright E2E**: `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` **15/15 passed**.
  - **Live Cloudflare HTTPS Visual UI/UX Audit**: Verified all 4 subdomains (`https://smilecare.ngititap.live`, `https://brighttooth.ngititap.live`, `https://lumina.ngititap.live`, `https://littlesmiles.ngititap.live`) at Desktop `1280×800` and Mobile `390×844` — HTTP `200`, `0` console/page/network errors, `Alata`/`Instrument Sans`/`Red Hat Mono` loaded, `0` horizontal overflow, WCAG AA/AAA contrast (`>= 6.0:1`), `96px` mobile footer clearance above the `71px` sticky CTA bar, and single-line untruncated desktop headers after header polish fix (`fa50ad2`).

---

### Integrated Commits on `main`
- `2500dd4` — `feat(backend): add allowlisted Zone 1 landing templates, alata-instrument font, clinic provisioning --template, and 4 seeded demo clinics`
- `fbd2552` — `feat(frontend): add Dental Care design system foundation, Zone 1 primitives, lazy template registry, and Zone 3 template/font selector`
- `edd9f6d` — `feat(landing): implement FamilyGeneral and OrthodonticsImplants Stitch templates`
- `086e404` — `feat(landing): implement CosmeticAestheticTemplate and PediatricCareTemplate with tests`
- `fa50ad2` — `fix(landing): tighten desktop header nav links and CTA labels for lumina and littlesmiles`
- `6497e73` — `test(e2e): cover all 4 Stitch demo clinics across desktop and mobile viewports`

---

## Archived Completed Backlogs (2026-12-27)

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

---

# NgitiTap — Production & Full-Module E2E Test Suite Backlog (Playwright)

Comprehensive Playwright E2E test plan to bring the E2E suite up to parity with **production subdomain deployments** (`https://{slug}.ngititap.live` / production root domain) and **all newly added & updated modules** across Zones 1, 2, and 3.

> **Production Safety & Execution Policy**:
> - Tag every test cleanly with `@prod-smoke` (strictly read-only, safe to run against live production) vs `@mutating` (creates/edits/soft-deletes records; runs against local/staging/CI databases only, skipped when `PLAYWRIGHT_READONLY=true`).
> - Support both **subdomain routing** (`https://{slug}.${PLAYWRIGHT_ROOT_DOMAIN}`) and **localhost query routing** (`http://localhost:5173/?clinic={slug}`) via a shared E2E URL helper (`frontend/e2e/helpers/tenantUrl.ts`).
> - Never hard-code production credentials in git; support env overrides (`E2E_OWNER_EMAIL`, `E2E_OWNER_PASSWORD`, `E2E_DENTIST_EMAIL`, `E2E_PATIENT_EMAIL`, etc.) with seeded demo defaults for local/staging.

---

## E2E Group 1 — Production Harness, Subdomain Routing & CI/CD Integration

- [x] **Shared E2E Tenant & Auth Helpers** (`frontend/e2e/helpers/tenantUrl.ts`, `frontend/e2e/helpers/auth.ts`):
  - Resolve clinic URLs seamlessly for both **subdomain mode** (`PLAYWRIGHT_ROOT_DOMAIN=ngititap.live` → `https://smilecare.ngititap.live/login`) and **local mode** (`PLAYWRIGHT_BASE_URL=http://localhost:5173` → `http://localhost:5173/login?clinic=smilecare`).
  - Centralize `loginToClinic`, `assertNoHorizontalOverflow`, `assertNoConsoleOrPageErrors`, and `PLAYWRIGHT_READONLY` guards for `@mutating` tests.
- [x] **Playwright Config & NPM Scripts** (`frontend/playwright.config.ts`, `frontend/package.json`):
  - Add Playwright projects/tags for `desktop-chromium` (`1280×1024`), `mobile-chromium` (`390×844`), and `prod-smoke` (`--grep @prod-smoke`).
  - Add scripts: `test:e2e`, `test:e2e:prod` (`PLAYWRIGHT_READONLY=true playwright test --grep @prod-smoke`), and `test:e2e:full`.
  - Capture traces, screenshots, and video on failure; fail on uncaught `pageerror` or unexpected `5xx` API responses.
- [x] **CI & Production Smoke Workflows** (`.github/workflows/ci.yml` + optional `.github/workflows/e2e-prod-smoke.yml`):
  - Add a CI E2E job that boots PostgreSQL 18 (dual roles) + Redis + MinIO + Laravel API + built Vite preview (`npm run build && npm run preview`) and runs the full Playwright suite, uploading `playwright-report/` on failure.
  - Add a manual `workflow_dispatch` (and optional post-deploy) `@prod-smoke` job targeting `https://*.ngititap.live` (or configurable production root domain).

---

## E2E Group 2 — Zone 1: Public Clinic Landings, Logos, Tab Titles/Favicons & Subdomain Routing

- [x] **Real Subdomain & TLS Smoke (`@prod-smoke`)** (`frontend/e2e/zone1-branding.spec.ts`):
  - Verify all 4 seeded clinic subdomains (`smilecare`, `brighttooth`, `lumina`, `littlesmiles`) load with HTTP `200`, clean path links (`/login`, `/patient/signup` without `?clinic=` in subdomain mode), and unknown subdomain (`nonexistent`) renders the clean 404 Clinic Not Found screen with a root-domain link.
- [x] **Generated Logos & Photographic Asset Integrity (`@prod-smoke`)**:
  - Assert header & footer `logo.webp` (`1024×1024`) and all template WebP photos (`img-02..11.webp`) load with `complete === true && naturalWidth > 0` across all 4 Stitch templates (`family_general`, `orthodontics_implants`, `cosmetic_aesthetic`, `pediatric_care`).
- [x] **Dynamic Browser Tab Title & Favicon (`@prod-smoke`)** (`useDocumentTitle`):
  - Assert `document.title` displays the active clinic's name on Zone 1 (`/`), Zone 2 (`/login`, `/patient/signup`), and Zone 3 (`/app/*`), and that `<link rel="icon">` updates to the clinic's `logo.webp` (or fallback `/icon.svg`).

---

## E2E Group 3 — Zone 2: Locked Auth, RA 10173 Gate & Security Controls

- [x] **Prod-Safe Zone 2 Lock Verification (`@prod-smoke`)** (`frontend/e2e/zone2-patient-signup.spec.ts`):
  - Verify `/login` and `/patient/signup` remain visually identical across all 4 clinics in both Light and Dark `localStorage` states, with zero `--clinic-primary` or `.hc-workspace-scope` bleed and clinic name reflected in `document.title` + Trust Header.
- [x] **Auth Error Handling & Login Guardrails (`@prod-smoke`)**:
  - Verify invalid credentials display a clear non-leaking error message and keep the user on `/login`.
  - Verify unauthenticated navigation to `/app/*` redirects cleanly to `/login` preserving clinic context.
- [x] **RA 10173 Patient Registration Gate (`@mutating`)**:
  - Keep unchecked-consent rejection + valid Philippine `+639XXXXXXXXX` signup flow tagged `@mutating` so it runs in local/staging/CI without polluting production databases.

---

## E2E Group 4 — Zone 3: Updated Core Clinical & Front-Desk Modules

- [x] **Patients & Charts — Inline Edit & Media Gallery (`@mutating`)** (`frontend/e2e/zone3-patients-clinical.spec.ts`):
  - Create walk-in patient with life-threatening allergies, verify persistent red `AllergyAlertBanner`, then test the newly added **full inline patient edit flow** (first/last name, `+63` phone, email, birthdate, guardian, allergies, medical history notes) and verify persistence across reload.
  - Upload a private clinical attachment in `PatientMediaGallery`, verify 5-minute signed URL preview/download returns HTTP `200`, and verify cross-tenant isolation.
- [x] **Schedule & Walk-In Queue — Booking, Status Transitions & Reschedule Modal (`@mutating`)** (`frontend/e2e/zone3-schedule-queue.spec.ts`):
  - Create an appointment / walk-in queue entry, open the newly added **Reschedule / Edit modal** (`aria-labelledby="reschedule-appt-title"`), update date/time/dentist/chair/notes, and verify updated slot persists.
  - Transition appointment through queue statuses (`scheduled` → `checked_in` → `in_chair` → `completed` / `cancelled`) and verify conflict error handling.
- [x] **5-Surface FDI Odontogram (`@mutating`)** (`frontend/e2e/zone3-odontogram.spec.ts`):
  - Select FDI teeth in `OdontogramChartView` / `ToothSurfaceDiagram`, mark M/O/D/B/L surfaces with clinical conditions, save, reload, and verify chart state persists in both Light & Dark Mode.
- [x] **Treatment Plans & Private SOAP Notes RBAC (`@mutating`)** (`frontend/e2e/zone3-clinical-rbac.spec.ts`):
  - As Owner/Dentist: create a phased treatment plan item and a private SOAP note (`SoapNotesPanel`), verify persistence.
  - As **Receptionist** and as **Patient**: verify private SOAP notes are strictly hidden in UI and blocked (`403`) at the API layer (zero leakage).
- [x] **Billing Ledger & Philippine BIR / SC-PWD Math (`@mutating`)** (`frontend/e2e/zone3-billing.spec.ts`):
  - Create an invoice with line items, toggle **20% Senior Citizen / PWD discount** (verifying exact integer-centavo VAT-exempt / Non-VAT math), record partial & full payments (Cash / GCash / Card), and confirm balance due reaches `₱0.00`.
- [x] **Reminders Queue (`@mutating`)** (`frontend/e2e/zone3-reminders.spec.ts`):
  - Schedule a patient appointment reminder, verify it appears in `RemindersQueueView`, and test status filtering / cancellation.

---

## E2E Group 5 — Zone 3: New Stitch Admin Modules (Full Interactive Flows)

- [x] **Operations Overview (`@prod-smoke` + `@mutating`)** (`frontend/e2e/zone3-admin-portals.spec.ts`):
  - Verify live KPI cards, walk-in queue preview with newly added **allergy alert badges**, low-stock & overdue lab alerts, plan capacity meter, and recent `audit_logs` timeline in Light & Dark Mode.
- [x] **Inventory & Dental Lab Tracking — Full Modal CRUD (`@mutating`)** (`frontend/e2e/zone3-inventory-lab.spec.ts`):
  - **Inventory**: Create item via `AddInventoryItemModal`, edit via `EditInventoryItemModal`, restock & consume via `AdjustStockModal` (verifying low-stock badge toggles dynamically and negative-stock guard works), and soft-delete item.
  - **Dental Lab Cases**: Create case via `CreateLabCaseModal` (linked to patient & FDI tooth), edit via `EditLabCaseModal`, transition lifecycle (`ordered` → `in_production` → `received` → `delivered`), and soft-delete.
- [x] **Reports & Commissions (`@prod-smoke`)** (`frontend/e2e/zone3-reports-consents.spec.ts`):
  - Filter by date range, verify financial KPIs (Gross Billed, Total Collected, SC/PWD discounts, payment methods), verify owner-only per-practitioner commission table (`Spline Sans Mono` centavo alignment), and verify client-side **CSV export** triggers a valid non-empty `.csv` download.
  - Verify non-owner roles (`associate_dentist`, `receptionist`) receive `403` on `/api/v1/reports/commissions`.
- [x] **Digital Consent & Intake (`@prod-smoke` + `@mutating`)** (`frontend/e2e/zone3-reports-consents.spec.ts`):
  - Verify signed RA 10173 consent registry, search & missing-consent filter, and 5-minute signed sealed PDF link (`@prod-smoke`).
  - Capture a new chairside RA 10173 consent via `ChairsideConsentModal` for a walk-in patient and verify sealed PDF generation + registry entry (`@mutating`).
- [x] **Dentists & Roster + Clinic Settings & Landing Builder (`@mutating`)** (`frontend/e2e/zone3-roster-settings.spec.ts`):
  - Edit dentist PRC license, specialty, commission rate (bps), chair assignment, and weekly availability in `DentistsRosterView` / `RosterModals`.
  - Verify staff invite flow and **last-active-owner `422` protection** in `StaffRosterPanel`.
  - Update clinic landing copy/template/colors in `LandingBuilderPanel`, save, and verify Zone 1 reflects the cache-busted update (restoring original state in `afterEach`).

---

## E2E Group 6 — Role Portals (Dentist Portal & 6-Tab Patient Mobile App)

- [x] **Dentist Portal Interactive Flows (`@prod-smoke` + `@mutating`)** (`frontend/e2e/zone3-dentist-portal.spec.ts`):
  - Verify `dentist@smilecare.com` lands in `My Dashboard` with newly added **allergy alert badges** on today's appointment cards, navigates all 5 tabs at Desktop (`1280×1024`) and Mobile (`390×844`), inspects patient history & chairside odontogram, and views personal commission statement (`My Reports & Commission`) without seeing other dentists' payouts.
- [x] **Patient Self-Service Portal Full Flows (`@prod-smoke` + `@mutating`)** (`frontend/e2e/zone3-patient-portal.spec.ts`):
  - `@prod-smoke`: Verify `patient@smilecare.com` at Mobile (`390×844`) & Desktop sees persistent red `AllergyAlertBanner`, all 6 tabs, X-Ray 5-minute signed links, signed consent history (with `patient_consent.self_listed` audit), and **zero private SOAP notes** in API payloads & DOM.
  - `@mutating`: Book a visit via `BookVisitTab` and cancel it cleanly; update contact/medical info in `EditProfileTab` (`+63` normalization) and verify persistence; submit a consent renewal in `DigitalConsentTab`.

---

## E2E Group 7 — Cross-Tenant Isolation, PWA Installability & Offline Outbox Safety

- [x] **Multi-Module Cross-Tenant Isolation (`@mutating`)** (`frontend/e2e/zone3-workspace-isolation.spec.ts`):
  - Expand isolation assertions beyond walk-in patients to prove Clinic B (`brighttooth`) cannot view or query Clinic A (`smilecare`) inventory items, lab cases, appointments, consents, or reports/commissions.
- [x] **PWA Manifest, Icons & Service Worker Cache Safety (`@prod-smoke`)** (`frontend/e2e/pwa-offline-safety.spec.ts`):
  - Verify `/manifest.webmanifest` is valid JSON with `display: "standalone"` and that all newly added PWA assets (`/pwa-192x192.png`, `/pwa-512x512.png`, `/pwa-maskable-512x512.png`, `/apple-touch-icon.png`) return HTTP `200`.
  - Verify Service Worker registers cleanly and **Cache Storage contains zero `/api/v1/*` responses** after authenticated browsing (strict `NetworkOnly` compliance for PHI).
- [x] **Offline Outbox & Sync Now Resilience (`@mutating`)** (`frontend/e2e/pwa-offline-safety.spec.ts`):
  - Simulate offline mode (`context.setOffline(true)`), queue a supported offline mutation, verify pending outbox badge increments in header, restore connectivity (`setOffline(false)`), click **Sync Now**, and verify idempotent flush (`Idempotency-Key`) + per-tenant Dexie DB isolation (`ngititap_${clinicId}`).

---

# NgitiTap — Stitch Admin UI/UX Parity, Missing Sub-Modules & New Login Screen Backlog

Audit against live Stitch project **`Dental Clinic Admin Dashboard`** (`projects/1512260199622598983`, now **56 screens** including the newly added **Login** Light & Dark screens `node_4630225869475018743` / `node_4630225869475018881`).

> **Mandatory Guardrails**:
> - **Never auto-commit or push** — stage completed changes (`git add`) only.
> - **PostgreSQL RLS**: Every new tenant-scoped table (`sterilization_logs`, `hmo_claims`, `official_receipts`, `procedure_consents`, `odontogram_snapshots`, etc.) MUST have `clinic_id` (UUID, indexed), `ENABLE` + `FORCE ROW LEVEL SECURITY`, `BelongsToClinic`, `SoftDeletes` (for clinical records), `audit_logs`, and PHPUnit RLS tests as `ngititap_app`.
> - **Zone 2 Uniformity**: The new Stitch Login UI MUST remain **uniform across all clinics** (identical Studio Ivory & Cobalt system styling; zero `--clinic-primary` or clinic-custom markup overrides — only the verified clinic name/badge from `ClinicTrustHeader` changes per tenant).

---

## Stitch Parity Group 1 — New Login Screen UI/UX (`node_4630225869475018743` & `node_4630225869475018881`)

- [x] **Split-Screen Stitch Login Layout (Light & Dark Mode)** (`frontend/src/features/system-auth/LoginFlow.tsx`):
  - Implement Stitch's 12-column split layout (`lg:grid-cols-12`):
    - **Left Brand & Compliance Panel (`lg:col-span-5`)**: Deep Cobalt (`#00288E` Light / `#110D0A` Dark) panel with verified clinic trust identity (`ClinicTrustHeader`), Light/Dark theme toggle button, *"Unified Clinic Platform"* badge, Crimson Pro editorial headline (*"Precision dental care, from chairside charting to patient follow-up."*), and 3-column compliance footer (`PRC` Licensed Dentists · `FDI` 5-Surface Charting · `BIR` SC / PWD Ready).
    - **Right Sign-In Card (`lg:col-span-7`)**: *"Welcome back"* card with `border-outline-variant` (`1px`), warm ivory/dark surface tokens, and clean responsive stacking on mobile (`390px`).
- [x] **Role Switcher Tabs, Password Visibility Toggle & Auth UX Controls** (`LoginFlow.tsx`):
  - Add 3-tab Portal Role Switcher (`Admin / Desk`, `Dentist`, `Patient`) that dynamically updates the identifier label (`Clinic Email or Staff ID` / `Dentist Email or PRC No.` / `Patient Email or Mobile`) and submit CTA (`Sign In to Admin Backoffice` / `Sign In to Dentist Portal` / `Sign In to Patient App`).
  - Add **Password Visibility Toggle** (`eye` / `eye-off` accessible button), **"Keep me signed in on this workstation"** checkbox, and **"Forgot password?"** inline reset notice / guidance flow.
  - Keep strict Zone 2 uniformity across all 4 clinics (zero `--clinic-primary` injection) and update Zone 2 unit + Playwright E2E assertions (`zone2-patient-signup.spec.ts`, `zone3-admin-portals.spec.ts`) to match the approved Stitch Login design.

---

## Stitch Parity Group 2 — Admin Shell & Visual Layout Alignment (Why Current UI Doesn't Match Stitch)

- [x] **Replace Horizontal 12-Pill Top Bar with Stitch's Persistent 256px Left Sidebar Shell** (`frontend/src/features/workspace/ClinicWorkspaceShell.tsx`):
  - Refactor desktop Zone 3 layout from wrapping horizontal pills to Stitch's exact **`w-64` (`256px`) persistent left navigation sidebar** (`bg-light-surface-container-lowest` / `#110D0A` dark, `border-r border-outline-variant`):
    - Top clinic brand header (dentistry icon badge + active clinic name + chair count subtitle).
    - 12 vertical nav rows with cobalt icons + **live numeric count badges** (`Patients & Charts` total, `Schedule & Queue` active pill, `Reminders` pending, `Inventory & Lab` low-stock, `Consent & Intake` pending); active item highlighted in solid cobalt (`#00288E` light / `#B8C4FF` dark) with `10px` rounded corners.
    - Sidebar bottom footer with full-width **Switch to Dark/Light Mode** button, Dentist Portal switcher (for owners), online/Dexie outbox Sync Now status, and **User Avatar Initials + Name + Role + Sign Out**.
    - Responsive collapsible mobile drawer on `< 1024px` (while keeping Dentist & Patient Mobile bottom tab bars intact).
- [x] **Top Page Header Bar & Global Quick Actions** (`ClinicWorkspaceShell.tsx` + `OperationsOverviewView.tsx`):
  - Match Stitch's `<main>` header: Crimson Pro `headline-lg` (`26px`) page title + date & on-duty dentists subtitle, inline **Global Patient/Chart Search** (`Search patient or chart #`), `Open Landing Builder` secondary link, and solid cobalt **`+ New Appointment`** quick-booking modal button.
- [x] **Operations Overview Bento Layout Parity** (`frontend/src/features/overview/OperationsOverviewView.tsx`):
  - Align Overview to Stitch's exact bento composition: 4-column KPI strip + **Interactive Patient Flow Board** (Waiting / In Chair / Ready for Billing) + 4 compact cross-module summary cards below (Billing Ledger & SC/PWD Math, 5-Surface FDI Odontogram preview, Treatment Plans preview, Reminders & Recall preview).
- [x] **Visual Token & Typography Polish Across All 12 Admin Views (Light + Dark Mode)**:
  - Audit and tighten spacing, `1px #C4C5D5` / `#444653` borders, flat warm tonal surfaces (`#FFF8F5` / `#FFFFFF` / `#FCF2EB` light; `#17130F` / `#110D0A` / `#1F1B17` dark), **Crimson Pro** serif display metrics, **Lato** dense tables, and **Spline Sans Mono** `tabular-nums` alignment across all 12 views, then run a live Playwright screenshot comparison against the Stitch screens.

---

## Stitch Parity Group 3 — Major Missing Sub-Modules (Backend RLS + Frontend UI + Tests)

- [x] **Autoclave Sterilization Log** *(inside `Inventory, Sterilization & Lab Tracking`)*:
  - Backend: `sterilization_logs` table (UUID PK, `clinic_id` indexed FK + `ENABLE`/`FORCE ROW LEVEL SECURITY`, `cycle_number`, `autoclave_unit`, `temperature_c`, `pressure_psi`, `duration_minutes`, `spore_test_result` [`pass`, `fail`, `pending`], `operator_user_id`, `completed_at`, `notes`, `softDeletesTz`) + `SterilizationLogController` (`/api/v1/sterilization-logs`) + `audit_logs` + PHPUnit RLS tests.
  - Frontend: Add **Autoclave Sterilization Log** tab/section + **`Log Autoclave Cycle`** modal inside `InventoryLabView.tsx`.
- [x] **HMO & Insurance Claims Tracker** *(inside `Reports, HMO Claims & Dentist Commissions`)*:
  - Backend: `hmo_claims` table (UUID PK, `clinic_id` indexed FK + `ENABLE`/`FORCE ROW LEVEL SECURITY`, `patient_id`, `invoice_id` nullable, `hmo_provider`, `loa_number`, `claim_amount_centavos`, `approved_amount_centavos`, `status` [`draft`, `submitted`, `approved`, `paid`, `denied`], `submitted_at`, `settled_at`, `notes`, `softDeletesTz`) + `HmoClaimController` (`/api/v1/hmo-claims`) + `audit_logs` + PHPUnit RLS tests.
  - Frontend: Add **HMO & Insurance Claims** table, create/update status modal, and summary KPIs inside `ReportsCommissionsView.tsx`.
- [x] **BIR Official Receipt (OR) Issuance & Printable BIR OR Summary** *(inside `Billing Ledger` & `Reports & Commissions`)*:
  - Backend: Sequential tenant-scoped `official_receipt_number` issuance (`POST /api/v1/invoices/{id}/official-receipt`) + `GET /api/v1/reports/bir-or-summary` (VATable sales, VAT-exempt SC/PWD sales, 12% VAT, Non-VAT receipts, date-range filtered) + `audit_logs` + PHPUnit RLS tests.
  - Frontend: Add **`Issue Official Receipt`** button + printable OR preview modal in `BillingLedgerView.tsx` and **`View BIR OR Summary`** drawer/modal + CSV export in `ReportsCommissionsView.tsx`.
- [x] **Incoming Online Booking Requests Approval Queue** *(inside `Schedule & Queue`)*:
  - Backend: Support `pending_approval` status for patient self-booked appointments + `POST /api/v1/appointments/{id}/approve` and `POST /api/v1/appointments/{id}/decline` (with decline reason + `audit_logs`) + PHPUnit RLS/RBAC tests.
  - Frontend: Add **Incoming Online Booking Requests** banner/queue with one-click **`Approve`** / **`Decline`** actions in `ScheduleQueueView.tsx`.
- [x] **Procedure-Specific Informed Consents, Tablet Kiosk Mode & Touch E-Signature Pad** *(inside `Digital Consent & Intake`)*:
  - Backend: Extend `patient_consents` (or add `consent_type` [`ra10173_privacy`, `oral_prophylaxis`, `composite_restoration`, `crown_prep`, `surgical_extraction`, `orthodontics`, `custom`], `procedure_title`, `signature_data_url` / private PNG signature embedded into sealed PDF via `SealedConsentPdfService`, `kiosk_token` short-lived chairside handoff) + PHPUnit RLS tests.
  - Frontend: Add procedure-specific consent selector, **`Send Form to Tablet Kiosk`** fullscreen chairside mode, and interactive HTML5 `<canvas>` **`Record E-Signature`** pad in `DigitalConsentIntakeView.tsx` / `ChairsideConsentModal.tsx`.

---

## Stitch Parity Group 4 — Missing Interactive Features & UX Upgrades Across Existing Modules

- [x] **Schedule & Queue — Weekly/Monthly Calendar Views & Draggable Queue Board** (`ScheduleQueueView.tsx`):
  - Add **`Weekly` / `Monthly`** calendar view switcher with `<` / `>` navigation, dentist filter pills (`All Dentists` + per-dentist chips), and HTML5 **Draggable Patient Queue Board** (drag-and-drop across `Waiting` → `In Chair` → `Completed / Ready for Billing` syncing with backend status transitions).
- [x] **5-Surface FDI Odontogram — Direct `Add to Treatment Plan` Modal & `Save Chart Snapshot`** (`OdontogramChartView.tsx` + backend):
  - Add **`Add to Treatment Plan`** button/modal directly inside the Tooth Inspector (pre-filled with selected FDI tooth `#` & charted condition) and **`Save Chart Snapshot`** historical point-in-time chart snapshots (`odontogram_snapshots` with RLS).
- [x] **Treatment Plans — One-Click `Send Consent` Action** (`TreatmentPlansPanel.tsx`):
  - Add **`Send Consent`** button on each patient's treatment plan to launch/queue the matching procedure-specific informed consent form directly.
- [x] **Reminders — Bulk `Send N Pending SMS` Dispatch** (`RemindersQueueView.tsx` + `ReminderController.php`):
  - Add `POST /api/v1/reminders/dispatch-pending` endpoint (tenant-scoped, queues all due pending reminders with `audit_logs`) and **`Send N Pending SMS`** one-click button in `RemindersQueueView.tsx`.
- [x] **Settings / Landing Builder — Custom Dynamic Sections & Live Preview** (`LandingBuilderPanel.tsx` + `ClinicSettingsController.php`):
  - Support adding/reordering/removing **Custom Sections** (e.g., *Holiday Promo*, *Safety Protocol*) stored in `clinic_landing_configs` (sanitized text-only JSON, zero raw HTML/script) + an inline **Live Public Booking Landing Preview** pane inside Settings.
- [x] **Dentists & Roster — Specialty Filter Pills & Practitioner Photo Upload** (`DentistsRosterView.tsx` + `ClinicStaffController.php`):
  - Add specialty filter pills (`All`, `General`, `Oral Surgery`, `Orthodontics`, etc.) and practitioner avatar upload (stored in private/public tenant-scoped storage with MIME/size validation).
- [x] **Verification & E2E Update**:
  - Update PHPUnit RLS/RBAC tests, Vitest unit tests, and Playwright E2E specs for all new sub-modules, the new Login UI, and the persistent sidebar shell; run full verification gauntlet (`pint`, `php artisan test`, `oxlint`, `tsc --noEmit`, `vitest --maxWorkers=4`, `vite build`, `test:e2e:full`, `test:e2e:prod`) and stage all changes (never auto-commit).

---

# NgitiTap — New Stitch Screens Implementation Plan (8 Screens = 4 New Flows × Light/Dark)

Plan based on the 8 newly added screens in Stitch project **`Dental Clinic Admin Dashboard`** (`projects/1512260199622598983`, now **64 screens**):
- **Patient Sign-Up & OTP** (`node_12074248334244161843` Light / `node_1381851625774299124` Dark — Desktop `1280×1024`)
- **Reset Password** (`node_811032158723623870` Light / `node_3429809131868721422` Dark — Desktop `1280×1024`)
- **Post-Procedure Care & Rx** (`node_2703679039269888090` Light / `node_13709985341208525661` Dark — Mobile `390×884`)
- **Mobile Chairside Odontogram** (`node_4980141074475603097` Light / `node_9959867018845345253` Dark — Mobile `390×884`)

> **Mandatory Guardrails**:
> - **Never auto-commit or push** — stage completed changes (`git add`) only.
> - **PostgreSQL RLS**: Every new tenant-scoped table (`patient_care_packets`, `in_app_notifications`, `auth_verification_codes`) MUST have `clinic_id` (UUID, indexed), `ENABLE` + `FORCE ROW LEVEL SECURITY`, `BelongsToClinic`, `SoftDeletes` (clinical records per RA 9484), `audit_logs`, and PHPUnit RLS tests as `ngititap_app`.
> - **Zone 2 Uniformity**: Both **Patient Sign-Up & OTP** (`/patient/signup`) and **Reset Password** (`/reset-password`) MUST stay strictly uniform across all clinics (matching the Stitch split-screen Cobalt/Dark system design with zero `--clinic-primary` or clinic-custom markup overrides).

---

## New Screens Group 1 — Backend: OTP Auth, Password Reset, Post-Procedure Care & Rx, and In-App Notifications (RLS + Audit Logs)

- [x] **Migrations & Models (PostgreSQL 18 RLS)**:
  - `auth_verification_codes` (`id` UUID PK, `clinic_id` UUID indexed FK + RLS, `purpose` [`patient_signup_otp`, `password_reset`], `identifier` string, `code_hash` string, `expires_at` timestamptz, `consumed_at` nullable timestamptz, `attempts` int default 0, timestamps).
  - `patient_care_packets` (`id` UUID PK, `clinic_id` UUID indexed FK + RLS, `patient_id` UUID FK, `dentist_user_id` nullable UUID FK, `procedure_title` string, `tooth_fdi` nullable smallint, `medications_json` jsonb `[{name, dosage, frequency, duration, notes}]`, `care_instructions_json` jsonb `[{title, detail, is_warning}]`, `acknowledged_at` nullable timestamptz, `notes` nullable text, timestamps, `softDeletesTz`).
  - `in_app_notifications` (`id` UUID PK, `clinic_id` UUID indexed FK + RLS, `user_id` UUID FK, `title` string, `body` text, `category` [`appointment`, `care_rx`, `consent`, `queue`, `system`], `read_at` nullable timestamptz, timestamps).
- [x] **Auth OTP & Password Reset APIs** (`AuthVerificationController` — strict rate limiting + `audit_logs`):
  - `POST /api/v1/auth/patient/otp/send` (validates `+63`/PH mobile, generates 6-digit hashed OTP with 5-min TTL + 45s resend cooldown, dispatches SMS/log driver, returns masked phone & dev-only hint when `APP_ENV !== 'production'`).
  - `POST /api/v1/auth/patient/register` (supports optional `otp_code` verification alongside existing RA 10173 consent gate so both OTP-verified signup and existing registration flows remain clean and auditable).
  - `POST /api/v1/auth/password/send-code` (rate-limited, non-enumerating 200 response for email / patient ID / mobile, 10-min TTL hashed 6-digit code).
  - `POST /api/v1/auth/password/reset` (verifies 6-digit code + new password confirmation, updates hashed password, revokes prior Sanctum tokens, issues fresh token, writes `audit_logs`).
- [x] **Post-Procedure Care & Rx + In-App Notifications APIs**:
  - Clinician endpoints: `GET/POST/DELETE /api/v1/patients/{patientId}/care-packets` (Owner/Dentist/Hygienist; RBAC-protected, RA 9484 soft-delete, auto-creates an in-app notification for the linked patient).
  - Patient self-service endpoints: `GET /api/v1/patient/me/care-packets` & `POST /api/v1/patient/me/care-packets/{packetId}/acknowledge` (strictly scoped to `auth()->id()`, zero private SOAP leak, records `acknowledged_at` + `audit_logs`).
  - In-App Notifications endpoints: `GET /api/v1/notifications`, `POST /api/v1/notifications/{id}/read`, `POST /api/v1/notifications/read-all` (scoped to `auth()->id()` in active clinic).
- [x] **Seeder & PHPUnit RLS/RBAC Tests**:
  - Seed 1 sample `Crown Prep & Temp Crown (#16)` post-procedure care & Rx packet for Clarissa Mendoza (`patient@smilecare.com`) + sample in-app notifications for `patient@smilecare.com` and `dentist@smilecare.com`.
  - Add `backend/tests/Feature/NewStitchScreensTest.php` covering RLS as `ngititap_app`, OTP send/verify/expiry/rate-limit, password reset + token revocation, care packet RBAC & acknowledgement, and notifications `read-all`.

---

## New Screens Group 2 — Zone 2: Patient Sign-Up & OTP + Reset Password (Light & Dark Mode)

- [x] **Upgrade `PatientSignupFlow.tsx` to Stitch's Split-Screen `Patient Sign-Up & OTP` Design** (`frontend/src/features/system-auth/PatientSignupFlow.tsx`):
  - Implement Stitch's 12-column split layout matching `LoginFlow.tsx` (Left Cobalt/Dark brand panel with centered `128×128` clinic `logo.webp`, `Unified Clinic Platform` pill, Light/Dark toggle, headline *"Your dental records, appointments, and post-care in one place."*, `PRC`/`FDI`/`BIR` strip; Right *"Create Patient Account"* card — strictly uniform across all 4 clinics with zero `--clinic-primary` overrides).
  - Implement **2-Step OTP Flow**:
    - Step 1: Full Name (or First/Last Name), Mobile Number (`+63` / `0917...`), Date of Birth, Email Address (Optional), Password (min 8 chars), mandatory RA 10173 Data Privacy Notice checkbox, and **`Send 6-Digit SMS OTP`** CTA.
    - Step 2: Masked phone + **`Change`** link, **6-digit segmented OTP inputs** (`otp-1..6` with auto-advance & paste support), **`Resend OTP`** countdown timer (`0:45`), and **`Verify & Open Patient App`** CTA.
- [x] **New `ResetPasswordFlow.tsx` & `/reset-password` Route** (`frontend/src/features/system-auth/ResetPasswordFlow.tsx`, `frontend/src/App.tsx`, `frontend/src/features/system-auth/LoginFlow.tsx`):
  - Implement Stitch's split-screen **Reset Password** UI (Light & Dark Mode, uniform Zone 2) with *"Reset your password or complete first-time account setup."* left panel and 2-step right card:
    - Step 1: `Email, Patient ID, or Mobile Number` + **`Send Verification Code`**.
    - Step 2: `6-Digit Verification Code` + `New Password` + `Confirm New Password` + **`Update Password & Sign In`**.
  - Wire **`Forgot password?`** on `LoginFlow.tsx` directly to `/reset-password` (preserving tenant context via `withTenantPath`).

---

## New Screens Group 3 — Patient Mobile App: Post-Procedure Care & Rx + Notifications Bell

- [x] **Patient `PostProcedureCareTab.tsx` (`Post-Procedure Care & Rx`)** (`frontend/src/features/patients/portal/PostProcedureCareTab.tsx`, `PatientPortalView.tsx`):
  - Build Stitch's Mobile `390px` + Desktop responsive **Post-Procedure Care & Rx** screen in Light & Dark Mode:
    - Procedure header card (e.g., *Crown Prep & Temp Crown (#16)*, prescribing dentist & date).
    - **Prescribed Medications (Rx)** cards with drug name, dosage, frequency, and duration in `Spline Sans Mono`.
    - **Post-Procedure Care Checklist** (*Temporary Crown Care* do's, don'ts, and red-flag warning cues).
    - **`I Understand`** acknowledgement CTA (calls `POST /api/v1/patient/me/care-packets/{id}/acknowledge`, displays timestamped confirmed badge).
  - Add accessible navigation entry from Patient Portal (`Care & Rx` sub-view inside `Treatment History & Care` or dedicated pill/card) + persistent `AllergyAlertBanner`.
- [x] **Clinician Care & Rx Authoring Modal** (`frontend/src/features/clinical/ClinicalWorkspaceView.tsx` or `TreatmentPlansPanel.tsx`):
  - Allow Owner/Dentist to issue a new Post-Procedure Care & Rx packet to the active patient (procedure title, FDI tooth, medications list, care instructions).
- [x] **Shared In-App Notifications Bell Drawer** (`frontend/src/features/workspace/NotificationsBell.tsx`):
  - Reusable bell button with unread count badge (`notifications 2` / `3`) + popover/drawer with **`Mark all read`** (`POST /api/v1/notifications/read-all`), integrated into Patient Mobile App header, Dentist Portal header, and Admin top bar.

---

## New Screens Group 4 — Dentist Mobile App: Mobile Chairside Odontogram (`390×884`) + Verification

- [x] **Dedicated Mobile Chairside Odontogram (`390px`)** (`frontend/src/features/dentist/MobileChairsideOdontogram.tsx`, `DentistPortalView.tsx`):
  - Implement Stitch's thumb-friendly mobile chairside charting view for `< 768px` viewports inside Dentist Portal (`Chairside Odontogram` tab) in Light & Dark Mode:
    - **Quadrant Selector Pills**: `Q1 (18–11)` · `Q2 (21–28)` · `Q3 (31–38)` · `Q4 (48–41)` showing 8 large tap-friendly tooth cards (`#18 Missing`, `#17 Healthy`, `#16 Crown`, `#15 Restored`, `#11 Caries`, etc.) with zero horizontal overflow.
    - **Focused Tooth Inspector Card**: Selected tooth title (e.g., *Tooth #16 (Upper Right 1st Molar)*), compact 5-surface tap diagram, `Update Condition` dropdown, `Chairside Clinical Note` textarea, and **`Save Chairside Entry`** cobalt CTA persisted via `/api/v1/patients/{id}/odontogram`.
    - Integrate the **Notifications Bell** (`Mark all read`) into the Dentist Mobile header.
- [x] **Full Verification & E2E Coverage**:
  - Update/add PHPUnit (`NewStitchScreensTest.php`), Vitest unit tests, and Playwright E2E specs covering Patient Sign-Up & OTP, Reset Password, Post-Procedure Care & Rx (`I Understand` + Notifications Bell), and Mobile Chairside Odontogram (`390×844` Light & Dark).
  - Run full verification gauntlet (`pint`, `php artisan test`, `oxlint`, `tsc --noEmit`, `vitest --maxWorkers=4`, `vite build`, `test:e2e:full`, `test:e2e:prod`), capture Light/Dark screenshots of all 4 new screens, check off `pending-tasks.md`, and stage all changes (`git add`, never commit/push).
