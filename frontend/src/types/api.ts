export type AllowedClinicFont =
  | 'inter'
  | 'plus-jakarta'
  | 'dm-sans'
  | 'lora'
  | 'alata-instrument'

export type AllowedClinicTemplate =
  | 'classic'
  | 'family_general'
  | 'cosmetic_aesthetic'
  | 'orthodontics_implants'
  | 'pediatric_care'

export interface ThemeTokens {
  primary: string
  accent: string
  font: AllowedClinicFont
  template?: AllowedClinicTemplate
}

export type ClinicThemeTokens = ThemeTokens

export interface ClinicServiceItem {
  name: string
  description: string
  duration_minutes?: number
}

export interface ClinicHoursItem {
  day: string
  hours: string
}

export interface ClinicContactInfo {
  phone?: string
  email?: string
  address?: string
}

export interface ClinicSummary {
  id: string
  slug: string
  name: string
  default_tooth_notation: 'fdi' | 'universal' | 'palmer'
  plan_tier: 'reverse_trial' | 'free_capped' | 'solo' | 'clinic' | 'pro'
  logo_url?: string | null
}

export interface ClinicLandingPayload {
  theme_tokens: ThemeTokens
  hero_title: string
  hero_subtitle: string
  about_text: string | null
  services: ClinicServiceItem[]
  clinic_hours: ClinicHoursItem[]
  contact_info: ClinicContactInfo
  show_doctors_section: boolean
  updated_at: string | null
}

export interface ClinicLandingResponse {
  clinic: ClinicSummary
  landing: ClinicLandingPayload
}

export interface AuthUser {
  id: string
  name: string
  email: string
  phone: string | null
}

export type ClinicRole =
  | 'owner'
  | 'associate_dentist'
  | 'hygienist'
  | 'receptionist'
  | 'patient'

export interface ClinicMembershipSummary {
  membership_id: string
  clinic_id: string
  clinic_slug: string
  clinic_name: string
  role: ClinicRole
  is_active: boolean
}

export interface LoginResponse {
  token: string
  user: AuthUser
  memberships: ClinicMembershipSummary[]
}

export interface PatientRegistrationPayload {
  first_name: string
  last_name: string
  birthdate: string
  sex: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  phone: string
  email: string
  password: string
  guardian_name?: string | null
  life_threatening_allergies?: string[]
  ra_10173_privacy_consent: boolean
  consent_version?: string
  claim_token?: string
}

export interface PatientRegistrationResponse {
  message: string
  chart_claimed?: boolean
  token: string
  user: AuthUser
  clinic: {
    id: string
    slug: string
    name: string
  }
  membership: {
    id: string
    role: ClinicRole
    is_active: boolean
  }
  patient: {
    id: string
    first_name: string
    last_name: string
    phone: string
    life_threatening_allergies: string[]
  }
  consent: {
    id: string
    consent_version: string
    consented_at: string
    sealed_pdf_file_id?: string | null
  }
}

export interface ApiErrorPayload {
  message?: string
  errors?: Record<string, string[]>
}

export interface PatientConsentSummary {
  id: string
  consent_version: string
  consented_at: string | null
  sealed_pdf_file_id?: string | null
}

export interface PatientRecord {
  id: string
  clinic_id: string
  user_id: string | null
  first_name: string
  last_name: string
  birthdate: string | null
  sex: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  phone: string | null
  email: string | null
  guardian_name: string | null
  life_threatening_allergies: string[]
  medical_history_json: Record<string, unknown>
  is_walk_in: boolean
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
  consents: PatientConsentSummary[]
  /** Client-only flag for walk-in records queued offline in Dexie outbox */
  pending_sync?: boolean
}

export interface PatientListResponse {
  data: PatientRecord[]
  meta: {
    active_count: number
    patient_cap: number
    plan_tier: string
    cap_enforced: boolean
  }
}

export interface PatientDuplicateMatch {
  id: string
  first_name: string
  last_name: string
  birthdate: string | null
  phone: string | null
  email: string | null
  is_walk_in: boolean
  match_reasons: Array<'phone' | 'name_and_birthdate'>
}

