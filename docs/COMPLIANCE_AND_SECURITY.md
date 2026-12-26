# Compliance & Security Guidelines

## 1. Philippine Data Privacy Act of 2012 (RA 10173)
- **Explicit Consent Gate**: `POST /api/v1/clinics/{slug}/patients/register` MUST require `ra_10173_privacy_consent === true`. Requests where it is missing or `false` must fail validation with HTTP `422`.
- **Consent Evidence**: Every accepted registration inserts an immutable record into `patient_consents` containing `consent_version`, `consented_at` (UTC timestamp), `ip_address`, and `user_agent`.
- **Sensitive Clinical Media**: Intraoral photos, scanned paper charts, and sealed PDF consents are stored in private MinIO/S3 buckets and served exclusively via short-lived signed URLs (never public buckets).

## 2. Philippine Dental Act of 2007 (RA 9484) — 10-Year Retention
- Clinical and patient records (`patients`, and future odontograms, SOAP notes, treatment plans, consent PDFs) MUST NEVER be hard-deleted.
- Use Laravel `SoftDeletes` (`deleted_at`) so records remain recoverable for the statutory 10-year retention period.

## 3. Append-Only Audit Trail
- `audit_logs` records all security-relevant and clinical/onboarding mutations (`patient.registered`, `landing_config.updated`, etc.).
- A PostgreSQL `BEFORE UPDATE OR DELETE` trigger (`prevent_audit_logs_mutation`) raises an exception (`P0001`) if any role attempts to modify or delete a row in `audit_logs`.

## 4. Multi-Tenant Isolation Defense-in-Depth
1. **Database Layer**: PostgreSQL `FORCE ROW LEVEL SECURITY` enforced on `ngititap_app` (`NOBYPASSRLS`).
2. **Application Layer**: `BelongsToClinic` Eloquent global scope.
3. **Cache Layer**: Redis keys are namespaced by `clinic:{clinic_id}:...`.
4. **Browser/PWA Layer**:
   - TanStack Query keys include `clinicSlug` / `clinicId`.
   - Dexie IndexedDB databases are isolated per tenant (`ngititap_${clinicId}`).
   - Service Worker strictly bypasses caching for authenticated `/api/v1/*` clinical requests.

## 5. Theme Token & XSS Prevention (Zone 1 vs Zone 2)
- `clinic_landing_configs.theme_tokens` only accepts validated hex color strings (`/^#[0-9A-Fa-f]{6}$/`) and an allowlist of safe font family keys (`inter`, `plus-jakarta`, `dm-sans`, `lora`).
- No arbitrary CSS, `<style>` injection, `<script>`, or `dangerouslySetInnerHTML` is permitted anywhere in the frontend.
- Zone 2 (`src/features/system-auth/`) deliberately ignores clinic theme tokens to prevent phishing/spoofing and keep consent notices legible and standardized.

## 6. Role-Based Access Control (RBAC)
- Supported membership roles: `owner`, `associate_dentist`, `hygienist`, `receptionist`, `patient`.
- `PATCH /api/v1/clinic/landing-config` is restricted to `owner` role only.
- Future clinical SOAP notes will use Laravel Policies to prevent `receptionist` accounts from reading private clinical notes while allowing access to schedules and billing ledgers.
