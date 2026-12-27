# Architecture & Feature Recommendation Report
**Domain / Module Evaluated:** `Full-Stack Platform — NgitiTap Multi-Tenant Dental PMS (backend/app/Http/Controllers/Api/V1/, backend/app/Models/, backend/database/, frontend/src/features/, frontend/src/lib/)`

---

## High-Leverage Feature Proposals

### Impact vs. Effort Matrix

| Rank | Feature Proposal | Impact | Effort | Complexity | Primary Domain Gap Addressed |
| :---: | :--- | :---: | :---: | :---: | :--- |
| **1** | **Clinic Procedure & Fee Catalog + Treatment Plan → Invoice Bridge** | High | Low | `S` | Eliminates manual re-entry between clinical plans, landing pages, and BIR billing; enables deterministic dentist attribution |
| **2** | **Event-Driven Notification & Automated Recall Lifecycle Engine** | High | Low–Med | `S` | Wires `InAppNotification` (4 unused categories), online booking `pending_approval`, and auto-24h / 6-month recall scheduling |
| **3** | **RA 10173 Compliance Audit Trail Viewer, Activity Feed & DPO Export** | High | Low | `S` | Surfaces 73 existing `audit_logs` write-points into a filterable compliance console & CSV/PDF export for clinic owners |
| **4** | **Complete Billing & HMO Lifecycle State Machines (Draft Edit, Refunds/Credit Notes, Auto-HMO Ledger Posting)** | High | Medium | `M` | Closes missing invoice draft edits, payment reversals/credit notes, HMO-to-payment auto-posting, and printable BIR OR PDFs |
| **5** | **Practitioner-Attributed Revenue & Immutable Commission Payout Settlements** | High | Medium | `M` | Replaces fragile `LATERAL` appointment-guessing SQL in `ReportsController` with explicit practitioner line attribution & locked payroll snapshots |
| **6** | **Real-Time Slot Availability Engine, Clinic Timezone (`Asia/Manila`) & Recurring Ortho Series** | High | Medium | `M` | Enforces `availability_json` during booking, replaces hardcoded portal slots, fixes UTC/PHT date-boundary bugs, and adds braces recurrence |
| **7** | **Walk-In Patient Chart Claiming & Duplicate Prevention Flow** | Medium–High | Low–Med | `S` | Bridges walk-in (`user_id = null`) charts to self-registered portal accounts without duplicating patient records |
| **8** | **Production Philippine SMS Gateway Adapter, Delivery Webhooks & Patient Reply Confirmation** | High | Medium | `M` | Upgrades `LogSmsTransport` to config-driven PH SMS providers (Semaphore/PhilSMS/Twilio) with signed delivery & 2-way `YES/CANCEL` webhooks |
| **9** | **Infection Control Spore-Fail Quarantine & Sterilization Instrument Traceability** | Medium | Medium | `M` | Turns `sterilization_logs` from a passive table into an active safety workflow on `spore_test_result = 'fail'` |

---

### Feature 1: Clinic Procedure & Fee Catalog + Treatment Plan → Invoice Bridge
**Impact vs. Effort:** `High Impact / Low Effort`

- **Value Proposition:** Today, clinics maintain unstructured service descriptions in `clinic_landing_configs.services_json` (without prices or CDT/procedure codes) and must manually re-type procedure names and peso amounts separately into Treatment Plans ([TreatmentPlanController.php](backend/app/Http/Controllers/Api/V1/TreatmentPlanController.php)) and Invoices ([BillingController.php](backend/app/Http/Controllers/Api/V1/BillingController.php)). A unified Clinic Fee Catalog paired with one-click "Bill Completed Items" bridges clinical charting straight into BIR/SC-PWD invoicing, cuts front-desk checkout time by >60%, and prevents pricing discrepancies.
- **Domain Fit:** `treatment_items` already tracks `procedure_code`, `description`, `estimated_cost_centavos`, `tooth_fdi`, and `status`, while `invoice_items` tracks `description`, `quantity`, `unit_price_centavos`, and `line_total_centavos` — yet zero relational link exists between them.
- **System Blueprint:**
  - **Data Layer:**
    - New migration creating `clinic_procedures` (`id` UUID, `clinic_id` UUID indexed + `ENABLE/FORCE ROW LEVEL SECURITY` + `BelongsToClinic`, `code` varchar(32), `name`, `category`, `default_price_centavos` BIGINT, `default_duration_minutes` SMALLINT, `is_vat_exempt_eligible` boolean, `is_public_on_landing` boolean, `is_active` boolean, `deleted_at` SoftDeletes).
    - Migration adding nullable FKs `treatment_plan_id` on `invoices` and `treatment_item_id`, `procedure_id`, `dentist_user_id` on `invoice_items` (plus `billed_invoice_item_id` or `billed_at` on `treatment_items` to prevent double-billing).
  - **Logic / Services:**
    - `App\Services\Billing\CreateInvoiceFromTreatmentPlanAction`: Validates selected `treatment_items` belong to the active clinic/patient and are unbilled, snapshots prices into `PhilippineBillingCalculator`, creates `Invoice` + `InvoiceItem` rows atomically, marks `treatment_items.billed_at`, and appends `audit_logs` (`invoice.created_from_treatment_plan`).
    - Update `ClinicLandingController::show()` to optionally project `is_public_on_landing = true` procedures with fallback to `services_json`.
  - **API / UI Surfaces:**
    - `GET/POST /api/v1/clinic/procedures`, `PATCH/DELETE /api/v1/clinic/procedures/{id}` (owner write, staff read).
    - `POST /api/v1/patients/{patientId}/treatment-plans/{planId}/create-invoice` (idempotent via `EnsureIdempotency`).
    - Frontend: Procedure Catalog tab inside [ClinicSettingsView.tsx](frontend/src/features/settings/ClinicSettingsView.tsx), searchable procedure combobox in [TreatmentPlansPanel.tsx](frontend/src/features/clinical/TreatmentPlansPanel.tsx) & [BillingLedgerView.tsx](frontend/src/features/billing/BillingLedgerView.tsx), and a **"Convert Completed Items to Invoice"** button on approved treatment plans.