export interface PatientDuplicatesResponse {
  data: PatientDuplicateMatch[]
}

export interface PatientPortalInviteResponse {
  message: string
  invite: {
    id: string
    patient_id: string
    claim_token: string
    invite_url: string
    expires_at: string
  }
}

export interface CreateWalkInPatientPayload {
  first_name: string
  last_name: string
  birthdate: string
  sex: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  phone?: string | null
  email?: string | null
  guardian_name?: string | null
  life_threatening_allergies?: string[]
  medical_history_json?: Record<string, unknown>
}

export interface UpdatePatientPayload {
  first_name?: string
  last_name?: string
  birthdate?: string
  sex?: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  phone?: string
  email?: string | null
  guardian_name?: string | null
  life_threatening_allergies?: string[]
  medical_history_json?: Record<string, unknown>
}

export type AppointmentStatus =
  | 'pending_approval'
  | 'scheduled'
  | 'checked_in'
  | 'in_chair'
  | 'completed'
  | 'cancelled'
  | 'no_show'

export type AppointmentVisitType = 'appointment' | 'walk_in'

export interface AppointmentPatientSummary {
  id: string
  first_name: string
  last_name: string
  phone: string | null
  life_threatening_allergies: string[]
}

export interface AppointmentDentistSummary {
  id: string
  name: string
}

export interface ScheduleProviderSummary {
  id: string
  name: string
  role: ClinicRole
}

export interface AppointmentRecurrenceRule {
  frequency: 'weekly' | 'monthly'
  interval: number
  count: number
}

export interface AppointmentRecord {
  id: string
  clinic_id: string
  patient_id: string
  dentist_user_id: string | null
  chair_label: string | null
  scheduled_start: string
  scheduled_end: string
  status: AppointmentStatus
  visit_type: AppointmentVisitType
  notes: string | null
  decline_reason?: string | null
  appointment_series_id?: string | null
  recurrence_rule?: AppointmentRecurrenceRule | null
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
  patient: AppointmentPatientSummary | null
  dentist: AppointmentDentistSummary | null
  /** Client-only flag for appointments or status transitions queued offline in Dexie outbox */
  pending_sync?: boolean
}

export interface AppointmentListResponse {
  data: AppointmentRecord[]
  meta: {
    total: number
    walk_in_waiting_count: number
    in_chair_count: number
    completed_count: number
    providers: ScheduleProviderSummary[]
  }
}

export interface CreateAppointmentPayload {
  patient_id: string
  dentist_user_id?: string | null
  chair_label?: string | null
  scheduled_start?: string
  scheduled_end?: string
  visit_type?: AppointmentVisitType
  status?: 'scheduled' | 'checked_in'
  notes?: string | null
}

export interface UpdateAppointmentPayload {
  patient_id?: string
  dentist_user_id?: string | null
  chair_label?: string | null
  scheduled_start?: string
  scheduled_end?: string
  visit_type?: AppointmentVisitType
  notes?: string | null
}

export interface TransitionAppointmentStatusPayload {
  status: AppointmentStatus
  dentist_user_id?: string | null
  chair_label?: string | null
  notes?: string | null
}

export type TaxStatus = 'non_vat' | 'vat_registered'

export type InvoiceStatus = 'draft' | 'issued' | 'partially_paid' | 'paid' | 'voided'

export type PaymentMethod = 'cash' | 'gcash' | 'maya' | 'bank_transfer' | 'card' | 'hmo'

export interface InvoicePatientSummary {
  id: string
  first_name: string
  last_name: string
  phone: string
}

export interface InvoiceItemRecord {
  id: string
  treatment_item_id?: string | null
  procedure_id?: string | null
  dentist_user_id?: string | null
  dentist_name?: string | null
  description: string
  quantity: number
  unit_price_centavos: number
  line_total_centavos: number
}

