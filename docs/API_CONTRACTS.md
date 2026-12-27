# API v1 Contracts

Base URL (local): `http://localhost:8000/api/v1`

## Tenant Resolution
Endpoints resolve the active clinic via:
1. Route parameter `{slug}` (for public clinic-scoped endpoints)
2. `X-Clinic-Slug` header (recommended for local dev on `localhost`)
3. Subdomain in `Host` header (e.g., `smilecare.lvh.me`, `smilecare.ngititap.localhost`)

## Idempotency & Offline Sync Headers
Offline-capable clinical mutation endpoints support safe retry semantics via `App\Http\Middleware\EnsureIdempotency` (`idempotent` middleware alias):

- **Supported Endpoints**:
  - `POST /api/v1/patients`
  - `POST /api/v1/patients/{patientId}/odontogram`
  - `POST /api/v1/appointments`
  - `PATCH /api/v1/appointments/{appointmentId}/status`
- **Request Header — `X-Idempotency-Key`** (optional, backwards-compatible when omitted):
  - Must be 1–128 printable ASCII characters with no whitespace (client-generated UUID v4 recommended).
  - Strictly scoped per **clinic + authenticated user + HTTP method + path** under tenant-prefixed cache keys (`clinic:{clinic_id}:idempotency:{sha256}`), guaranteeing zero cross-tenant collision or leakage.
  - Successful (`2xx`) responses are cached for **24 hours** along with a canonicalized SHA-256 hash of the request payload.
- **Response Header — `X-Idempotency-Replayed`** (exposed via CORS `exposed_headers`):
  - Omitted on first execution.
  - Set to `true` when an identical retry replays the cached status code and JSON body without re-executing the database mutation or duplicating `audit_logs`.
- **Error Responses**:
  - `400 Bad Request`: `X-Idempotency-Key` is empty, exceeds 128 characters, or contains whitespace / non-ASCII characters.
  - `409 Conflict`: The same `X-Idempotency-Key` was previously used with a different request payload, or an identical in-flight request is still executing.

---

## Endpoints

### 1. `GET /api/v1/clinics/{slug}/landing`
- **Auth**: Public
- **Caching**: Cached in Redis under key `clinic:{clinic_id}:landing`
- **Response (`200 OK`)**:
```json
{
  "clinic": {
    "id": "uuid",
    "slug": "smilecare",
    "name": "SmileCare Dental Studio",
    "default_tooth_notation": "fdi",
    "plan_tier": "reverse_trial"
  },
  "landing": {
    "theme_tokens": {
      "primary": "#005454",
      "accent": "#14B8A6",
      "font": "alata-instrument",
      "template": "family_general"
    },
    "hero_title": "...",
    "hero_subtitle": "...",
    "about_text": "...",
    "services": [{ "name": "...", "description": "...", "duration_minutes": 45 }],
    "clinic_hours": [{ "day": "Monday - Friday", "hours": "09:00 AM - 06:00 PM" }],
    "contact_info": {
      "phone": "+639171234567",
      "email": "hello@smilecare.test",
      "address": "Makati City, Metro Manila"
    },
    "show_doctors_section": true,
    "updated_at": "2026-12-26T00:00:00Z"
  }
}
```
- **Sanitized Theme Tokens**:
  - `primary` & `accent`: Strictly `#RRGGBB` hex colors.
  - `font`: Allowlisted tokens (`inter`, `plus-jakarta`, `dm-sans`, `lora`, `alata-instrument`; falls back to `inter`).
  - `template`: Allowlisted Zone 1 landing page templates (`classic`, `family_general`, `cosmetic_aesthetic`, `orthodontics_implants`, `pediatric_care`; falls back to `classic`).

### 2. `POST /api/v1/clinics/{slug}/patients/register`
- **Auth**: Public, rate-limited (`throttle:patient-register`)
- **Request Body**:
  - `first_name` (string, required)
  - `last_name` (string, required)
  - `phone` (string, required, normalized to `+639XXXXXXXXX`)
  - `email` (email, required)
  - `password` (string, required, min 8, confirmed or direct per form)
  - `birthdate` (date, required, before today)
  - `sex` (`male` | `female` | `other` | `prefer_not_to_say`, required)
  - `guardian_name` (string, nullable — for pediatric patients)
  - `life_threatening_allergies` (array of strings, nullable)
  - `ra_10173_privacy_consent` (boolean, **must be `true`**)
  - `consent_version` (string, optional, defaults to `ra10173-v1.0`)
- **Transactional Effects**:
  1. Sets PostgreSQL transaction tenant context (`app.current_clinic_id`).
  2. Creates or links global `users` record.
  3. Creates `clinic_memberships` record with role `patient`.
  4. Creates `patients` record.
  5. Creates `patient_consents` record with IP & User-Agent.
  6. Generates a deterministic sealed RA 10173 consent PDF (`SealedConsentPdfService`), stores it privately in S3/MinIO at `clinics/{clinic_id}/patients/{patient_id}/consents/{consent_id}.pdf`, creates a `patient_files` row (`category = 'sealed_consent_pdf'`), and links `patient_consents.sealed_pdf_file_id`.
  7. Appends `audit_logs` record (`patient.registered`) including `sealed_pdf_file_id` and `sealed_pdf_sha256`.
- **Response (`201 Created`)**: Returns Sanctum access token, `user`, `patient`, `membership`, and `consent` (including `sealed_pdf_file_id`).

### 3. `POST /api/v1/auth/login`
- **Auth**: Public (rate-limited)
- **Request Body**: `{ "email": "...", "password": "...", "device_name": "web" }`
- **Response (`200 OK`)**: Returns Sanctum bearer `token`, `user`, and list of active `memberships` (with clinic `id`, `slug`, `name`, `role`).

### 4. `POST /api/v1/auth/logout`
- **Auth**: Bearer token (`auth:sanctum`)
- **Response (`200 OK`)**: Revokes the current Sanctum token.

### 5. `PATCH /api/v1/clinic/landing-config`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context (`X-Clinic-Slug` or subdomain) + **`owner` role only**
- **Request Body**: Validated `theme_tokens` (`primary` & `accent` strict `#RRGGBB` hex colors, `font` in `['inter', 'plus-jakarta', 'dm-sans', 'lora', 'alata-instrument']`, `template` in `['classic', 'family_general', 'cosmetic_aesthetic', 'orthodontics_implants', 'pediatric_care']` — invalid values return `422 Unprocessable Entity`; partial `theme_tokens` patches preserve omitted keys), `hero_title`, `hero_subtitle`, `about_text`, `services_json`, `clinic_hours_json`, `contact_info_json`, `show_doctors_section`.
- **Effects**: Updates `clinic_landing_configs`, writes `audit_logs` (`landing_config.updated`), and invalidates `clinic:{clinic_id}:landing` cache key.
- **Response (`200 OK`)**: Returns updated landing configuration (including sanitized `theme_tokens.template`).

### 6. `GET /api/v1/patients`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**: `q` (search first name, last name, phone, email), `archived` (`exclude` | `only` | `with`)
- **Response (`200 OK`)**: `{ "data": [PatientRecord], "meta": { "active_count", "patient_cap", "plan_tier", "cap_enforced" } }`

### 7. `POST /api/v1/patients`
- **Auth**: Staff roles only + Tenant Context
- **Behavior**: Creates a walk-in patient (`user_id = null`), normalizes `+63` mobile, enforces `patient_cap` on `free_capped` / expired `reverse_trial`, writes `audit_logs` (`patient.created_walkin`).

### 8. `GET /api/v1/patients/{patientId}` & `PATCH /api/v1/patients/{patientId}`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Behavior**: Reads or updates patient demographics, `life_threatening_allergies`, `guardian_name`, and `medical_history_json`; updates append `audit_logs` (`patient.updated`).