- **Implementation Complexity:** `S`

---

### Feature 2: Event-Driven Notification & Automated Recall Lifecycle Engine
**Impact vs. Effort:** `High Impact / Low Effort`

- **Value Proposition:** The `in_app_notifications` table defines 5 categories (`appointment`, `care_rx`, `consent`, `queue`, `system`), yet across the entire backend `InAppNotification::query()->create` is invoked in **only one place** ([CarePacketController.php#L153](backend/app/Http/Controllers/Api/V1/CarePacketController.php#L153)). Meanwhile, [PatientPortalController.php#L238](backend/app/Http/Controllers/Api/V1/PatientPortalController.php#L238) hardcodes self-booked visits to `STATUS_SCHEDULED`, completely bypassing the `pending_approval` approval queue built in [AppointmentController.php#L559-L691](backend/app/Http/Controllers/Api/V1/AppointmentController.php#L559-L691) and [ScheduleQueueView.tsx#L259](frontend/src/features/schedule/ScheduleQueueView.tsx#L259). Completing a visit also fails to auto-schedule a 24h confirmation or 6-month prophylaxis recall reminder.
- **Domain Fit:** `in_app_notifications`, `reminders`, `SendPatientReminderJob`, and `NotificationsBell.tsx` already exist — they simply lack the domain event wiring connecting operational triggers to notifications and reminder generation.
- **System Blueprint:**
  - **Data Layer:**
    - Add clinic workflow preferences to `clinics` (or a `clinic_workflow_settings` JSONB column): `require_online_booking_approval` (boolean, default `true`), `auto_schedule_24h_reminder` (boolean, default `true`), `auto_schedule_6m_recall` (boolean, default `true`), `default_reminder_channel` (`sms|email`).
  - **Logic / Services:**
    - Introduce Laravel Domain Events & Queued Listeners (`ShouldQueueAfterCommit`, passing scalar IDs + re-establishing `TenantContext::runInTransaction`):
      - `AppointmentBookedOnline` → notifies active `owner` & `receptionist` staff (`category: appointment`).
      - `AppointmentApproved` / `AppointmentDeclined` → notifies patient (`category: appointment`) and, on approval, auto-creates a `pending` `appointment_24h` `Reminder` (if `scheduled_start > now() + 24h`).
      - `AppointmentStatusChanged` → when `checked_in`, notifies assigned `dentist_user_id` (`category: queue`); when `completed`, optionally queues a `recall_6m` reminder; when `cancelled`, auto-cancels linked `pending` `appointment_24h` reminders.
      - `InventoryLowStockDetected` / `LabCaseOverdueDetected` / `SterilizationSporeFailed` → notifies `owner` (`category: system`).
    - Update `PatientPortalController::storeAppointment()` to respect `clinic.require_online_booking_approval` (`STATUS_PENDING_APPROVAL` vs `STATUS_SCHEDULED`).
  - **API / UI Surfaces:**
    - Extend `GET/PATCH /api/v1/clinic/settings` with workflow automation toggles.
    - Add `refetchInterval: 30_000` (when tab is visible) and click-to-navigate deep links (`action_url` column on `in_app_notifications`) in [NotificationsBell.tsx](frontend/src/features/workspace/NotificationsBell.tsx).
- **Implementation Complexity:** `S`

---

### Feature 3: RA 10173 Compliance Audit Trail Viewer, Activity Feed & DPO Export
**Impact vs. Effort:** `High Impact / Low Effort`

- **Value Proposition:** NgitiTap diligently writes immutable, trigger-protected rows to `audit_logs` across **73 call sites in 22 backend files**, yet clinic owners and Data Protection Officers (DPOs) have **no endpoint or screen** to search, filter, or export audit trails (only the latest 8 rows appear in [DashboardOverviewController.php#L208-L221](backend/app/Http/Controllers/Api/V1/DashboardOverviewController.php#L208-L221)). Under Philippine RA 10173 (NPC audit readiness) and clinic theft/fraud deterrence (tracking voided invoices, stock adjustments, and clinical file views), a dedicated Audit Log Explorer is a flagship compliance selling point with minimal backend lift.
- **Domain Fit:** `audit_logs` already stores `clinic_id` (RLS-enforced), `actor_user_id`, `action`, `auditable_type`, `auditable_id`, `metadata_json`, `ip_address`, and `created_at` with composite indexes on `(clinic_id, action)` and `(clinic_id, created_at)`.
- **System Blueprint:**
  - **Data Layer:**
    - Add composite index `(clinic_id, actor_user_id, created_at DESC)` and `(clinic_id, auditable_type, auditable_id)` on `audit_logs` for per-patient and per-staff compliance lookups. No schema mutations to the append-only trigger.
  - **Logic / Services:**
    - `AuditLogPolicy` (`owner` only for clinic-wide trail; clinical staff may view patient-specific timeline excluding other staff's auth metadata).
    - Streaming CSV export action (`StreamedResponse`) with RA 10173 metadata sanitization and self-auditing (`audit_log.exported`).
  - **API / UI Surfaces:**
    - `GET /api/v1/audit-logs?action=&actor_user_id=&auditable_type=&auditable_id=&from=&to=&q=&page=` (owner-only, cursor/paginated).
    - `GET /api/v1/audit-logs/export` (owner-only CSV download).
    - Frontend: New **"Audit Trail & Compliance"** sub-tab under [ClinicSettingsView.tsx](frontend/src/features/settings/ClinicSettingsView.tsx) and a **"Chart Activity Timeline"** drawer on each patient chart in [PatientDirectoryView.tsx](frontend/src/features/patients/PatientDirectoryView.tsx).
- **Implementation Complexity:** `S`

---

### Feature 4: Complete Billing & HMO Lifecycle State Machines (Draft Edit, Refunds/Credit Notes, Auto-HMO Ledger Posting & BIR OR PDFs)
**Impact vs. Effort:** `High Impact / Medium Effort`

- **Value Proposition:** Critical financial lifecycle gaps exist in [BillingController.php](backend/app/Http/Controllers/Api/V1/BillingController.php) and [HmoClaimController.php](backend/app/Http/Controllers/Api/V1/HmoClaimController.php):
  1. **Stuck `draft` invoices:** You can create an invoice with `status = 'draft'`, but there is no `PATCH /api/v1/invoices/{id}` to edit items/discounts and no `POST /api/v1/invoices/{id}/issue` to issue it.
  2. **No refund / payment reversal / credit note:** Voiding a partially paid or paid invoice leaves orphaned `payments` rows without a formal refund/reversal ledger entry, and cashiers cannot reverse a miskeyed GCash/cash payment without voiding the entire invoice.
  3. **Disconnected HMO settlements:** Marking an `HmoClaim` as `paid` in [HmoClaimController.php#L188-L255](backend/app/Http/Controllers/Api/V1/HmoClaimController.php#L188-L255) neither enforces a valid state machine (e.g., `paid` can be reverted to `draft`) nor posts a corresponding `method = 'hmo'` `Payment` to the linked `Invoice`, causing Accounts Receivable and HMO trackers to drift out of sync.
  4. **No sealed BIR Official Receipt PDF:** [BillingLedgerView.tsx#L1422](frontend/src/features/billing/BillingLedgerView.tsx#L1422) relies on raw `window.print()`, whereas NgitiTap already has a pure-PHP deterministic PDF engine ([SealedConsentPdfService.php](backend/app/Services/SealedConsentPdfService.php)).
- **Domain Fit:** Directly hardens NgitiTap's Philippine BIR/SC-PWD billing differentiator and prevents accounting reconciliation bugs.
- **System Blueprint:**
  - **Data Layer:**
    - Add `reversed_at`, `reversal_reason`, `reversed_by_user_id`, `hmo_claim_id` (nullable FK), and `entry_type` (`payment | refund | reversal`) to `payments` (preserving append-only accounting history — never hard-delete payments).
    - Add `credit_notes` table (`id`, `clinic_id` RLS, `invoice_id`, `credit_note_number`, `amount_centavos`, `reason`, `issued_by_user_id`, `issued_at`) + `or_pdf_file_id` on `invoices`.
    - Add `clinic_sequences` table (`clinic_id`, `sequence_key` e.g. `invoice:2026` / `or:2026`, `current_value` BIGINT) with RLS to replace racy `COUNT(*) + 1` numbering in [BillingController.php#L501-L525](backend/app/Http/Controllers/Api/V1/BillingController.php#L501-L525).
  - **Logic / Services:**
    - Enforce `HmoClaim::ALLOWED_TRANSITIONS` (`draft -> submitted -> approved|denied`, `approved -> paid`, `denied -> submitted`) and validate `approved_amount_centavos <= claim_amount_centavos`. On transition to `paid` with a linked `invoice_id`, atomically create a `Payment` (`method = 'hmo'`, `reference_number = loa_number`) and recalculate invoice status.
    - Add `BillingDocumentPdfService` (extending the pure-PHP PDF builder pattern from `SealedConsentPdfService`) to render BIR-compliant Official Receipts & Billing Statements (showing VATable Sales, VAT-Exempt Sales, 12% VAT, Less 20% SC/PWD, OSCA/PWD ID) stored privately in S3 and served via 5-minute signed URLs.
    - Add `PATCH /api/v1/invoices/{id}` (draft-only), `POST /api/v1/invoices/{id}/issue`, and `POST /api/v1/invoices/{id}/payments/{paymentId}/reverse` (owner-only with mandatory reason + `audit_logs`).
  - **API / UI Surfaces:**
    - Above endpoints (all write routes wrapped in `EnsureIdempotency`).
    - Frontend: Draft editing modal, "Reverse / Refund Payment" owner dialog, "Download BIR OR PDF" button in [BillingLedgerView.tsx](frontend/src/features/billing/BillingLedgerView.tsx), and one-click "Settle HMO Claim & Apply to Invoice" workflow in [ReportsCommissionsView.tsx](frontend/src/features/reports/ReportsCommissionsView.tsx).
- **Implementation Complexity:** `M`

---

### Feature 5: Practitioner-Attributed Revenue & Immutable Commission Payout Settlements
**Impact vs. Effort:** `High Impact / Medium Effort`

- **Value Proposition:** Currently, [ReportsController.php#L536-L582](backend/app/Http/Controllers/Api/V1/ReportsController.php#L536-L582) guesses which dentist earns commission on a payment using a complex `LEFT JOIN LATERAL` heuristic that picks the patient's "nearest completed appointment." In multi-dentist clinics (e.g., an associate performs an extraction and an orthodontist performs a braces adjustment for the same patient), 100% of collections are misattributed to a single practitioner. Furthermore, changing `clinic_memberships.commission_rate_bps` retroactively mutates all historical commission reports because there is no payout settlement lock.
- **Domain Fit:** `clinic_memberships.commission_rate_bps`, `ReportsController::commissions()`, and `DentistCommissionsSubView.tsx` already anchor associate compensation — explicit attribution and immutable payout statements make payroll legally defensible.
- **System Blueprint:**
  - **Data Layer:**
    - Add nullable `dentist_user_id` on `invoices` (default practitioner) and `invoice_items` (line-level practitioner override for multi-provider visits), plus `appointment_id` on `invoices`.
    - New `commission_payouts` table (`id`, `clinic_id` RLS, `dentist_user_id`, `period_start`, `period_end`, `commission_rate_bps_snapshot`, `gross_collections_centavos`, `lab_fee_deduction_centavos`, `commission_centavos`, `status` [`draft | finalized | paid`], `paid_at`, `payment_reference`, `finalized_by_user_id`, `deleted_at` SoftDeletes) and `commission_payout_lines` (immutable snapshot linking `payment_id`/`invoice_item_id`).
  - **Logic / Services:**
    - Update `ReportsController::computeCommissions()` to prioritize explicit `invoice_items.dentist_user_id` / `invoices.dentist_user_id` first, falling back to the legacy appointment heuristic only for historical unattributed invoices.
    - Optional clinic setting: deduct associated `lab_cases.lab_fee_centavos` before applying `commission_rate_bps` (standard Philippine associate-dentist contract term).
    - `CommissionSettlementService`: locks a pay period into a finalized `commission_payouts` record, notifies the associate dentist via `InAppNotification`, and logs `commission_payout.finalized`.
  - **API / UI Surfaces:**
    - `GET/POST /api/v1/reports/commission-payouts`, `POST /api/v1/reports/commission-payouts/{id}/finalize`, `POST /api/v1/reports/commission-payouts/{id}/mark-paid`.
    - Frontend: Practitioner selector per invoice/line item in [BillingLedgerView.tsx](frontend/src/features/billing/BillingLedgerView.tsx), "Finalize & Pay Period" workflow in [ReportsCommissionsView.tsx](frontend/src/features/reports/ReportsCommissionsView.tsx), and downloadable payout statements in [DentistCommissionsSubView.tsx](frontend/src/features/dentist/DentistCommissionsSubView.tsx).
- **Implementation Complexity:** `M`

---

### Feature 6: Real-Time Slot Availability Engine, Clinic Timezone (`Asia/Manila`) & Recurring Ortho Series
**Impact vs. Effort:** `High Impact / Medium Effort`

- **Value Proposition:** Three scheduling pain points limit daily clinic usability:
  1. **Ignored Practitioner Availability:** `clinic_memberships.availability_json` is validated and edited in the Roster UI, yet **never checked** during booking ([AppointmentController.php](backend/app/Http/Controllers/Api/V1/AppointmentController.php), [PatientPortalController.php](backend/app/Http/Controllers/Api/V1/PatientPortalController.php)). Patients in [BookVisitTab.tsx#L14-L23](frontend/src/features/patients/portal/BookVisitTab.tsx#L14-L23) pick from a hardcoded `09:00–17:00` list and blindly collide with taken slots or off-duty doctors.
  2. **UTC vs. PHT Date-Boundary Bug:** `AppointmentController::index()` ([L65-L80](backend/app/Http/Controllers/Api/V1/AppointmentController.php#L65-L80)), `DashboardOverviewController`, and `ReportsController::resolvePeriod()` filter dates in `UTC`, while `SendPatientReminderJob` formats in `Asia/Manila`. An early 7:30 AM PHT appointment (`23:30 UTC` previous day) disappears from "Today's Schedule" and shifts into the wrong daily collection report.
  3. **No Recurring Appointments:** Orthodontic braces adjustments (every 4 weeks) and multi-stage root canals require tedious one-by-one manual booking.
- **Domain Fit:** `availability_json`, `chair_assignment`, `reminders` (`braces_adjustment`), and `appointments` already exist; unifying them into a timezone-aware scheduling engine completes the clinical calendar.
- **System Blueprint:**
  - **Data Layer:**
    - Add `timezone` (`varchar(64)`, default `'Asia/Manila'`) to `clinics`.
    - Add `appointment_series_id` (nullable UUID) and `recurrence_rule` (nullable JSONB: `{ frequency: 'weekly'|'monthly', interval: 4, count: 12 }`) to `appointments`, plus a PostgreSQL `btree_gist` exclusion constraint (`EXCLUDE USING gist`) on active `(clinic_id, dentist_user_id, tstzrange(scheduled_start, scheduled_end, '[)')) WHERE status IN ('scheduled','checked_in','in_chair') AND deleted_at IS NULL` to eliminate double-booking race conditions at the DB level.
    - Optional `clinic_blocked_times` table (RLS) for holidays, lunch breaks, and doctor leaves.
  - **Logic / Services:**
    - `AvailabilitySlotService`: Computes open bookable intervals for a given `(clinic, date, dentist_user_id, duration_minutes)` in `clinic.timezone` by intersecting `availability_json` minus `clinic_blocked_times` minus active `appointments`.
    - `RecurringAppointmentService`: Atomically books N occurrences (with conflict pre-flight preview) and schedules linked `braces_adjustment` reminders.
  - **API / UI Surfaces:**
    - `GET /api/v1/appointments/available-slots?date=YYYY-MM-DD&dentist_user_id=&duration_minutes=45` (accessible to staff & authenticated patients; returns only free slot timestamps — zero PHI).
    - `POST /api/v1/appointments/series` & `DELETE /api/v1/appointments/series/{seriesId}?scope=future`.
    - Frontend: Replace `PRESET_TIME_SLOTS` in [BookVisitTab.tsx](frontend/src/features/patients/portal/BookVisitTab.tsx) with live slot chips, add clinic timezone selector in [ClinicProfilePanel.tsx](frontend/src/features/settings/ClinicProfilePanel.tsx), and add "Repeat Monthly / Every 4 Weeks" toggle in [ScheduleQueueView.tsx](frontend/src/features/schedule/ScheduleQueueView.tsx).
- **Implementation Complexity:** `M`

---

### Feature 7: Walk-In Patient Chart Claiming & Duplicate Prevention Flow
**Impact vs. Effort:** `Medium-High Impact / Low-Medium Effort`

- **Value Proposition:** Walk-in patients created by receptionists via `POST /api/v1/patients` have `user_id = null` ([PatientController.php#L131](backend/app/Http/Controllers/Api/V1/PatientController.php#L131)). If that same patient later registers via Zone 2 `/patient/signup` ([PatientRegistrationController.php](backend/app/Http/Controllers/Api/V1/PatientRegistrationController.php)), NgitiTap creates a **second, duplicate `patients` row** with empty odontogram/treatment history — fragmenting clinical continuity and violating single-chart safety (especially allergy visibility).
- **Domain Fit:** `patients.user_id` is already nullable specifically to distinguish walk-ins (`is_walk_in: true`) from portal users, and `AuthVerificationCode` already supports SMS OTP verification.
- **System Blueprint:**
  - **Data Layer:**
    - Add `patient_claim_tokens` table (RLS-enforced: `id`, `clinic_id`, `patient_id`, `token_hash`, `expires_at`, `consumed_at`, `created_by_user_id`).
    - Add partial unique index on `(clinic_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL` on `patients`.
  - **Logic / Services:**
    - Staff can generate a 7-day portal invite link / QR code for any walk-in patient (`POST /api/v1/patients/{patientId}/portal-invite`).
    - In `PatientRegistrationController::store()`, when `otp_verified === true` and a walk-in patient (`user_id IS NULL`) matches the verified `+63` phone + `birthdate` inside the clinic, link `patient.user_id = $user->id` instead of creating a duplicate chart (writing `patient.chart_claimed` to `audit_logs`).
    - Add a soft duplicate warning check (`GET /api/v1/patients/duplicates`) for staff creating walk-ins matching an existing phone or `(first_name, last_name, birthdate)`.
  - **API / UI Surfaces:**
    - `POST /api/v1/patients/{patientId}/portal-invite` (staff-only, returns signed invite URL / optionally sends via SMS/Email).
    - Frontend: **"Invite to Patient Portal"** button + QR modal on walk-in badges in [PatientDirectoryView.tsx](frontend/src/features/patients/PatientDirectoryView.tsx), and claim-token handling inside locked Zone 2 [PatientSignupFlow.tsx](frontend/src/features/system-auth/PatientSignupFlow.tsx) (still strictly enforcing RA 10173 consent).
- **Implementation Complexity:** `S`

---

### Feature 8: Production Philippine SMS Gateway Adapter, Delivery Webhooks & Patient Reply Confirmation
**Impact vs. Effort:** `High Impact / Medium Effort`

- **Value Proposition:** [AppServiceProvider.php#L21](backend/app/Providers/AppServiceProvider.php#L21) hardcodes `SmsTransportInterface` to [LogSmsTransport.php](backend/app/Services/Sms/LogSmsTransport.php). Going live in the Philippines requires a real local SMS provider (e.g., **Semaphore** or **PhilSMS** for local `+63` deliverability and low per-SMS cost, with Twilio fallback), provider message ID tracking, delivery receipt webhooks, and clinic-level SMS quota metering to prevent runaway billing.
- **Domain Fit:** `SmsTransportInterface`, `SendPatientReminderJob`, and `AuthVerificationController` already depend on the transport contract; adding concrete drivers and webhook reconciliation makes OTP and recall reminders production-ready.
- **System Blueprint:**
  - **Data Layer:**
    - Add `provider_name`, `provider_message_id`, `delivery_status` (`queued | sent | delivered | undelivered`), `delivered_at`, and `segments_count` to `reminders`.
    - Add `sms_credits_remaining` / monthly `sms_usage_count` tracking on `clinics` (or `clinic_sms_ledgers` RLS table) to enforce plan quotas.
  - **Logic / Services:**
    - Config-driven driver binding in `AppServiceProvider` (`config('services.sms.driver')`: `log | semaphore | twilio`) implementing `SmsTransportInterface` returning a `SmsDeliveryResult` DTO (`providerMessageId`, `segments`).
    - Signed webhook endpoint (`POST /api/v1/webhooks/sms/{provider}`) verifying HMAC/shared secret, locating the reminder via an indexed `provider_message_id` lookup, and updating delivery state inside `TenantContext::runInTransaction`.
    - Support optional inbound patient reply webhooks (`CONFIRM` / `CANCEL`) to update `appointments` and create staff `InAppNotification`.
  - **API / UI Surfaces:**
    - `POST /api/v1/webhooks/sms/{provider}` (public, signature-verified, rate-limited).
    - Frontend: Delivery receipt badges (`Sent` vs `Delivered` vs `Undelivered`) and remaining SMS credit pill in [RemindersQueueView.tsx](frontend/src/features/reminders/RemindersQueueView.tsx).
- **Implementation Complexity:** `M`

---

### Feature 9: Infection Control Spore-Fail Quarantine & Instrument Batch Traceability
**Impact vs. Effort:** `Medium Impact / Medium Effort`

- **Value Proposition:** [SterilizationLogController.php](backend/app/Http/Controllers/Api/V1/SterilizationLogController.php) records autoclave cycles and `spore_test_result` (`pass | fail | pending`), but logging a `fail` biological indicator triggers zero operational safeguards — staff aren't alerted, the autoclave unit isn't flagged out-of-service, and there is no way to trace which surgical/implant appointments used cassettes from that cycle (required for DOH / PDA infection-control audits).
- **Domain Fit:** Naturally extends `sterilization_logs` and `appointments` with minimal schema overhead while elevating clinical safety compliance.
- **System Blueprint:**
  - **Data Layer:**
    - Add `quarantined_at`, `corrective_action_notes`, `retest_log_id` (self-FK) to `sterilization_logs`.
    - Optional `appointment_sterilization_loads` pivot table (RLS: `clinic_id`, `appointment_id`, `sterilization_log_id`, `pack_label`) for high-risk surgical/endo procedures.
  - **Logic / Services:**
    - When `spore_test_result` is set to `fail`, emit `SterilizationSporeTestFailed` event → immediately create high-priority `InAppNotification` for all active `owner` & clinical staff, flag the autoclave unit as quarantined until a subsequent `pass` cycle is logged, and expose affected appointments for patient recall review.
  - **API / UI Surfaces:**
    - `POST /api/v1/sterilization-logs/{logId}/resolve-failure` (links corrective action + passing re-test cycle).
    - Frontend: Prominent red quarantine banner in [InventoryLabView.tsx](frontend/src/features/inventory/InventoryLabView.tsx) and [OperationsOverviewView.tsx](frontend/src/features/overview/OperationsOverviewView.tsx) when an unresolved `fail` spore test exists.
- **Implementation Complexity:** `M`

---

## Architectural Refactoring & DX Upgrades

### 1. Backend Architecture, Tenancy & Concurrency

- **Area:** [SetTenantContext.php](backend/app/Http/Middleware/SetTenantContext.php) & [PatientFileController.php#L136](backend/app/Http/Controllers/Api/V1/PatientFileController.php#L136)
- **Current Friction:** `SetTenantContext` wraps **every** tenant HTTP request in a single `DB::transaction(...)` with `set_config('app.current_clinic_id', ?, true)`. While safe for RLS isolation, this holds a PostgreSQL write-capable transaction open across slow external network I/O — notably 15 MB S3/MinIO uploads in `PatientFileController::store()` (`Storage::disk('s3')->putFileAs(...)` happens *inside* the transaction, unlike `SealedConsentPdfService` which correctly defers uploads via `DB::afterCommit`) and synchronous SMS/email calls in `AuthVerificationController`. Under concurrency, open transactions exhaust the PostgreSQL connection pool and block `VACUUM`.
- **Recommended Evolution:**
  - Move `Storage::disk('s3')->putFileAs(...)` in `PatientFileController::store()` and `SmsTransportInterface::send(...)` in `AuthVerificationController` out of the open DB transaction (e.g., use `DB::afterCommit()` or upload to a staging S3 key before entering the DB write transaction, cleaning up on failure).
  - Add a `readOnly` transaction option (`SET TRANSACTION READ ONLY`) in `TenantContext::runInTransaction()` for `GET` routes, enabling read-replica routing and lower lock overhead while keeping `is_local = true` transaction-scoped RLS intact.

---

- **Area:** [SendPatientReminderJob.php#L32-L167](backend/app/Jobs/SendPatientReminderJob.php#L32-L167)
- **Current Friction:** Two subtle production bugs exist in the sole background job:
  1. `catch (Throwable $e)` calls `$this->recordFailure(...)` and **swallows the exception without rethrowing**, rendering `public int $tries = 3; public array $backoff = [30, 120, 300];` completely dead code — any transient SMTP or SMS 5xx error permanently marks the reminder `failed` on attempt #1.
  2. External `Mail::to()->send()` and `$smsTransport->send()` execute **inside** `TenantContext::runInTransaction()` while holding a `SELECT ... FOR UPDATE` row lock on `reminders`.
- **Recommended Evolution:**
  - Split `handle()` into three short phases: (1) short RLS transaction to load & lock/claim the reminder as `sending` and extract scalar recipient/message data; (2) perform external SMTP/SMS I/O **outside** any DB transaction; (3) short RLS transaction to mark `sent` (or `failed` on permanent `4xx`/missing-contact errors).
  - Differentiate permanent domain exceptions (e.g., `MissingRecipientContactException` → immediate `failed`, no retry) from transient transport exceptions (rethrow so Laravel Queue honors `$tries = 3` and `$backoff`, implementing a `failed(Throwable $e)` hook to persist final `status = 'failed'` after all retries exhaust).

---

- **Area:** [BillingController.php#L501-L525](backend/app/Http/Controllers/Api/V1/BillingController.php#L501-L525) & [routes/api.php](backend/routes/api.php)
- **Current Friction:**
  1. `generateInvoiceNumber()` and `generateOfficialReceiptNumber()` compute `COUNT(*) + 1` in a `do..while` loop without clinic-level serialization (`issueOfficialReceipt` locks only the single invoice row, not the clinic sequence). Concurrent checkouts at a busy front desk can collide on `invoices_clinic_or_number_unique` and throw HTTP `500`.
  2. `EnsureIdempotency` middleware ([EnsureIdempotency.php](backend/app/Http/Middleware/EnsureIdempotency.php)) is only mounted on 4 routes (`POST /patients`, `POST /appointments`, `PATCH /appointments/{id}/status`, `POST /patients/{id}/odontogram`), leaving high-risk financial & inventory mutations (`POST /invoices`, `POST /invoices/{id}/payments`, `POST /invoices/{id}/official-receipt`, `POST /inventory/{id}/adjust`) unprotected against double-clicks or flaky clinic Wi-Fi retries.
- **Recommended Evolution:**
  - Replace `COUNT(*) + 1` loops with an atomic `INSERT ... ON CONFLICT (clinic_id, sequence_key) DO UPDATE SET current_value = clinic_sequences.current_value + 1 RETURNING current_value` table (`clinic_sequences` with RLS) or `pg_advisory_xact_lock(hashtext(clinic_id || ':or'))`.
  - Mount the existing `idempotent` middleware on all financial, inventory adjustment, treatment-plan, clinical-note, and care-packet `POST` routes.

---

- **Area:** [ClinicSettingsController.php#L161](backend/app/Http/Controllers/Api/V1/ClinicSettingsController.php#L161), [ClinicLandingController.php#L78](backend/app/Http/Controllers/Api/V1/ClinicLandingController.php#L78), & [ClinicStaffController.php#L495](backend/app/Http/Controllers/Api/V1/ClinicStaffController.php#L495)
- **Current Friction:** Clinic logos and staff avatars are written to the local filesystem (`Storage::disk('public')`), whereas clinical files live in S3/MinIO (`Storage::disk('s3')`). Storing user-uploaded assets on local container disk breaks horizontal scaling (load-balanced API replicas cannot read each other's uploads) and causes asset loss on ephemeral container redeploys.
- **Recommended Evolution:**
  - Introduce a dedicated `s3_public` (or CDN-fronted R2/MinIO bucket) disk in [config/filesystems.php](backend/config/filesystems.php) for non-PHI public branding assets (`clinic-logos/{clinic_id}/...`, `avatars/{clinic_id}/...`), keeping PHI strictly isolated on the private `s3` (`ngititap-private`) disk.

---

- **Area:** [config/sanctum.php#L50](backend/config/sanctum.php#L50) & [AuthController.php](backend/app/Http/Controllers/Api/V1/AuthController.php)
- **Current Friction:** Sanctum token `'expiration'` is set to `null` (tokens live forever until manual logout), `AuthController::login()` writes zero audit events for successful/failed logins, and `ClinicStaffController::invite()` returns plaintext `temporary_password` in the HTTP response without forcing password rotation on first login.
- **Recommended Evolution:**
  - Set configurable `SANCTUM_TOKEN_EXPIRATION` (e.g., `720` minutes / 12-hour clinic shift) with a sliding refresh or re-auth flow, add `must_change_password` flag for invited staff (or email signed invite links instead of returning plaintext passwords), and record authentication audit events for staff sign-ins and revocations.

---

### 2. Backend DX, Boilerplate Reduction & API Standardization

- **Area:** `backend/app/Http/Controllers/Api/V1/*Controller.php` (24 controllers, 10,271 LOC total)
- **Current Friction:** Massive cross-cutting boilerplate is copy-pasted across controllers:
  1. **Duplicated RBAC checks:** **10 controllers** (`BillingController`, `AppointmentController`, `PatientController`, `InventoryController`, `LabCaseController`, `ReminderController`, `SterilizationLogController`, `HmoClaimController`, `ConsentIntakeController`, `CarePacketController`) repeat private `hasRole()` / `hasStaffRole()` / `hasClinicalRole()` methods that execute a fresh `SELECT EXISTS(...) FROM clinic_memberships` query on every request, while only **4 of 25 models** have Laravel Policies (`backend/app/Policies/`).
  2. **27 inline `serialize*()` methods & zero `JsonResource` classes:** Every controller manually maps models to associative arrays, with [PatientPortalController.php](backend/app/Http/Controllers/Api/V1/PatientPortalController.php) (928 LOC) duplicating 6 serializers (`serializePatient`, `serializeAppointment`, `serializeTreatmentPlan`, `serializeOdontogramEntry`, `serializeFile`, `serializeConsent`) already defined in other controllers.
  3. **73 inline `AuditLog::query()->create(...)` blocks** and **5 inline `$request->validate(...)` calls** bypassing Form Requests (`AppointmentController::decline`, `ReminderController::dispatchPending`, `ClinicStaffController::uploadAvatar`, `OdontogramController::storeSnapshot`, `ClinicSettingsController::uploadLogo`).
  4. **Inconsistent JSON response envelopes:** Single-entity responses use 10 different top-level keys (`patient`, `invoice`, `appointment`, `lab_case`, `item`, `log`, `claim`, `treatment_plan`, `clinical_note`, `care_packet`), while list endpoints mix paginated (`meta.pagination`) and unpaginated (`limit(250)` in `AppointmentController::index`) shapes.
- **Recommended Evolution:**
  - **Request-Scoped Membership Caching + Route Role Middleware:** Resolve the authenticated user's active `ClinicMembership` once per request in a `RequireClinicRole` middleware (`middleware('clinic.role:staff')`, `clinic.role:clinical`, `clinic.role:owner`) and store it on `TenantContext` (cutting 1–3 redundant membership queries per request and eliminating 10 duplicated `hasRole()` implementations). Complete Laravel Policy coverage for all tenant models.
  - **Extract `App\Http\Resources\Api\V1\*Resource` Classes & `AuditLogger` Service:** Replace the 27 inline `serialize*()` methods with typed Laravel API Resources (eliminating drift between staff and patient portal payloads) and extract `AuditLogger::record(string $action, Model $auditable, array $metadata = [])` that automatically reads `TenantContext::clinicId()`, `auth()->id()`, and `request()->ip()`.
  - **OpenAPI 3.1 Auto-Generation + TypeScript Contract Codegen:** Add **Dedoc Scramble** (`dedoc/scramble`) to auto-generate an OpenAPI 3.1 spec from Form Requests and `JsonResource` return types, then generate `frontend/src/types/api.generated.ts` via `openapi-typescript` in CI. This eliminates manual drift between `docs/API_CONTRACTS.md`, PHP controllers, and the 805-line hand-maintained [frontend/src/types/api.ts](frontend/src/types/api.ts).
  - **Standardize API v2 Envelope Convention:** Document and adopt a unified `{ data, meta, message }` envelope for all new endpoints (preserving v1 backwards compatibility) and extract a shared `HasTenantRlsMigration` helper for PostgreSQL migrations so new tables never copy-paste the 12-line RLS SQL block.

---

- **Area:** [backend/database/factories/](backend/database/factories/), [DatabaseSeeder.php](backend/database/seeders/DatabaseSeeder.php) (1,054 LOC), & `backend/tests/Feature/`
- **Current Friction:** Only **1 model factory** ([UserFactory.php](backend/database/factories/UserFactory.php)) exists for **25 Eloquent models**. As a result, **16 of 19 Feature test classes** (e.g., [BillingLedgerTest.php#L20-L32](backend/tests/Feature/BillingLedgerTest.php#L20-L32)) copy-paste a fragile hardcoded `TRUNCATE TABLE ...` list (easy to miss new tables!) and re-execute the monolithic 1,054-line `DatabaseSeeder` on every single test method. Tests also couple tightly to seeded fixture names (e.g., `"Clarissa"`, `"Mateo Villanueva has email = null in DatabaseSeeder"`). Additionally, [.github/workflows/ci.yml](.github/workflows/ci.yml) runs Pint and PHPUnit but has **no static analysis** (PHPStan / Larastan).
- **Recommended Evolution:**
  - Create tenant-aware Laravel Model Factories (`ClinicFactory`, `PatientFactory`, `AppointmentFactory`, `InvoiceFactory`, `TreatmentPlanFactory`, `LabCaseFactory`, `InventoryItemFactory`, `ReminderFactory`, `HmoClaimFactory`) with fluent states (`->forClinic($clinic)`, `->seniorCitizen()`, `->walkIn()`, `->withAllergies([...])`).
  - Extract a shared `InteractsWithTenants` test trait in [backend/tests/TestCase.php](backend/tests/TestCase.php) providing `actingAsClinicRole(Clinic $clinic, string $role)` and dynamic PostgreSQL table truncation (querying `pg_tables` on `pgsql_migrations` so new migrations never break test cleanup) — slashing test suite runtime and decoupling unit/feature tests from `DatabaseSeeder`.
  - Add `FakeSmsTransport` test double in `tests/Fakes/` and add **Larastan (`larastan/larastan`, Level 6+)** to [.github/workflows/ci.yml](.github/workflows/ci.yml).

---

### 3. Frontend Architecture, Offline Sync Reliability & Component Modularity

- **Area:** [frontend/src/lib/sync.ts](frontend/src/lib/sync.ts) (858 LOC) & [frontend/src/lib/dexie.ts](frontend/src/lib/dexie.ts)
- **Current Friction:**
  1. **Broken Offline Foreign-Key Chaining:** If staff create a walk-in patient offline (`localPatientId = 'offline-patient-<uuid>'`) and then book an appointment or record an odontogram entry for that same patient while still offline, `runFlushOutbox()` ([sync.ts#L540-L553](frontend/src/lib/sync.ts#L540-L553)) discards the server-returned real UUID (`await apiRequest<unknown>(...)`), causing every dependent queued mutation to permanently fail with HTTP `422`.
  2. **No Dead-Letter Conflict Resolution UI:** When an offline mutation fails with `409`/`422` (e.g., another staff member booked the same chair while offline), the user only sees an error count with a "Sync Now" button that replays the exact same failing payload — there is no drawer to inspect, edit, or discard failed outbox items.
  3. **Incomplete Query Invalidation & Coverage:** `runFlushOutbox()` invalidates `patients`, `appointments`, and `odontogram` queries on sync, but omits `['clinic', clinicSlug, 'overview']` (leaving Operations KPIs stale), and offline queuing does not yet cover `clinical-notes` or chairside consents.
- **Recommended Evolution:**
  - Persist a `localIdMap` table in `NgitiTapClinicDb` (`localId -> serverId`) and rewrite placeholder IDs in dependent outbox `path` and `body` payloads as parent `patient.create_walkin` / `appointment.create` mutations resolve on the server.
  - Build an **Offline Sync & Conflict Resolution Drawer** accessible from the sync indicator pill in [ClinicWorkspaceShell.tsx](frontend/src/features/workspace/ClinicWorkspaceShell.tsx) showing pending/failed mutations with actions: **Retry**, **Edit Time/Payload**, or **Discard & Roll Back Local Cache**.
  - Extend Dexie outbox + `EnsureIdempotency` to cover chairside SOAP notes (`clinical_note.create`) for true offline clinical resilience.

---

- **Area:** [frontend/src/lib/api.ts](frontend/src/lib/api.ts) (970 LOC), [frontend/src/lib/auth.tsx](frontend/src/lib/auth.tsx), & Feature `*Api.ts` Modules
- **Current Friction:**
  1. API calls are split inconsistently between a 970-line monolithic `src/lib/api.ts` and 7 feature-scoped `*Api.ts` modules (`overviewApi.ts`, `reportsApi.ts`, `rosterApi.ts`, `consentsApi.ts`, `inventoryApi.ts`, `dentistApi.ts`, `notificationsApi.ts`). Every function redundantly threads `(token, clinicSlug)` arguments, and `uploadClinicLogo()` ([api.ts#L224-L258](frontend/src/lib/api.ts#L224-L258)) bypasses `apiFetchFormData` and omits `cache: 'no-store'`.
  2. **No Global `401 Unauthorized` Session Handler:** If a Sanctum token is revoked server-side (password reset or staff deactivation), components fail silently with repeated `401` errors instead of clearing session/Dexie state and redirecting to `/login`.
  3. **Ad-Hoc TanStack Query Keys:** Tenant-scoped query keys (`['clinic', clinicSlug, ...]`) are hand-written inline across 25+ views, making cross-module invalidation error-prone.
- **Recommended Evolution:**
  - Split `src/lib/api.ts` into domain-colocated modules (`patientsApi.ts`, `appointmentsApi.ts`, `billingApi.ts`, `clinicalApi.ts`, `odontogramApi.ts`, `remindersApi.ts`) sharing a single `httpClient` (`apiRequest` + `apiUpload`) that automatically injects `Authorization` & `X-Clinic-Slug`, enforces `cache: 'no-store'`, and invokes a registered `onUnauthorized` callback on HTTP `401`.
  - Introduce a centralized `clinicQueryKeys(clinicSlug)` factory (`src/lib/queryKeys.ts`) and custom TanStack Query hooks (`usePatientsQuery`, `useAppointmentsQuery`, `useClinicMutation`) that enforce tenant-keyed isolation by construction and automatically invalidate dependent keys (including `overview`).

---

- **Area:** Frontend Mega-Components ([ScheduleQueueView.tsx](frontend/src/features/schedule/ScheduleQueueView.tsx) 2,290 LOC, [ClinicWorkspaceShell.tsx](frontend/src/features/workspace/ClinicWorkspaceShell.tsx) 1,958 LOC, [ReportsCommissionsView.tsx](frontend/src/features/reports/ReportsCommissionsView.tsx) 1,853 LOC, [InventoryModals.tsx](frontend/src/features/inventory/InventoryModals.tsx) 1,778 LOC, [OdontogramChartView.tsx](frontend/src/features/odontogram/OdontogramChartView.tsx) 1,557 LOC, [TreatmentPlansPanel.tsx](frontend/src/features/clinical/TreatmentPlansPanel.tsx) 1,523 LOC, [BillingLedgerView.tsx](frontend/src/features/billing/BillingLedgerView.tsx) 1,434 LOC)
- **Current Friction:** Twelve React view files exceed 1,000 lines each, interleaving state management, modal form validation, currency/date formatting, Dexie offline fallback logic, and JSX markup in single components. `ClinicWorkspaceShell.tsx` (1,958 LOC) embeds inline Quick Walk-In Patient and Quick Appointment modals directly inside the navigation shell, forcing heavy prop-drilling (`WorkspaceModuleViewProps`) and causing broad re-renders across the workspace. Frontend unit tests also lack a shared API mocking layer (hand-mocking `vi.mock` per test file).
- **Recommended Evolution:**
  - Decompose every >800 LOC view into a thin container + focused sub-components (`*FiltersBar`, `*Table`, `*CreateModal`, `*DetailDrawer`) and move shell-level quick-action modals out of `ClinicWorkspaceShell.tsx` into lazy-loaded modal components.
  - Extract a shared `src/lib/formatters.ts` (centavos-to-PHP `formatPhpCentavos`, `Asia/Manila` PHT date/time formatting, phone masking) to eliminate duplicated formatters across `reportsApi.ts`, `dentistFormatters.ts`, `billingMath.ts`, and `NotificationsBell.tsx`.
  - Introduce **MSW (Mock Service Worker)** handlers (`frontend/src/test/msw/`) backed by the generated OpenAPI types so Vitest component tests exercise real `apiRequest` fetch logic and error states without brittle per-file module mocks.