export interface PaymentRecord {
  id: string
  invoice_id: string
  recorded_by_user_id: string | null
  recorded_by_name: string | null
  amount_centavos: number
  method: PaymentMethod
  reference_number: string | null
  paid_at: string | null
  notes: string | null
  created_at: string | null
}

export interface InvoiceRecord {
  id: string
  clinic_id: string
  patient_id: string
  treatment_plan_id?: string | null
  dentist_user_id?: string | null
  dentist_name?: string | null
  appointment_id?: string | null
  patient: InvoicePatientSummary | null
  invoice_number: string
  tax_status_snapshot: TaxStatus
  is_senior_or_pwd: boolean
  senior_pwd_id_number: string | null
  subtotal_centavos: number
  vatable_sales_centavos: number
  vat_exempt_sales_centavos: number
  less_vat_centavos: number
  vat_centavos: number
  discount_centavos: number
  total_centavos: number
  amount_paid_centavos: number
  balance_due_centavos: number
  status: InvoiceStatus
  void_reason: string | null
  issued_at: string | null
  voided_at: string | null
  created_at: string | null
  updated_at: string | null
  items: InvoiceItemRecord[]
  payments: PaymentRecord[]
}

export interface InvoiceListResponse {
  data: InvoiceRecord[]
  meta: {
    clinic_tax_status: TaxStatus
    invoice_count: number
    total_billed_centavos: number
    total_collected_centavos: number
    total_outstanding_centavos: number
  }
}

export interface CreateInvoiceLineItemPayload {
  description: string
  quantity: number
  unit_price_centavos: number
  procedure_id?: string | null
  treatment_item_id?: string | null
  dentist_user_id?: string | null
}

export interface CreateInvoicePayload {
  patient_id: string
  treatment_plan_id?: string | null
  dentist_user_id?: string | null
  appointment_id?: string | null
  is_senior_or_pwd: boolean
  senior_pwd_id_number?: string | null
  status?: 'draft' | 'issued'
  items: CreateInvoiceLineItemPayload[]
}

export interface RecordPaymentPayload {
  amount_centavos: number
  method: PaymentMethod
  reference_number?: string | null
  paid_at?: string | null
  notes?: string | null
}

export interface VoidInvoicePayload {
  void_reason: string
}

export type ToothNotationSystem = 'fdi' | 'universal' | 'palmer'

export type OdontogramSurface =
  | 'occlusal'
  | 'mesial'
  | 'distal'
  | 'buccal'
  | 'lingual'
  | 'whole'

export type OdontogramConditionCode =
  | 'caries'
  | 'composite_filling'
  | 'amalgam_filling'
  | 'crown'
  | 'missing'
  | 'root_canal'
  | 'sealant'
  | 'healthy'
  | 'implant'
  | 'extraction_indicated'
  | 'fracture'

export interface OdontogramNotationLabels {
  fdi: string
  universal: string
  palmer: string
  palmer_symbol: string
  dentition: 'permanent' | 'primary'
}

export interface OdontogramEntryRecord {
  id: string
  clinic_id: string
  patient_id: string
  recorded_by_user_id: string
  recorded_by_name: string | null
  tooth_fdi: number
  display_tooth: string
  notation: OdontogramNotationLabels
  surface: OdontogramSurface
  condition_code: OdontogramConditionCode
  notes: string | null
  recorded_at: string | null
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
  /** Client-only flag for entries queued offline in Dexie outbox */
  pending_sync?: boolean
  /** Client-only Dexie outbox row id when pending_sync is true */
  outbox_id?: number
}

export interface OdontogramListResponse {
  data: OdontogramEntryRecord[]
  meta: {
    patient_id: string
    default_tooth_notation: ToothNotationSystem
    display_notation: ToothNotationSystem
    total_entries: number
  }
}

export interface CreateOdontogramEntryPayload {
  tooth_fdi: number
  surface: OdontogramSurface
  condition_code: OdontogramConditionCode
  notes?: string | null
  recorded_at?: string
}