### 9. `DELETE /api/v1/patients/{patientId}` & `POST /api/v1/patients/{patientId}/restore`
- **Auth**: `owner` and `associate_dentist` only (`receptionist` / `hygienist` / `patient` get `403`)
- **Behavior**: Soft-deletes (`deleted_at` tombstone — NEVER hard-deletes, RA 9484) or restores an archived patient chart; writes `audit_logs` (`patient.archived` / `patient.restored`).

### 10. `GET /api/v1/patient/me`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Behavior**: Returns only the authenticated user's own patient chart and RA 10173 consent record in the active clinic.

---

### 11. `GET /api/v1/appointments`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**:
  - `date` (`YYYY-MM-DD`, optional — filters visits overlapping that calendar day)
  - `dentist_user_id` (UUID, optional)
  - `patient_id` (UUID, optional)
  - `status` (`scheduled` | `checked_in` | `in_chair` | `completed` | `cancelled` | `no_show`, or comma-separated list)
  - `visit_type` (`appointment` | `walk_in`)
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "dentist_user_id": "uuid",
      "chair_label": "Chair 1",
      "scheduled_start": "2026-12-28T09:00:00+00:00",
      "scheduled_end": "2026-12-28T09:45:00+00:00",
      "status": "scheduled",
      "visit_type": "appointment",
      "notes": "Routine scaling & polishing",
      "patient": {
        "id": "uuid",
        "first_name": "Clarissa",
        "last_name": "Mendoza",
        "phone": "+639175001122",
        "life_threatening_allergies": ["Penicillin", "Latex"]
      },
      "dentist": {
        "id": "uuid",
        "name": "Dr. Maria Santos, DMD"
      }
    }
  ],
  "meta": {
    "total": 1,
    "walk_in_waiting_count": 0,
    "in_chair_count": 0,
    "completed_count": 0,
    "providers": [{ "id": "uuid", "name": "Dr. Maria Santos, DMD", "role": "owner" }]
  }
}
```

### 12. `POST /api/v1/appointments`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**:
  - `patient_id` (UUID, required — must exist in the active clinic under PostgreSQL RLS)
  - `dentist_user_id` (UUID, nullable — if supplied, must be an active `owner`, `associate_dentist`, or `hygienist` in the clinic)
  - `chair_label` (string, nullable, max 64)
  - `scheduled_start` (ISO-8601 timestamptz — required for `appointment`; defaults to `now()` when omitted for `walk_in`)
  - `scheduled_end` (ISO-8601 timestamptz, must be after `scheduled_start` — defaults to `+30 minutes` when omitted for `walk_in`)
  - `visit_type` (`appointment` | `walk_in`, defaults to `appointment`)
  - `status` (`scheduled` | `checked_in`, defaults to `scheduled` for `appointment` and `checked_in` for `walk_in`)
  - `notes` (string, nullable, max 2000)
- **Conflict Validation (`422 Unprocessable Entity`)**: Rejects overlapping half-open time slots (`existing.start < new.end AND existing.end > new.start`) for the same `dentist_user_id` or case-insensitive `chair_label` among active visits (`scheduled`, `checked_in`, `in_chair`). Back-to-back slots do not conflict; `completed`, `cancelled`, `no_show`, and soft-deleted visits free their slot.
- **Effects**: Inserts row into `appointments` and appends `audit_logs` (`appointment.created`).
- **Response (`201 Created`)**: `{ "message": "...", "appointment": AppointmentRecord }`

### 13. `GET /api/v1/appointments/{appointmentId}` & `PATCH /api/v1/appointments/{appointmentId}`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Behavior**: Reads or updates `patient_id`, `dentist_user_id`, `chair_label`, `scheduled_start`, `scheduled_end`, `visit_type`, and `notes`. Updates re-validate dentist/chair time conflicts (excluding the appointment itself) and append `audit_logs` (`appointment.updated`).

### 14. `PATCH /api/v1/appointments/{appointmentId}/status`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**: `{ "status": "checked_in" | "in_chair" | "completed" | "cancelled" | "no_show", "dentist_user_id"?: "uuid|null", "chair_label"?: "string|null", "notes"?: "string|null" }`
- **Workflow Transitions**:
  - `scheduled` → `checked_in`, `in_chair`, `cancelled`, `no_show`
  - `checked_in` → `in_chair`, `cancelled`, `no_show`
  - `in_chair` → `completed`, `checked_in`, `cancelled`
  - `completed`, `cancelled`, `no_show` → terminal (`422` on further transitions)
- **Effects**: Re-checks dentist/chair overlap conflicts when transitioning into an active status with a newly assigned provider/chair, updates status, and appends `audit_logs` (`appointment.status_changed`).

### 15. `DELETE /api/v1/appointments/{appointmentId}`
- **Auth**: Staff roles only + Tenant Context
- **Behavior**: Soft-deletes the appointment (`deleted_at` tombstone — NEVER hard-deletes, RA 9484), freeing the dentist/chair time slot, and appends `audit_logs` (`appointment.deleted`).

---

## Billing Ledger & Philippine BIR / SC-PWD Math (Vertical Slice 5)

All monetary amounts in requests, responses, and database columns are stored and computed in **exact integer centavos** (`BIGINT`, `1 PHP = 100 centavos`) using exact half-up integer arithmetic (`PhilippineBillingCalculator`) to eliminate floating-point rounding drift.

### BIR Tax & Statutory Discount Rules
Clinic prices on `vat_registered` clinics follow standard Philippine dental clinic **12% VAT-inclusive** pricing. Each invoice captures `tax_status_snapshot` from `clinics.tax_status` at creation time.

| Clinic Tax Status | Patient Type | VATable / VAT-Exempt Sales | 12% VAT | 20% SC/PWD Discount | Final Total |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `non_vat` | Standard | — | `0` | `0` | `subtotal` |
| `non_vat` | Senior / PWD (RA 9994 / RA 10754) | — | `0` | `round(subtotal * 0.20)` | `subtotal - discount` |
| `vat_registered` | Standard | `vatable_sales = round(subtotal / 1.12)` | `subtotal - vatable_sales` | `0` | `subtotal` |
| `vat_registered` | Senior / PWD (RA 9994 / RA 10754) | `vat_exempt_sales = round(subtotal / 1.12)` (`less_vat = subtotal - vat_exempt_sales`) | `0` (VAT-exempt) | `round(vat_exempt_sales * 0.20)` | `vat_exempt_sales - discount` |

### 16. `GET /api/v1/invoices`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**: `status` (`draft` | `issued` | `partially_paid` | `paid` | `voided`), `patient_id` (UUID), `q` (search invoice number, patient name, or phone)
- **Response (`200 OK`)**: `{ "data": [InvoiceRecord], "meta": { "clinic_tax_status", "invoice_count", "total_billed_centavos", "total_collected_centavos", "total_outstanding_centavos" } }`

### 17. `POST /api/v1/invoices`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**:
  - `patient_id` (UUID, required — must belong to active clinic under PostgreSQL RLS)
  - `is_senior_or_pwd` (boolean, optional, defaults to `false`)
  - `senior_pwd_id_number` (string, required when `is_senior_or_pwd` is `true`, max 80)
  - `status` (`draft` | `issued`, optional, defaults to `issued`)
  - `items` (non-empty array of `{ "description": string, "quantity": int >= 1, "unit_price_centavos": int >= 0 }`)
- **Transactional Effects**:
  1. Snapshots `clinics.tax_status` into `invoices.tax_status_snapshot` and computes exact centavo totals via `PhilippineBillingCalculator`.
  2. Persists `invoices` and `invoice_items` rows under PostgreSQL RLS.
  3. Appends `audit_logs` record (`invoice.created`).
- **Response (`201 Created`)**: Returns serialized `invoice` including `vatable_sales_centavos`, `vat_exempt_sales_centavos`, `less_vat_centavos`, `amount_paid_centavos`, `balance_due_centavos`, `items`, and `payments`.

### 18. `GET /api/v1/invoices/{invoiceId}`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Response (`200 OK`)**: `{ "invoice": InvoiceRecord }`

### 19. `POST /api/v1/invoices/{invoiceId}/payments`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**:
  - `amount_centavos` (integer, required, `>= 1`, must not exceed remaining `balance_due_centavos`)
  - `method` (`cash` | `gcash` | `maya` | `bank_transfer` | `card` | `hmo`, required)
  - `reference_number` (string, nullable, max 120)
  - `paid_at` (ISO-8601 datetime, nullable, defaults to current UTC timestamp)
  - `notes` (string, nullable, max 500)
- **Behavior**: Rejects payments on `voided` or already `paid` invoices (`422`), rejects overpayments (`422`), records a `payments` row, auto-transitions invoice `status` to `partially_paid` or `paid`, and appends `audit_logs` (`invoice.payment_recorded`).
- **Response (`201 Created`)**: `{ "message", "payment", "invoice" }`

### 20. `POST /api/v1/invoices/{invoiceId}/void`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**: `{ "void_reason": string (min 3, max 500) }`
- **Behavior**: Marks invoice `status = 'voided'` with `void_reason` and `voided_at` (**never hard-deletes**), sets `balance_due_centavos = 0`, and appends `audit_logs` (`invoice.voided`). Returns `422` if already voided.
- **Response (`200 OK`)**: `{ "message", "invoice" }`

---

## 5-Surface FDI Odontogram (Vertical Slice 3)

### 21. `GET /api/v1/patients/{patientId}/odontogram`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**:
  - `notation` (optional: `fdi` | `universal` | `palmer`; defaults to `clinic.default_tooth_notation`)
- **Behavior**: Returns all active (non-soft-deleted) 5-surface FDI odontogram entries for the patient ordered newest-first, isolated by PostgreSQL RLS (`404` for other clinics' patient UUIDs). Each entry includes `tooth_fdi`, `display_tooth`, and full `notation` labels (`fdi`, `universal`, `palmer`, `palmer_symbol`, `dentition`).
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "recorded_by_user_id": "uuid",
      "recorded_by_name": "Dr. Maria Santos, DMD",
      "tooth_fdi": 16,
      "display_tooth": "16",
      "notation": {
        "fdi": "16",
        "universal": "3",
        "palmer": "UR6",
        "palmer_symbol": "6┘",
        "dentition": "permanent"
      },
      "surface": "occlusal",
      "condition_code": "caries",
      "notes": "Deep occlusal pit caries",
      "recorded_at": "2026-12-26T10:00:00+00:00",
      "created_at": "2026-12-26T10:00:00+00:00",
      "updated_at": "2026-12-26T10:00:00+00:00",
      "deleted_at": null
    }
  ],
  "meta": {
    "patient_id": "uuid",
    "default_tooth_notation": "fdi",
    "display_notation": "fdi",
    "total_entries": 1
  }
}
```

