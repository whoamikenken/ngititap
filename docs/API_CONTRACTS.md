# API v1 Contracts

Base URL (local): `http://localhost:8000/api/v1`

## Tenant Resolution
Endpoints resolve the active clinic via:
1. Route parameter `{slug}` (for public clinic-scoped endpoints)
2. `X-Clinic-Slug` header (recommended for local dev on `localhost`)
3. Subdomain in `Host` header (e.g., `smilecare.lvh.me`, `smilecare.ngititap.localhost`)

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
      "primary": "#0F766E",
      "accent": "#14B8A6",
      "font": "plus-jakarta"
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
  6. Appends `audit_logs` record (`patient.registered`).
- **Response (`201 Created`)**: Returns Sanctum access token, `user`, `patient`, and `membership`.

### 3. `POST /api/v1/auth/login`
- **Auth**: Public (rate-limited)
- **Request Body**: `{ "email": "...", "password": "...", "device_name": "web" }`
- **Response (`200 OK`)**: Returns Sanctum bearer `token`, `user`, and list of active `memberships` (with clinic `id`, `slug`, `name`, `role`).

### 4. `POST /api/v1/auth/logout`
- **Auth**: Bearer token (`auth:sanctum`)
- **Response (`200 OK`)**: Revokes the current Sanctum token.

### 5. `PATCH /api/v1/clinic/landing-config`
- **Auth**: Bearer token (`auth:sanctum`) + Tenant Context (`X-Clinic-Slug` or subdomain) + **`owner` role only**
- **Request Body**: Validated `theme_tokens` (strict hex colors + allowlisted font), `hero_title`, `hero_subtitle`, `about_text`, `services_json`, `clinic_hours_json`, `contact_info_json`, `show_doctors_section`.
- **Effects**: Updates `clinic_landing_configs`, writes `audit_logs` (`landing_config.updated`), and invalidates `clinic:{clinic_id}:landing` cache key.
- **Response (`200 OK`)**: Returns updated landing configuration.