export type PatientFileCategory =
  | 'intraoral_photo'
  | 'xray'
  | 'scanned_chart'
  | 'sealed_consent_pdf'

export interface PatientFileRecord {
  id: string
  clinic_id: string
  patient_id: string
  uploaded_by_user_id: string | null
  uploaded_by_name: string | null
  category: PatientFileCategory
  original_filename: string
  mime_type: string
  size_bytes: number
  sha256_hash: string
  notes: string | null
  signed_url: string
  signed_url_expires_at: string
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
}

export interface PatientFileListResponse {
  data: PatientFileRecord[]
  meta: {
    patient_id: string
    total_files: number
    signed_url_ttl_seconds: number
  }
}

export interface PatientFileSignedUrlResponse {
  file_id: string
  signed_url: string
  expires_at: string
  ttl_seconds: number
}

export type ReminderType = 'appointment_24h' | 'recall_6m' | 'braces_adjustment'

export type ReminderChannel = 'email' | 'sms'

export type ReminderStatus = 'pending' | 'queued' | 'sent' | 'failed' | 'cancelled'

export interface ReminderPatientSummary {
  id: string
  first_name: string
  last_name: string
  phone: string
  email: string | null
}

export interface ReminderAppointmentSummary {
  id: string
  scheduled_start: string | null
  scheduled_end: string | null
  chair_label: string | null
  status: AppointmentStatus
}

export interface ReminderRecord {
  id: string
  clinic_id: string
  patient_id: string
  appointment_id: string | null
  type: ReminderType
  channel: ReminderChannel
  scheduled_for: string
  sent_at: string | null
  status: ReminderStatus
  message: string | null
  failure_reason: string | null
  created_at: string | null
  updated_at: string | null
  patient: ReminderPatientSummary | null
  appointment: ReminderAppointmentSummary | null
}

export interface ReminderListResponse {
  data: ReminderRecord[]
  meta: {
    total: number
    pending_count: number
    queued_count: number
    sent_count: number
    failed_count: number
    cancelled_count: number
    due_pending_count: number
  }
}

export interface CreateReminderPayload {
  patient_id: string
  appointment_id?: string | null
  type: ReminderType
  channel: ReminderChannel
  scheduled_for: string
  message?: string | null
}

export type StaffRole = 'owner' | 'associate_dentist' | 'hygienist' | 'receptionist'

export interface UpdateLandingConfigPayload {
  theme_tokens?: Partial<ThemeTokens>
  hero_title?: string
  hero_subtitle?: string
  about_text?: string | null
  services_json?: ClinicServiceItem[]
  clinic_hours_json?: ClinicHoursItem[]
  contact_info_json?: ClinicContactInfo
  show_doctors_section?: boolean
}

export interface ClinicWorkflowSettings {
  require_online_booking_approval: boolean
  auto_schedule_24h_reminder: boolean
  auto_schedule_6m_recall: boolean
  default_reminder_channel: ReminderChannel
}

export interface ClinicSettingsRecord {
  id: string
  slug: string
  name: string
  tax_status: TaxStatus
  default_tooth_notation: ToothNotationSystem
  timezone?: string
  workflow_settings_json?: ClinicWorkflowSettings
  plan_tier: 'reverse_trial' | 'free_capped' | 'solo' | 'clinic' | 'pro'
  trial_ends_at: string | null
  patient_cap: number
  logo_url?: string | null
  updated_at: string | null
}

export interface ClinicSettingsResponse {
  clinic: ClinicSettingsRecord
}

export interface UpdateClinicSettingsPayload {
  name?: string
  tax_status?: TaxStatus
  default_tooth_notation?: ToothNotationSystem
  timezone?: string
  workflow_settings_json?: Partial<ClinicWorkflowSettings>
}

export interface StaffMemberUserSummary {
  id: string
  name: string
  email: string
  phone: string | null
}

export interface StaffMemberRecord {
  id: string
  clinic_id: string
  user_id: string
  role: StaffRole
  is_active: boolean
  user: StaffMemberUserSummary | null
  created_at: string | null
  updated_at: string | null
}