### 22. `POST /api/v1/patients/{patientId}/odontogram`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **Clinical roles only** (`owner`, `associate_dentist`, `hygienist`; `receptionist` and `patient` strictly receive `403 Forbidden`)
- **Request Body**:
  - `tooth_fdi` (integer, required — valid ISO 3950 FDI permanent `11–18`, `21–28`, `31–38`, `41–48` or primary `51–55`, `61–65`, `71–75`, `81–85`)
  - `surface` (`occlusal` | `mesial` | `distal` | `buccal` | `lingual` | `whole`, required)
  - `condition_code` (`caries` | `composite_filling` | `amalgam_filling` | `crown` | `missing` | `root_canal` | `sealant` | `healthy` | `implant` | `extraction_indicated` | `fracture`, required)
  - `notes` (string, nullable, max 2000)
  - `recorded_at` (ISO-8601 datetime, optional — defaults to current UTC timestamp; preserved when syncing offline Dexie outbox items)
- **Effects**: Inserts into `odontogram_entries` under active PostgreSQL RLS context and appends `audit_logs` (`odontogram.entry_recorded`).
- **Response (`201 Created`)**: `{ "message": "Odontogram entry recorded.", "entry": OdontogramEntry }`

### 23. `DELETE /api/v1/patients/{patientId}/odontogram/{entryId}`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **Clinical roles only** (`owner`, `associate_dentist`, `hygienist`; `receptionist` and `patient` strictly receive `403 Forbidden`)
- **Behavior**: Soft-deletes (`deleted_at` tombstone — NEVER hard-deletes, RA 9484 10-year retention) the odontogram entry scoped to `{patientId}` and appends `audit_logs` (`odontogram.entry_archived`).
- **Response (`200 OK`)**: `{ "message": "Odontogram entry archived (retained under RA 9484 10-year retention policy)." }`

---

## Private Clinical Media & Sealed RA 10173 Consent PDFs (Vertical Slice 6)

All clinical photos, X-rays, scanned charts, and sealed RA 10173 consent PDFs are stored exclusively in the private `s3` disk (`ngititap-private`) under tenant-prefixed paths (`clinics/{clinic_id}/patients/{patient_id}/...`) and accessed solely via **5-minute (300-second) signed URLs**. Service Worker Workbox runtime caching enforces `NetworkOnly` for both `/api/v1/*` and signed S3/MinIO URLs.

### 24. `GET /api/v1/patients/{patientId}/files`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**:
  - `category` (optional: `intraoral_photo` | `xray` | `scanned_chart` | `sealed_consent_pdf`)
