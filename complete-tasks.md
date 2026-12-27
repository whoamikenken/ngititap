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