export interface StaffListResponse {
  data: StaffMemberRecord[]
  meta: {
    total: number
    active_count: number
    active_owner_count: number
  }
}

export interface InviteStaffPayload {
  name: string
  email: string
  role: StaffRole
  phone?: string | null
  password?: string | null
}

export interface InviteStaffResponse {
  message: string
  staff: StaffMemberRecord
  user_created: boolean
  reactivated: boolean
  temporary_password: string | null
}

export interface UpdateStaffMembershipPayload {
  role?: StaffRole
  is_active?: boolean
}

export interface UpdateStaffMembershipResponse {
  message: string
  staff: StaffMemberRecord
  meta: {
    active_owner_count: number
  }
}

export type TreatmentPlanStatus =
  | 'draft'
  | 'proposed'
  | 'approved'
  | 'in_progress'
  | 'completed'
  | 'cancelled'

export type TreatmentItemStatus = 'planned' | 'in_progress' | 'completed' | 'cancelled'

export interface TreatmentItemRecord {
  id: string
  clinic_id: string
  treatment_plan_id: string
  phase_number: number
  tooth_fdi: number | null
  notation: OdontogramNotationLabels | null
  procedure_code: string | null
  description: string
  estimated_cost_centavos: number
  status: TreatmentItemStatus
  sort_order: number
  billed_at?: string | null
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
}

export interface TreatmentPhaseSummary {
  phase_number: number
  item_count: number
  estimated_cost_centavos: number
}

export interface TreatmentPlanRecord {
  id: string
  clinic_id: string
  patient_id: string
  created_by_user_id: string
  created_by_name: string | null
  title: string
  status: TreatmentPlanStatus
  notes: string | null
  approved_at: string | null
  total_estimated_centavos: number
  phase_summaries: TreatmentPhaseSummary[]
  items: TreatmentItemRecord[]
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
}

export interface TreatmentPlanListResponse {
  data: TreatmentPlanRecord[]
  meta: {
    patient_id: string
    total_plans: number
    total_estimated_centavos: number
  }
}

export interface CreateTreatmentItemPayload {
  phase_number?: number
  tooth_fdi?: number | null
  procedure_code?: string | null
  description: string
  estimated_cost_centavos?: number
  status?: TreatmentItemStatus
  sort_order?: number
}

export interface UpdateTreatmentItemPayload {
  phase_number?: number
  tooth_fdi?: number | null
  procedure_code?: string | null
  description?: string
  estimated_cost_centavos?: number
  status?: TreatmentItemStatus
  sort_order?: number
}

export interface CreateTreatmentPlanPayload {
  title: string
  status?: TreatmentPlanStatus
  notes?: string | null
  approved_at?: string | null
  items?: CreateTreatmentItemPayload[]
}

export interface UpdateTreatmentPlanPayload {
  title?: string
  status?: TreatmentPlanStatus
  notes?: string | null
  approved_at?: string | null
  items?: (CreateTreatmentItemPayload & { id?: string | null })[]
}

export interface ClinicalNoteAppointmentSummary {
  id: string
  scheduled_start: string | null
  status: AppointmentStatus
  chair_label: string | null
}

export interface ClinicalNoteRecord {
  id: string
  clinic_id: string
  patient_id: string
  author_user_id: string
  author_name: string | null
  appointment_id: string | null
  appointment: ClinicalNoteAppointmentSummary | null
  subjective: string
  objective: string
  assessment: string
  plan: string
  recorded_at: string | null
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
}

export interface ClinicalNoteListResponse {
  data: ClinicalNoteRecord[]
  meta: {
    patient_id: string
    total_notes: number
  }
}

export interface CreateClinicalNotePayload {
  appointment_id?: string | null
  subjective: string
  objective: string
  assessment: string
  plan: string
  recorded_at?: string
}

export interface UpdateClinicalNotePayload {
  appointment_id?: string | null
  subjective?: string
  objective?: string
  assessment?: string
  plan?: string
  recorded_at?: string
}