- **Behavior**: Lists non-archived `patient_files` rows for the patient (isolated by PostgreSQL RLS; `404` for other clinics' patient UUIDs) and mints short-lived (5-minute TTL) signed URLs from the private `s3` disk.
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "uploaded_by_user_id": "uuid",
      "uploaded_by_name": "Dr. Maria Santos, DMD",
      "category": "intraoral_photo",
      "original_filename": "tooth16-buccal.jpg",
      "mime_type": "image/jpeg",
      "size_bytes": 248192,
      "sha256_hash": "64-hex-char-sha256-digest",
      "notes": "Pre-op buccal view tooth 16",
      "signed_url": "https://.../clinics/{clinic_id}/patients/{patient_id}/{file_id}.jpg?...",
      "signed_url_expires_at": "2026-12-27T08:05:00+00:00",
      "created_at": "2026-12-27T08:00:00+00:00",
      "updated_at": "2026-12-27T08:00:00+00:00",
      "deleted_at": null
    }
  ],
  "meta": {
    "patient_id": "uuid",
    "total_files": 1,
    "signed_url_ttl_seconds": 300
  }
}
```

### 25. `POST /api/v1/patients/{patientId}/files`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Content-Type**: `multipart/form-data`
- **Request Fields**:
  - `file` (required, max 15 MB, strictly validated MIME types: `image/jpeg`, `image/png`, `image/webp`, `application/pdf`)
  - `category` (required: `intraoral_photo` | `xray` | `scanned_chart` | `sealed_consent_pdf`)
  - `notes` (string, nullable, max 2000)
- **Effects**: Computes `sha256_hash`, uploads object privately to `s3` disk at `clinics/{clinic_id}/patients/{patient_id}/{uuid}.{ext}`, persists `patient_files` row under PostgreSQL RLS, appends `audit_logs` (`patient_file.uploaded`), and returns metadata with a 5-minute signed URL.
- **Response (`201 Created`)**: `{ "message": "Clinical file uploaded securely.", "file": PatientFileRecord }`

### 26. `GET /api/v1/patients/{patientId}/files/{fileId}/signed-url`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Behavior**: Mints a fresh 5-minute signed URL for an active (non-archived) file belonging to `{patientId}` and appends `audit_logs` (`patient_file.signed_url_issued`).
- **Response (`200 OK`)**: `{ "file_id": "uuid", "signed_url": "...", "expires_at": "2026-12-27T08:05:00+00:00", "ttl_seconds": 300 }`

### 27. `DELETE /api/v1/patients/{patientId}/files/{fileId}`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **`owner` and `associate_dentist` only** (`receptionist`, `hygienist`, and `patient` receive `403 Forbidden`)
- **Behavior**: Performs **RA 9484 soft-delete ONLY** (`deleted_at` tombstone) — NEVER hard-deletes the database row and NEVER deletes the underlying S3/MinIO object. Appends `audit_logs` (`patient_file.archived` with `s3_object_preserved: true`).
- **Response (`200 OK`)**: `{ "message": "Clinical file archived (retained under RA 9484 10-year retention policy; private storage object preserved)." }`

---

## Patient Reminders & Background Jobs (Vertical Slice 7)

All reminder records are protected by PostgreSQL `FORCE ROW LEVEL SECURITY`. Background delivery runs via `App\Jobs\SendPatientReminderJob` (implementing `ShouldQueue` and `ShouldQueueAfterCommit`), which receives scalar `clinicId` and `reminderId` values and re-establishes transaction-local `app.current_clinic_id` via `TenantContext::runInTransaction($clinic, ...)` inside Redis queue workers. Scheduled dispatch runs every 5 minutes via `php artisan reminders:dispatch` (registered in `routes/console.php`). Email reminders send via Laravel Mail (`PatientReminderMail` -> Mailpit in local dev); SMS reminders send via the pluggable `App\Contracts\SmsTransportInterface` (`LogSmsTransport` by default).

### 28. `GET /api/v1/reminders`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**:
  - `type` (`appointment_24h` | `recall_6m` | `braces_adjustment`, optional)
  - `status` (`pending` | `queued` | `sent` | `failed` | `cancelled`, optional)
  - `channel` (`email` | `sms`, optional)
  - `patient_id` (UUID, optional)
  - `q` (string, optional — searches patient name, phone, email, or reminder message)
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "appointment_id": "uuid|null",
      "type": "appointment_24h",
      "channel": "email",
      "scheduled_for": "2026-12-28T01:00:00+00:00",
      "sent_at": null,
      "status": "pending",
      "message": "Hi Clarissa, this is a friendly reminder from SmileCare Dental Studio...",
      "failure_reason": null,
      "created_at": "2026-12-27T00:00:00+00:00",
      "updated_at": "2026-12-27T00:00:00+00:00",
      "patient": {
        "id": "uuid",
        "first_name": "Clarissa",
        "last_name": "Mendoza",
        "phone": "+639175001122",
        "email": "clarissa.mendoza@example.test"
      },
      "appointment": {
        "id": "uuid",
        "scheduled_start": "2026-12-29T01:00:00+00:00",
        "scheduled_end": "2026-12-29T01:45:00+00:00",
        "chair_label": "Chair 1",
        "status": "scheduled"
      }
    }
  ],
  "meta": {
    "total": 1,
    "pending_count": 1,
    "queued_count": 0,
    "sent_count": 0,
    "failed_count": 0,
    "cancelled_count": 0,
    "due_pending_count": 0
  }
}
```

### 29. `POST /api/v1/reminders`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**:
  - `patient_id` (UUID, required — must belong to active clinic under PostgreSQL RLS; returns `404` otherwise)
  - `appointment_id` (UUID, nullable — if provided, must belong to active clinic under RLS and match `patient_id`)
  - `type` (`appointment_24h` | `recall_6m` | `braces_adjustment`, required)
  - `channel` (`email` | `sms`, required)
  - `scheduled_for` (ISO-8601 timestamptz, required)
  - `message` (string, nullable, max 2000 — falls back to a clinic-branded template when omitted)
- **Effects**: Inserts a `pending` row into `reminders` and appends `audit_logs` (`reminder.created`).
- **Response (`201 Created`)**: `{ "message": "Reminder scheduled successfully.", "reminder": ReminderRecord }`

### 30. `POST /api/v1/reminders/{reminderId}/send-now`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Behavior**: Accepts `pending` or `failed` reminders (`422` if `sent`, `queued`, or `cancelled`), updates `status = 'queued'`, clears `failure_reason`, appends `audit_logs` (`reminder.queued`), and dispatches `SendPatientReminderJob($clinic->id, $reminder->id, $user->id)` after transaction commit. Upon delivery, the worker updates `status = 'sent'` + `sent_at` (or `status = 'failed'` + `failure_reason`) and appends `audit_logs` (`reminder.sent` or `reminder.failed`).
- **Response (`202 Accepted`)**: `{ "message": "Reminder queued for immediate delivery.", "reminder": ReminderRecord }`

### 31. `POST /api/v1/reminders/{reminderId}/cancel`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Behavior**: Cancels a `pending`, `queued`, or `failed` reminder (`422` if already `sent` or `cancelled`), updates `status = 'cancelled'`, and appends `audit_logs` (`reminder.cancelled`).
- **Response (`200 OK`)**: `{ "message": "Reminder cancelled.", "reminder": ReminderRecord }`

---

## Clinic Profile Settings & Staff Management (Vertical Slice 8)

All endpoints below require `auth:sanctum`, active Tenant Context (`X-Clinic-Slug` or subdomain), and an active **`owner`** membership in the resolved clinic. Non-owners (`associate_dentist`, `hygienist`, `receptionist`, `patient`, or owners of another clinic) strictly receive `403 Forbidden`.

### 32. `GET /api/v1/clinic/settings` & `PATCH /api/v1/clinic/settings`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **`owner` role only**
- **`GET` Response (`200 OK`)**:
```json
{
  "clinic": {
    "id": "uuid",
    "slug": "smilecare",
    "name": "SmileCare Dental Studio",
    "tax_status": "non_vat",
    "default_tooth_notation": "fdi",
    "plan_tier": "reverse_trial",
    "trial_ends_at": "2027-01-09T00:00:00+00:00",
    "patient_cap": 50,
    "updated_at": "2026-12-26T00:00:00+00:00"
  }
}
```
- **`PATCH` Request Body**:
  - `name` (string, optional, 2–160 chars)
  - `tax_status` (`non_vat` | `vat_registered`, optional)
  - `default_tooth_notation` (`fdi` | `universal` | `palmer`, optional)
- **Effects**: Updates the active `clinics` record, invalidates the `clinic:{clinic_id}:landing` Redis cache key, and appends `audit_logs` (`clinic.settings_updated`).
- **`PATCH` Response (`200 OK`)**: `{ "message": "Clinic profile settings updated.", "clinic": ClinicSettingsRecord }`

