# GEMINI.md — Project Context for Gemini Agents

Welcome to **NgitiTap** (Multi-Tenant Dental Clinic Management System — Philippine market, cloud-first offline-resilient Web PWA).

## Start Here
1. Read [AGENT.md](AGENT.md) for the complete architectural invariants, repo structure, and standard commands.
2. Consult the focused docs in `docs/` before modifying a subsystem:
   - [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
   - [docs/COMPLIANCE_AND_SECURITY.md](docs/COMPLIANCE_AND_SECURITY.md)
   - [docs/API_CONTRACTS.md](docs/API_CONTRACTS.md)
   - [docs/FRONTEND_PWA_GUIDE.md](docs/FRONTEND_PWA_GUIDE.md)

## Guardrails for Every Change
- **Never auto-commit or push**: Do not run `git commit` or `git push` unless explicitly instructed. Stage completed changes (`git add`) and leave them staged for the user to review and commit.
- **Never weaken tenant isolation**: Any new tenant-scoped table MUST have `clinic_id` (UUID, indexed), `ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `BelongsToClinic` Eloquent scope, and a Pest/PHPUnit RLS test executed as `ngititap_app`.
- **Never leak clinic state across tenants**:
  - Backend: Wrap tenant-scoped queries in `TenantContext::runInTransaction($clinic, fn () => ...)` or route through `SetTenantContext` middleware using `set_config('app.current_clinic_id', ?, true)`.
  - Backend cache: Always prefix keys with `clinic:{clinic_id}:...`.
  - Frontend: Always include `clinicSlug`/`clinicId` in TanStack Query keys and use `ngititap_${clinicId}` for Dexie databases. Never cache authenticated `/api/v1/*` API responses in the Service Worker.
- **Never hard-delete clinical records**: Use `SoftDeletes` (`deleted_at`) on `patients` and clinical tables (RA 9484 10-year retention).
- **Never allow `UPDATE` or `DELETE` on `audit_logs`**: It is enforced by a PostgreSQL trigger.
- **Never theme or inject custom markup into Zone 2 (`frontend/src/features/system-auth/`)**: Keep `/login`, `/patient/signup`, and `/reset-password` locked and uniform across all clinics (verified clinic name & logo only; zero `--clinic-primary` overrides).
- **Strict role-portal separation**: Keep `DentistPortalView` strictly on dentist accounts (`associate_dentist`/`hygienist`); never show a Dentist Portal switcher to `owner` (Admin) accounts.
- **Keep user-facing UI free of internal jargon & hardcoded domains**: Do not surface implementation details (e.g., `Tenant IndexedDB Isolation`, `Service Worker Cache Storage (NetworkOnly)`, `BIR Centavo Ledger`, `FDI ISO 3950`) in user chrome, and derive clinic preview domains dynamically from `window.location.host` (never hardcode `.ngititap.ph`).
- **Propagate custom clinic logo everywhere**: Always resolve logos via `resolveClinicLogoSrc(template, clinic.logo_url)` so uploaded logos (`POST /api/v1/clinic/logo`) automatically update Zone 1 headers/footers, Zone 2 auth panels, the Zone 3 sidebar brand mark, and the browser tab favicon (`useDocumentTitle`).
- **Walk-in patients without phone/internet**: Keep `patients.phone` optional (`nullable`) for staff walk-in registration and preserve Dexie offline outbox queuing.
- **Use `Stitch_stitch` (HTTP) & inspect actual HTML**: Always download and inspect actual Stitch screen HTML via `Stitch_stitch:download_file` (not just `design-system.json` summaries, and not `StitchMCP` stdio which hits JSON-RPC line-length limits) before implementing layouts.
- **Always validate after edits**:
  - Backend: `cd backend && php artisan test`
  - Frontend: `cd frontend && npx tsc --noEmit && npx vitest run --maxWorkers=4 && npm run build`
  - E2E: Tag read-only Playwright specs `@prod-smoke` and mutating specs `@mutating` (`skipIfReadonly()`), using `clinicUrl(slug, path)` for localhost + `*.ngititap.live` parity.
