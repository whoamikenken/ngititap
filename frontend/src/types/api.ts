export type AllowedClinicFont = 'inter' | 'plus-jakarta' | 'dm-sans' | 'lora'

export interface ThemeTokens {
  primary: string
  accent: string
  font: AllowedClinicFont
}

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
}

export interface PatientRegistrationResponse {
  message: string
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
}

export interface PatientRecord {
  id: string
  clinic_id: string
  user_id: string | null
  first_name: string
  last_name: string
  birthdate: string | null
  sex: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  phone: string
  email: string | null
  guardian_name: string | null
  life_threatening_allergies: string[]
  medical_history_json: Record<string, unknown>
  is_walk_in: boolean
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
  consents: PatientConsentSummary[]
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

export interface CreateWalkInPatientPayload {
  first_name: string
  last_name: string
  birthdate: string
  sex: 'male' | 'female' | 'other' | 'prefer_not_to_say'
  phone: string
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
  phone: string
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
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
  patient: AppointmentPatientSummary | null
  dentist: AppointmentDentistSummary | null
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