### 33. `GET /api/v1/clinic/staff`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **`owner` role only**
- **Behavior**: Lists all active and inactive staff `clinic_memberships` (`owner`, `associate_dentist`, `hygienist`, `receptionist`; excludes `patient` accounts) in the active clinic (enforced by PostgreSQL RLS) joined with `users` (`id`, `name`, `email`, `phone`).
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "membership-uuid",
      "clinic_id": "clinic-uuid",
      "user_id": "user-uuid",
      "role": "owner",
      "is_active": true,
      "user": {
        "id": "user-uuid",
        "name": "Dr. Maria Santos, DMD",
        "email": "admin@smilecare.com",
        "phone": "+639171234567"
      },
      "created_at": "2026-12-26T00:00:00+00:00",
      "updated_at": "2026-12-26T00:00:00+00:00"
    }
  ],
  "meta": {
    "total": 1,
    "active_count": 1,
    "active_owner_count": 1
  }
}
```

### 34. `POST /api/v1/clinic/staff/invite`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **`owner` role only**
- **Request Body**:
  - `name` (string, required, 2–160 chars)
  - `email` (email, required)
  - `role` (`owner` | `associate_dentist` | `hygienist` | `receptionist`, required)
  - `phone` (string, nullable — normalized to Philippine E.164 `+639XXXXXXXXX`)
  - `password` (string, nullable, min 8 chars — if omitted for a newly created user, a secure temporary password is generated and returned once)
- **Transactional Effects**:
  1. Reuses an existing global `users` row by `email` (without altering their password) or creates a new global `users` row.
  2. Creates or reactivates the `clinic_memberships` row inside the active `TenantContext`. Rejects with `422` if the user is already an active staff member of the clinic.
  3. Appends `audit_logs` (`staff.invited`).
- **Response (`201 Created`)**: `{ "message", "staff": StaffMemberRecord, "user_created": bool, "reactivated": bool, "temporary_password": string | null }`

### 35. `PATCH /api/v1/clinic/staff/{membershipId}`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **`owner` role only** (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Request Body**:
  - `role` (`owner` | `associate_dentist` | `hygienist` | `receptionist`, optional)
  - `is_active` (boolean, optional)
- **Critical Guard — Last Active Owner Protection (`422 Unprocessable Entity`)**: Strictly refuses any update that would demote or deactivate the last active `owner` in the clinic (checked with `FOR UPDATE` row lock inside the tenant transaction).
- **Effects**: Updates `clinic_memberships` and appends `audit_logs` (`staff.role_updated`, `staff.deactivated`, and/or `staff.reactivated`).
- **Response (`200 OK`)**: `{ "message": "Staff membership updated.", "staff": StaffMemberRecord, "meta": { "active_owner_count": int } }`

---

## Treatment Plans & Private Clinical SOAP Notes (Vertical Slice 4)

All three tables (`treatment_plans`, `treatment_items`, `clinical_notes`) enforce PostgreSQL `ENABLE/FORCE ROW LEVEL SECURITY` (`tenant_isolation_policy`), `BelongsToClinic` Eloquent scope, and RA 9484 `SoftDeletes` (`deleted_at` tombstones — NEVER hard-deleted). Cost estimates are stored and returned in exact integer **centavos** (`BIGINT`, `1 PHP = 100 centavos`).

### RBAC Matrix

| Resource | `owner` | `associate_dentist` | `hygienist` | `receptionist` | `patient` |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Treatment Plans (`GET`)** | Allow | Allow | Allow | **Allow** (billing/scheduling) | `403` |
| **Treatment Plans (`POST` / `PATCH` / `DELETE` / `/approve` / items)** | Allow | Allow | Allow | **`403 Forbidden`** | `403` |
| **Private Clinical SOAP Notes (`GET` / `POST` / `PATCH` / `DELETE`)** | Allow | Allow | Allow | **`403 Forbidden` (read & write)** | `403` |

### 36. `GET /api/v1/patients/{patientId}/treatment-plans`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**: `status` (`draft` | `proposed` | `approved` | `in_progress` | `completed` | `cancelled`, optional)
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "created_by_user_id": "uuid",
      "created_by_name": "Dr. Maria Santos, DMD",
      "title": "Comprehensive Restorative Plan",
      "status": "approved",
      "notes": "Phase 1 this month.",
      "approved_at": "2026-12-27T08:00:00+00:00",
      "total_estimated_centavos": 400000,
      "phase_summaries": [
        { "phase_number": 1, "item_count": 2, "estimated_cost_centavos": 400000 }
      ],
      "items": [
        {
          "id": "uuid",
          "clinic_id": "uuid",
          "treatment_plan_id": "uuid",
          "phase_number": 1,
          "tooth_fdi": 16,
          "notation": { "fdi": "16", "universal": "3", "palmer": "UR6", "palmer_symbol": "6┘", "dentition": "permanent" },
          "procedure_code": "D2391",
          "description": "Composite Restoration #16 Occlusal",
          "estimated_cost_centavos": 250000,
          "status": "planned",
          "sort_order": 0
        }
      ]
    }
  ],
  "meta": {
    "patient_id": "uuid",
    "total_plans": 1,
    "total_estimated_centavos": 400000
  }
}
```

### 37. `POST /api/v1/patients/{patientId}/treatment-plans`
- **Auth**: Clinical roles only (`owner`, `associate_dentist`, `hygienist`; `receptionist` and `patient` get `403`)
- **Request Body**: `title` (required), `status` (`draft` | `proposed` | `approved` | `in_progress` | `completed` | `cancelled`, defaults to `draft`), `notes` (nullable), `approved_at` (optional ISO-8601; auto-populated when `status = 'approved'`), and optional `items[]` (`phase_number >= 1`, optional valid FDI `tooth_fdi`, optional `procedure_code`, `description`, `estimated_cost_centavos >= 0`, `status`, `sort_order`).
- **Effects**: Inserts into `treatment_plans` & `treatment_items` under PostgreSQL RLS and appends `audit_logs` (`treatment_plan.created`).
- **Response (`201 Created`)**: `{ "message": "Treatment plan created.", "treatment_plan": TreatmentPlanRecord }`

### 38. `GET /api/v1/patients/{patientId}/treatment-plans/{planId}` & `PATCH /api/v1/patients/{patientId}/treatment-plans/{planId}`
- **Auth**: `GET` allows staff (`owner`, `associate_dentist`, `hygienist`, `receptionist`); `PATCH` requires clinical roles only (`403` for `receptionist`/`patient`).
- **Behavior**: Reads or updates plan metadata, approval status, and optionally syncs `items[]` (omitted items are **soft-deleted**, never hard-deleted). Updates append `audit_logs` (`treatment_plan.updated`).

### 39. `POST /api/v1/patients/{patientId}/treatment-plans/{planId}/approve`
- **Auth**: Clinical roles only (`owner`, `associate_dentist`, `hygienist`)
- **Behavior**: Transitions plan to `approved`, stamps `approved_at` (if not already set), rejects `cancelled`/`completed` plans with `422`, and appends `audit_logs` (`treatment_plan.approved`).

### 40. `DELETE /api/v1/patients/{patientId}/treatment-plans/{planId}`
- **Auth**: Clinical roles only (`owner`, `associate_dentist`, `hygienist`)
- **Behavior**: Soft-deletes the plan and its active items (`deleted_at` tombstones — NEVER hard-deletes, RA 9484) and appends `audit_logs` (`treatment_plan.archived`).

### 41. Treatment Plan Item Endpoints
- `POST /api/v1/patients/{patientId}/treatment-plans/{planId}/items` — Clinical roles only. Adds a phased procedure item and appends `audit_logs` (`treatment_item.created`).
- `PATCH /api/v1/patients/{patientId}/treatment-plans/{planId}/items/{itemId}` — Clinical roles only. Updates phase, tooth, procedure code, estimate, or status (`planned` | `in_progress` | `completed` | `cancelled`; cancelled items are excluded from `total_estimated_centavos`) and appends `audit_logs` (`treatment_item.updated`).
- `DELETE /api/v1/patients/{patientId}/treatment-plans/{planId}/items/{itemId}` — Clinical roles only. Soft-deletes the item (`deleted_at` tombstone, RA 9484) and appends `audit_logs` (`treatment_item.archived`).

### 42. `GET /api/v1/patients/{patientId}/clinical-notes` & `GET /api/v1/patients/{patientId}/clinical-notes/{noteId}`
- **Auth**: **STRICTLY Clinical roles only** (`owner`, `associate_dentist`, `hygienist`). Both `receptionist` and `patient` unconditionally receive `403 Forbidden` (enforced via `ClinicalNotePolicy` before querying clinical records).
- **Query Params (index)**: `appointment_id` (UUID, optional)
- **Response (`200 OK`)**: Returns private SOAP notes (`subjective`, `objective`, `assessment`, `plan`, `author_name`, optional linked `appointment` summary, `recorded_at`) ordered newest-first.

### 43. `POST /api/v1/patients/{patientId}/clinical-notes`
- **Auth**: **STRICTLY Clinical roles only** (`403 Forbidden` for `receptionist` & `patient`, enforced in `StoreClinicalNoteRequest::authorize` + `ClinicalNotePolicy`)
- **Request Body**: `subjective` (required), `objective` (required), `assessment` (required), `plan` (required), `appointment_id` (nullable UUID — must belong to `{patientId}` in the active clinic under RLS, else `422`), `recorded_at` (optional ISO-8601).
- **Effects**: Inserts into `clinical_notes` under PostgreSQL RLS and appends `audit_logs` (`clinical_note.created` — metadata logs IDs/timestamps only, omitting raw SOAP body text).
- **Response (`201 Created`)**: `{ "message": "Clinical SOAP note recorded.", "clinical_note": ClinicalNoteRecord }`

### 44. `PATCH /api/v1/patients/{patientId}/clinical-notes/{noteId}` & `DELETE /api/v1/patients/{patientId}/clinical-notes/{noteId}`
- **Auth**: **STRICTLY Clinical roles only** (`403 Forbidden` for `receptionist` & `patient`).
- **Behavior**: `PATCH` updates SOAP sections or linked appointment and appends `audit_logs` (`clinical_note.updated`). `DELETE` soft-deletes (`deleted_at` tombstone — NEVER hard-deletes, RA 9484) and appends `audit_logs` (`clinical_note.archived`).

---

## Clinic Inventory & Dental Lab Case Tracking

Both tables (`inventory_items`, `lab_cases`) enforce PostgreSQL `ENABLE/FORCE ROW LEVEL SECURITY` (`tenant_isolation_policy`), `BelongsToClinic` Eloquent scope, `SoftDeletes` (`deleted_at` tombstones — NEVER hard-deleted), and append-only `audit_logs`. All unit costs and lab fees are stored and returned in exact integer **centavos** (`BIGINT`, `1 PHP = 100 centavos`).

All endpoints below require `auth:sanctum`, active Tenant Context (`X-Clinic-Slug` or subdomain), and an active staff role (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` strictly receives `403 Forbidden`).

### 45. `GET /api/v1/inventory`
- **Auth**: Staff roles only + Tenant Context
- **Query Params**:
  - `q` (string, optional — case-insensitive search across `name`, `sku`, `supplier_name`, `notes`)
  - `category` (`consumable` | `instrument` | `medication` | `implant` | `orthodontic` | `other`, optional)
  - `low_stock` (`true` | `false`, optional — filters items where `quantity_on_hand <= reorder_level` vs `> reorder_level`)
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "sku": "COMP-A2-SYR",
      "name": "3M Filtek Z350 XT Composite Syringe (Shade A2)",
      "category": "consumable",
      "unit": "syringe",
      "quantity_on_hand": 2,
      "reorder_level": 5,
      "is_low_stock": true,
      "unit_cost_centavos": 185000,
      "total_value_centavos": 370000,
      "supplier_name": "Manila Dental Supply Corp.",
      "expires_at": "2027-08-31",
      "notes": "Primary restorative composite syringe — below reorder level.",
      "created_at": "2026-12-27T00:00:00+00:00",
      "updated_at": "2026-12-27T00:00:00+00:00",
      "deleted_at": null
    }
  ],
  "meta": {
    "total": 1,
    "low_stock_count": 1,
    "total_value_centavos": 2906000
  }
}
```

### 46. `GET /api/v1/inventory/{itemId}` & `POST /api/v1/inventory`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **`POST` Request Body**:
  - `name` (string, required, max 160)
  - `category` (`consumable` | `instrument` | `medication` | `implant` | `orthodontic` | `other`, required)
  - `sku` (string, nullable, max 64)
  - `unit` (string, optional, max 32, defaults to `'pcs'`)
  - `quantity_on_hand` (integer, optional, `>= 0`, defaults to `0`)
  - `reorder_level` (integer, optional, `>= 0`, defaults to `5`)
  - `unit_cost_centavos` (integer, optional, `>= 0`, defaults to `0`)
  - `supplier_name` (string, nullable, max 160)
  - `expires_at` (date `YYYY-MM-DD`, nullable)
  - `notes` (string, nullable, max 2000)
- **Effects**: Inserts into `inventory_items` under PostgreSQL RLS and appends `audit_logs` (`inventory_item.created`).
- **`POST` Response (`201 Created`)**: `{ "message": "Inventory item created successfully.", "item": InventoryItemRecord }`

### 47. `PATCH /api/v1/inventory/{itemId}`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**: Partial update of metadata (`sku`, `name`, `category`, `unit`, `reorder_level`, `unit_cost_centavos`, `supplier_name`, `expires_at`, `notes`). Stock quantity mutations must go through `/adjust`.
- **Effects**: Updates item and appends `audit_logs` (`inventory_item.updated`).
- **Response (`200 OK`)**: `{ "message": "Inventory item updated.", "item": InventoryItemRecord }`

### 48. `POST /api/v1/inventory/{itemId}/adjust`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**:
  - `delta` (integer, required, non-zero — positive to restock, negative to consume)
  - `reason` (string, required, 2–500 chars)
- **Negative-Stock Guard (`422 Unprocessable Entity`)**: Acquires a `FOR UPDATE` row lock inside the tenant transaction and rejects any adjustment that would yield `quantity_on_hand + delta < 0`.
- **Effects**: Updates `quantity_on_hand` and appends `audit_logs` (`inventory_item.adjusted` recording `delta`, `quantity_before`, `quantity_after`, `reason`, and `is_low_stock`).
- **Response (`200 OK`)**: `{ "message": "Inventory stock adjusted.", "item": InventoryItemRecord }`

### 49. `DELETE /api/v1/inventory/{itemId}`
- **Auth**: Staff roles only + Tenant Context
- **Behavior**: Soft-deletes (`deleted_at` tombstone — NEVER hard-deletes) and appends `audit_logs` (`inventory_item.archived`).
- **Response (`200 OK`)**: `{ "message": "Inventory item archived." }`

### 50. `GET /api/v1/lab-cases` & `GET /api/v1/lab-cases/{caseId}`
- **Auth**: Staff roles only + Tenant Context (PostgreSQL RLS returns `404` for other clinics' UUIDs)
- **Query Params (index)**:
  - `status` (`ordered` | `in_production` | `received` | `delivered` | `cancelled`, or comma-separated list)
  - `patient_id` (UUID, optional)
  - `dentist_user_id` (UUID, optional)
  - `q` (string, optional — searches `lab_name`, `case_type`, `shade`, `notes`, or patient name/phone)
- **Overdue Definition**: A lab case is overdue (`is_overdue: true`, counted in `meta.overdue_count`) when its status is `ordered` or `in_production` and `due_at` is in the past. `meta.active_count` counts cases in `ordered`, `in_production`, or `received`.
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "dentist_user_id": "uuid",
      "lab_name": "Precision Dental Lab Makati",
      "case_type": "Zirconia Crown",
      "tooth_fdi": 16,
      "notation": { "fdi": "16", "universal": "3", "palmer": "UR6", "palmer_symbol": "6┘", "dentition": "permanent" },
      "shade": "A2",
      "status": "in_production",
      "is_overdue": false,
      "sent_at": "2026-12-24T00:00:00+00:00",
      "due_at": "2026-12-31T00:00:00+00:00",
      "received_at": null,
      "delivered_at": null,
      "lab_fee_centavos": 650000,
      "notes": "Monolithic zirconia crown #16; verify occlusal clearance on stone cast.",
      "patient": {
        "id": "uuid",
        "first_name": "Clarissa",
        "last_name": "Mendoza",
        "phone": "+639175001122"
      },
      "dentist": {
        "id": "uuid",
        "name": "Dr. Maria Santos, DMD"
      }
    }
  ],
  "meta": {
    "total": 1,
    "active_count": 2,
    "overdue_count": 0
  }
}
```

### 51. `POST /api/v1/lab-cases` & `PATCH /api/v1/lab-cases/{caseId}`
- **Auth**: Staff roles only + Tenant Context
- **`POST` Request Body**:
  - `patient_id` (UUID, required — validated against active clinic under PostgreSQL RLS; cross-tenant UUIDs return `422`)
  - `dentist_user_id` (UUID, nullable — if provided, must be an active `owner`, `associate_dentist`, or `hygienist` in the clinic)
  - `lab_name` (string, required, max 160)
  - `case_type` (string, required, max 120 — e.g., `Zirconia Crown`, `Clear Aligner`, `Partial Denture`, `Implant Abutment`)
  - `tooth_fdi` (integer, nullable — valid ISO 3950 FDI permanent `11–48` or primary `51–85`)
  - `shade` (string, nullable, max 32)
  - `status` (`ordered` | `in_production`, optional, defaults to `'ordered'`)
  - `sent_at` (ISO-8601 timestamptz, nullable)
  - `due_at` (ISO-8601 timestamptz, nullable — must be on or after `sent_at` when both provided)
  - `lab_fee_centavos` (integer, optional, `>= 0`, defaults to `0`)
  - `notes` (string, nullable, max 2000)
- **Effects**: Inserts or updates `lab_cases` under PostgreSQL RLS and appends `audit_logs` (`lab_case.created` / `lab_case.updated`).
- **`POST` Response (`201 Created`)**: `{ "message": "Lab case created successfully.", "lab_case": LabCaseRecord }`

### 52. `PATCH /api/v1/lab-cases/{caseId}/status`
- **Auth**: Staff roles only + Tenant Context
- **Request Body**: `{ "status": "in_production" | "received" | "delivered" | "cancelled", "notes"?: "string|null" }`
- **Workflow Transitions**:
  - `ordered` → `in_production`, `received`, `cancelled`
  - `in_production` → `received`, `cancelled`
  - `received` → `delivered`, `cancelled`
  - `delivered`, `cancelled` → terminal (`422` on further transitions)
- **Effects**: Auto-stamps `received_at` on transition to `received` and `delivered_at` on transition to `delivered`; appends `audit_logs` (`lab_case.status_changed`).
- **Response (`200 OK`)**: `{ "message": "Lab case transitioned to {status}.", "lab_case": LabCaseRecord }`

### 53. `DELETE /api/v1/lab-cases/{caseId}`
- **Auth**: Staff roles only + Tenant Context
- **Behavior**: Soft-deletes (`deleted_at` tombstone — NEVER hard-deletes, RA 9484) and appends `audit_logs` (`lab_case.archived`).
- **Response (`200 OK`)**: `{ "message": "Lab case archived (soft-deleted under RA 9484 retention policy)." }`

---

## Digital Consent & Intake Admin (RA 10173 Compliance Registry)

All endpoints enforce PostgreSQL `FORCE ROW LEVEL SECURITY` (`patient_consents`, `patients`, `patient_files`, `audit_logs`) and staff-only RBAC (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` strictly receives `403 Forbidden`).

### 54. `GET /api/v1/consents`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` gets `403`)
- **Query Params**:
  - `q` (string, optional — searches patient first/last/full name, phone, email, or `consent_version`)
  - `missing` (`true` | `1`, optional — returns `data: []` and focuses on active patients with zero `patient_consents` rows in `patients_missing_consent`)
- **Response (`200 OK`)**:
```json
{
  "data": [
    {
      "id": "uuid",
      "clinic_id": "uuid",
      "patient_id": "uuid",
      "consent_version": "ra10173-v1.0",
      "consented_at": "2026-12-27T09:00:00+00:00",
      "ip_address": "127.0.0.1",
      "user_agent": "NgitiTapChairsideTablet/1.0",
      "sealed_pdf_file_id": "uuid|null",
      "sealed_pdf_url": "https://...|null",
      "sealed_pdf_expires_at": "2026-12-27T09:05:00+00:00|null",
      "sealed_pdf_sha256": "64-hex-char-sha256|null",
      "created_at": "2026-12-27T09:00:00+00:00",
      "patient": {
        "id": "uuid",
        "first_name": "Clarissa",
        "last_name": "Mendoza",
        "phone": "+639175001122",
        "email": "clarissa.mendoza@example.test",
        "life_threatening_allergies": ["Penicillin", "Latex"]
      }
    }
  ],
  "patients_missing_consent": [
    {
      "id": "uuid",
      "first_name": "Mateo",
      "last_name": "Villanueva",
      "phone": "+639175003344",
      "email": null,
      "birthdate": "2016-04-07",
      "sex": "male",
      "guardian_name": "Elena Villanueva (Mother)",
      "life_threatening_allergies": [],
      "is_walk_in": true,
      "created_at": "2026-12-27T00:00:00+00:00"
    }
  ],
  "meta": {
    "total_consents": 1,
    "patients_with_consent": 1,
    "patients_missing_consent": 1,
    "signed_url_ttl_seconds": 300
  }
}
```
- **Signed URL Safety**: Mints fresh 5-minute (300s) signed URLs from private `s3` storage when `sealed_pdf_file_id` is linked; gracefully returns `null` if the file record is missing, archived, or storage URL signing is unavailable.

### 55. `POST /api/v1/patients/{patientId}/consents`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`patient` gets `403`; PostgreSQL RLS returns `404` for other clinics' patient UUIDs)
- **Request Body**:
  - `ra_10173_privacy_consent` (boolean, **required and MUST be `true`** — `422` otherwise)
  - `consent_version` (string, optional, max 64 — defaults to `ra10173-v1.0`)
  - `life_threatening_allergies` (array of strings, optional, max 20 items)
  - `medical_history_updates` (object, optional — merged into existing `patients.medical_history_json`)
  - `medical_history_json` (object, optional — full replacement when `medical_history_updates` is omitted)
- **Transactional Effects**:
  1. Applies optional allergy / medical history updates to the active `patients` row.
  2. Inserts an immutable `patient_consents` row with UTC `consented_at`, client `ip_address`, and `user_agent`.
  3. Generates and persists a deterministic sealed RA 10173 PDF via `SealedConsentPdfService` to private S3/MinIO storage and links `sealed_pdf_file_id`.
  4. Appends `audit_logs` (`patient_consent.recorded_chairside`).
- **Response (`201 Created`)**: `{ "message": "...", "consent": ConsentRecord }` (including fresh 5-minute `sealed_pdf_url` & `sealed_pdf_expires_at`).

---

## Full Patient Self-Service Portal APIs (`/api/v1/patient/me/*`)

All endpoints below require `auth:sanctum` + active Tenant Context (`X-Clinic-Slug` or subdomain) and are strictly scoped to the authenticated user's OWN `patients` record in the active clinic (`PostgreSQL FORCE RLS` + `where('user_id', $user->id)`). Returns `404 Not Found` if the authenticated user has no patient chart in the active clinic. **CRITICAL COMPLIANCE INVARIANT**: Private `clinical_notes` (SOAP notes) and other patients' records are NEVER queried or exposed.

### 56. `PATCH /api/v1/patient/me`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Request Body** (all fields optional):
  - `phone` (string — normalized to Philippine E.164 `+639XXXXXXXXX` via `PhoneNormalizer::normalizePh`; invalid numbers return `422`)
  - `email` (email, nullable)
  - `guardian_name` (string, nullable, max 160)
  - `life_threatening_allergies` (array of strings, max 20)
  - `medical_history_json` (object)
- **Effects**: Updates the patient's own chart and appends `audit_logs` (`patient.profile_updated_self`).
- **Response (`200 OK`)**: `{ "message": "Patient profile updated.", "patient": PatientRecord }`

### 57. `GET /api/v1/patient/me/appointments`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Behavior**: Lists ONLY the authenticated patient's own upcoming & past appointments in the active clinic (including dentist `name`, `role`, `specialty`, `chair_label`, `status`, `notes`, and `can_cancel`), plus `meta.providers` listing active clinic dentists for self-booking.
- **Response (`200 OK`)**: `{ "data": [PatientAppointmentRecord], "upcoming": [...], "past": [...], "meta": { "patient_id", "total", "upcoming_count", "past_count", "providers": [...] } }`

### 58. `POST /api/v1/patient/me/appointments`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Request Body**:
  - `scheduled_start` (ISO-8601 datetime, required, **must be in the future**)
  - `scheduled_end` (ISO-8601 datetime, required, must be after `scheduled_start`)
  - `dentist_user_id` (UUID, nullable — if supplied, must be an active `owner`, `associate_dentist`, or `hygienist` in the active clinic)
  - `notes` (string, nullable, max 2000)
- **Conflict Validation (`422 Unprocessable Entity`)**: Rejects overlapping half-open time slots for the selected dentist against active visits (`scheduled`, `checked_in`, `in_chair`).
- **Effects**: Creates an appointment with `status = 'scheduled'` and `visit_type = 'appointment'` for the authenticated patient and appends `audit_logs` (`appointment.booked_self`).
- **Response (`201 Created`)**: `{ "message": "Appointment booked successfully.", "appointment": PatientAppointmentRecord }`

### 59. `POST /api/v1/patient/me/appointments/{appointmentId}/cancel`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Behavior**: Allows the patient to cancel ONLY their own `scheduled` appointment. Returns `404 Not Found` for another patient's or another clinic's appointment UUID; returns `422 Unprocessable Entity` if the appointment is not in `scheduled` status (e.g., `in_chair`, `completed`, `cancelled`). Appends `audit_logs` (`appointment.cancelled_self`).
- **Response (`200 OK`)**: `{ "message": "Appointment cancelled.", "appointment": PatientAppointmentRecord }`

### 60. `GET /api/v1/patient/me/treatments`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Behavior**: Read-only view of ONLY the authenticated patient's own `treatment_plans` (with `items`, `phase_summaries`, `total_estimated_centavos`) and `odontogram_summary` (`default_tooth_notation`, `total_entries`, `teeth_charted_count`, `condition_counts`, `entries`). **NEVER queries or returns private `clinical_notes` SOAP data.**
- **Response (`200 OK`)**: `{ "treatment_plans": [...], "odontogram_summary": { ... }, "meta": { "patient_id", "total_plans", "total_estimated_centavos", "total_odontogram_entries" } }`

### 61. `GET /api/v1/patient/me/files`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **Query Params**: `category` (`intraoral_photo` | `xray` | `scanned_chart` | `sealed_consent_pdf`, optional)
- **Behavior**: Read-only list of ONLY the authenticated patient's own non-archived `patient_files` with fresh 5-minute (300s) signed URLs from private `s3` storage. Appends `audit_logs` (`patient_file.self_listed`).
- **Response (`200 OK`)**: `{ "data": [PatientSelfFileRecord], "meta": { "patient_id", "total_files", "signed_url_ttl_seconds": 300 } }`

### 62. `GET /api/v1/patient/me/consents` & `POST /api/v1/patient/me/consents`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context
- **`GET` Behavior**: Lists ONLY the authenticated patient's own RA 10173 `patient_consents` records ordered newest-first, each with a fresh 5-minute `sealed_pdf_url` (gracefully `null` if file missing/archived).
- **`POST` Request Body**:
  - `ra_10173_privacy_consent` (boolean, **required and MUST be `true`** — `422` otherwise)
  - `consent_version` (string, optional, max 64 — defaults to `ra10173-v1.0`)
  - `life_threatening_allergies` (array of strings, optional)
  - `medical_history_json` / `medical_history_updates` (object, optional)
- **`POST` Effects**: Optionally updates patient allergies/medical history, records a new `patient_consents` row, generates and stores a sealed RA 10173 PDF via `SealedConsentPdfService`, and appends `audit_logs` (`patient_consent.renewed_self`).
- **`POST` Response (`201 Created`)**: `{ "message": "...", "consent": PatientSelfConsentRecord, "patient": PatientRecord }`

## Operations Overview & Financial / Commission Reports

All endpoints below execute strictly inside the active tenant's PostgreSQL RLS transaction (`ngititap_app`, `NOBYPASSRLS`) and compute all monetary figures in exact integer **centavos** (`BIGINT`, `1 PHP = 100 centavos`).

### 63. `GET /api/v1/dashboard/overview`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` and non-members receive `403 Forbidden`)
- **Behavior**: Returns live clinic operations KPIs scoped strictly to the active tenant:
  - `patients`: `{ active_count, archived_count, patient_cap, plan_tier }`
  - `today`: `{ date, appointments_total, checked_in_count, in_chair_count, completed_count, walk_in_count, upcoming: [...] }` (next 6 active appointments with `patient_name` & `dentist_name`)
  - `financial`: `{ today_collected_centavos, month_collected_centavos, outstanding_ar_centavos, month_billed_centavos }` (excludes voided invoices)
  - `reminders`: `{ pending_count, due_now_count }`
  - `inventory`: `{ low_stock_count, total_items }`
  - `lab_cases`: `{ active_count, overdue_count }`
  - `consents`: `{ total_consents, patients_missing_consent_count }`
  - `recent_activity`: latest 8 `audit_logs` entries (`id`, `action`, `actor_name`, `created_at`, `auditable_type`, `auditable_id`)
  - `my_today`: dentist-scoped summary for `auth()->id()` (`assigned_appointments_count`, `next_appointment`, `month_completed_count`)

### 64. `GET /api/v1/reports/summary`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + Staff roles (`owner`, `associate_dentist`, `hygienist`, `receptionist`; `patient` receives `403 Forbidden`)
- **Query Params**: `from` (`YYYY-MM-DD`, defaults to start of current UTC month), `to` (`YYYY-MM-DD`, defaults to end of current UTC month). Rejects invalid dates or `from > to` with `422`.
- **Response (`200 OK`)**:
  - `period`: `{ from, to }`
  - `revenue`: `{ billed_centavos, collected_centavos, outstanding_centavos, vat_centavos, sc_pwd_discount_centavos, invoice_count, paid_invoice_count, sc_pwd_invoice_count }`
  - `collections_by_method`: map of `cash`, `gcash`, `maya`, `bank_transfer`, `card`, `hmo` -> `{ amount_centavos, count }`
  - `appointments`: `{ total, completed, cancelled, no_show, walk_in }`
  - `daily_collections`: sorted array of `{ date, amount_centavos, payment_count }`

### 65. `GET /api/v1/reports/commissions`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **`owner` role ONLY** (`associate_dentist`, `hygienist`, `receptionist`, `patient`, and other clinics' owners receive `403 Forbidden`)
- **Query Params**: `from`, `to` (`YYYY-MM-DD`, default current UTC month)
- **Behavior**: Calculates per-practitioner (`owner`, `associate_dentist`, `hygienist`) commission payouts in exact integer centavos using half-up basis-point arithmetic (`intdiv($grossCentavos * $commissionRateBps + 5000, 10000)`), attributing paid collections via linked completed/active appointments and tracking unassigned collections cleanly in `totals.unassigned_collections_centavos`.
- **Response (`200 OK`)**:
```json
{
  "period": { "from": "2026-12-01", "to": "2026-12-31" },
  "data": [
    {
      "user_id": "user-uuid",
      "name": "Dr. Maria Santos, DMD",
      "role": "owner",
      "specialty": "General & Family Dentistry",
      "prc_license_number": "PRC-0045128",
      "commission_rate_bps": 4000,
      "completed_visits": 5,
      "gross_collections_centavos": 500000,
      "commission_centavos": 200000
    }
  ],
  "totals": {
    "completed_visits": 8,
    "gross_collections_centavos": 850000,
    "commission_centavos": 305000,
    "unassigned_collections_centavos": 0
  }
}
```

### 66. `GET /api/v1/reports/my-commissions`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context + **Active Practitioner roles ONLY** (`owner`, `associate_dentist`, `hygienist`; `receptionist` and `patient` receive `403 Forbidden`)
- **Query Params**: `from`, `to` (`YYYY-MM-DD`, default current UTC month)
- **Behavior**: Returns strictly `auth()->id()`'s own practitioner commission summary and completed appointments list for the period — never exposing any other practitioner's rates or payouts.
- **Response (`200 OK`)**: `{ "period": { "from", "to" }, "practitioner": { ... }, "completed_appointments": [...] }`
