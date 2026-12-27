import { apiRequest } from '../../../lib/api'
import type { PatientRecord } from '../../../types/api'

export type PatientPortalTab =
  | 'home'
  | 'treatments'
  | 'care_rx'
  | 'files'
  | 'book'
  | 'profile'
  | 'consents'

export interface PatientPortalProvider {
  id: string
  name: string
  role: string | null
  specialty: string | null
}

export interface ClinicDentistRecord {
  user_id: string
  name: string
  role: string
  specialty: string | null
  prc_license_number: string | null
  chair_assignment: string | null
  availability_json: unknown[]
}

export interface ClinicDentistsResponse {
  data: ClinicDentistRecord[]
  meta: {
    total: number
  }
}

export interface PatientPortalAppointment {
  id: string
  clinic_id: string
  patient_id: string
  dentist_user_id: string | null
  chair_label: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  status:
    | 'pending_approval'
    | 'scheduled'
    | 'checked_in'
    | 'in_chair'
    | 'completed'
    | 'cancelled'
    | 'no_show'
  visit_type: 'appointment' | 'walk_in'
  notes: string | null
  decline_reason?: string | null
  appointment_series_id?: string | null
  can_cancel: boolean
  dentist: PatientPortalProvider | null
  created_at: string | null
  updated_at: string | null
}

export interface PatientPortalAppointmentsResponse {
  data: PatientPortalAppointment[]
  upcoming: PatientPortalAppointment[]
  past: PatientPortalAppointment[]
  meta: {
    patient_id: string
    total: number
    upcoming_count: number
    past_count: number
    providers: PatientPortalProvider[]
  }
}

export interface BookPatientAppointmentPayload {
  scheduled_start: string
  scheduled_end: string
  dentist_user_id?: string | null
  notes?: string | null
}

export interface UpdatePatientSelfProfilePayload {
  phone?: string
  email?: string | null
  guardian_name?: string | null
  life_threatening_allergies?: string[]
  medical_history_json?: Record<string, unknown>
}

export interface PatientToothNotation {
  fdi: string
  universal: string
  palmer: string
  palmer_symbol: string
  dentition: string
}

export interface PatientTreatmentItem {
  id: string
  phase_number: number
  tooth_fdi: number | null
  notation: PatientToothNotation | null
  procedure_code: string | null
  description: string
  estimated_cost_centavos: number
  status: 'planned' | 'in_progress' | 'completed' | 'cancelled'
  sort_order: number
}

export interface PatientTreatmentPhaseSummary {
  phase_number: number
  item_count: number
  estimated_cost_centavos: number
}

export interface PatientTreatmentPlan {
  id: string
  clinic_id: string
  patient_id: string
  created_by_name: string | null
  title: string
  status: 'draft' | 'proposed' | 'approved' | 'in_progress' | 'completed' | 'cancelled'
  notes: string | null
  approved_at: string | null
  total_estimated_centavos: number
  phase_summaries: PatientTreatmentPhaseSummary[]
  items: PatientTreatmentItem[]
  created_at: string | null
  updated_at: string | null
}

export interface PatientOdontogramEntry {
  id: string
  tooth_fdi: number
  display_tooth: string
  notation: PatientToothNotation
  surface: string
  condition_code: string
  notes: string | null
  recorded_by_name: string | null
  recorded_at: string | null
}

export interface PatientPortalTreatmentsResponse {
  treatment_plans: PatientTreatmentPlan[]
  odontogram_summary: {
    default_tooth_notation: string
    total_entries: number
    teeth_charted_count: number
    condition_counts: Record<string, number>
    entries: PatientOdontogramEntry[]
  }
  meta: {
    patient_id: string
    total_plans: number
    total_estimated_centavos: number
    total_odontogram_entries: number
  }
}

export type PatientSelfFileCategory =
  | 'xray'
  | 'intraoral_photo'
  | 'scanned_chart'
  | 'sealed_consent_pdf'

export interface PatientSelfFileRecord {
  id: string
  clinic_id: string
  patient_id: string
  uploaded_by_name: string | null
  category: PatientSelfFileCategory
  original_filename: string
  mime_type: string
  size_bytes: number
  sha256_hash: string
  notes: string | null
  signed_url: string | null
  signed_url_expires_at: string | null
  created_at: string | null
}

export interface PatientPortalFilesResponse {
  data: PatientSelfFileRecord[]
  meta: {
    patient_id: string
    total_files: number
    signed_url_ttl_seconds: number
  }
}

export interface PatientSelfConsentRecord {
  id: string
  clinic_id: string
  patient_id: string
  consent_version: string
  consented_at: string | null
  ip_address: string | null
  user_agent: string | null
  sealed_pdf_file_id: string | null
  sealed_pdf_url: string | null
  sealed_pdf_expires_at: string | null
  sealed_pdf_sha256: string | null
  created_at: string | null
}

export interface PatientPortalConsentsResponse {
  data: PatientSelfConsentRecord[]
  meta: {
    patient_id: string
    total_consents: number
    signed_url_ttl_seconds: number
  }
}

export interface RenewPatientConsentPayload {
  ra_10173_privacy_consent: boolean
  consent_version?: string
  life_threatening_allergies?: string[]
  medical_history_updates?: Record<string, unknown>
}

export interface CarePacketMedication {
  name: string
  dosage: string
  frequency: string
  duration: string
  notes?: string | null
}

export interface CarePacketInstruction {
  title: string
  detail: string
  is_warning?: boolean
}

export interface PatientCarePacketRecord {
  id: string
  clinic_id: string
  patient_id: string
  dentist_user_id: string | null
  dentist_name?: string | null
  prescribed_by_name?: string | null
  dentist?: {
    id: string
    name: string
    prc_license_number?: string | null
  } | null
  procedure_title: string
  tooth_fdi: number | null
  medications_json?: CarePacketMedication[]
  medications?: CarePacketMedication[]
  care_instructions_json?: CarePacketInstruction[]
  care_instructions?: CarePacketInstruction[]
  acknowledged_at: string | null
  notes: string | null
  created_at: string | null
  updated_at?: string | null
}

export interface PatientCarePacketsResponse {
  data: PatientCarePacketRecord[]
  meta?: {
    patient_id?: string
    total?: number
    unacknowledged_count?: number
  }
}

export interface CreateCarePacketPayload {
  procedure_title: string
  tooth_fdi?: number | null
  medications_json: CarePacketMedication[]
  care_instructions_json: CarePacketInstruction[]
  notes?: string | null
}

export function fetchPatientPortalAppointments(
  token: string,
  clinicSlug: string,
): Promise<PatientPortalAppointmentsResponse> {
  return apiRequest<PatientPortalAppointmentsResponse>('/api/v1/patient/me/appointments', {
    token,
    clinicSlug,
  })
}

export function bookPatientPortalAppointment(
  token: string,
  clinicSlug: string,
  payload: BookPatientAppointmentPayload,
): Promise<{ message: string; appointment: PatientPortalAppointment }> {
  return apiRequest<{ message: string; appointment: PatientPortalAppointment }>(
    '/api/v1/patient/me/appointments',
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function cancelPatientPortalAppointment(
  token: string,
  clinicSlug: string,
  appointmentId: string,
): Promise<{ message: string; appointment: PatientPortalAppointment }> {
  return apiRequest<{ message: string; appointment: PatientPortalAppointment }>(
    `/api/v1/patient/me/appointments/${encodeURIComponent(appointmentId)}/cancel`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function fetchClinicDentists(
  token: string,
  clinicSlug: string,
): Promise<ClinicDentistsResponse> {
  return apiRequest<ClinicDentistsResponse>('/api/v1/clinic/dentists', {
    token,
    clinicSlug,
  })
}

export function fetchPatientPortalTreatments(
  token: string,
  clinicSlug: string,
): Promise<PatientPortalTreatmentsResponse> {
  return apiRequest<PatientPortalTreatmentsResponse>('/api/v1/patient/me/treatments', {
    token,
    clinicSlug,
  })
}

export function fetchPatientPortalFiles(
  token: string,
  clinicSlug: string,
  category?: PatientSelfFileCategory | 'all',
): Promise<PatientPortalFilesResponse> {
  const qs = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : ''
  return apiRequest<PatientPortalFilesResponse>(`/api/v1/patient/me/files${qs}`, {
    token,
    clinicSlug,
  })
}

export function updatePatientSelfProfile(
  token: string,
  clinicSlug: string,
  payload: UpdatePatientSelfProfilePayload,
): Promise<{ message: string; patient: PatientRecord }> {
  return apiRequest<{ message: string; patient: PatientRecord }>('/api/v1/patient/me', {
    method: 'PATCH',
    body: payload,
    token,
    clinicSlug,
  })
}

export function fetchPatientPortalConsents(
  token: string,
  clinicSlug: string,
): Promise<PatientPortalConsentsResponse> {
  return apiRequest<PatientPortalConsentsResponse>('/api/v1/patient/me/consents', {
    token,
    clinicSlug,
  })
}

export function renewPatientPortalConsent(
  token: string,
  clinicSlug: string,
  payload: RenewPatientConsentPayload,
): Promise<{
  message: string
  consent: PatientSelfConsentRecord
  patient: PatientRecord
}> {
  return apiRequest<{
    message: string
    consent: PatientSelfConsentRecord
    patient: PatientRecord
  }>('/api/v1/patient/me/consents', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function fetchPatientPortalCarePackets(
  token: string,
  clinicSlug: string,
): Promise<PatientCarePacketsResponse> {
  return apiRequest<PatientCarePacketsResponse>('/api/v1/patient/me/care-packets', {
    token,
    clinicSlug,
  })
}

export function acknowledgePatientCarePacket(
  token: string,
  clinicSlug: string,
  packetId: string,
): Promise<{
  message?: string
  care_packet?: PatientCarePacketRecord
  data?: PatientCarePacketRecord
}> {
  return apiRequest<{
    message?: string
    care_packet?: PatientCarePacketRecord
    data?: PatientCarePacketRecord
  }>(`/api/v1/patient/me/care-packets/${encodeURIComponent(packetId)}/acknowledge`, {
    method: 'POST',
    token,
    clinicSlug,
  })
}

export function createPatientCarePacket(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: CreateCarePacketPayload,
): Promise<{
  message?: string
  care_packet?: PatientCarePacketRecord
  data?: PatientCarePacketRecord
}> {
  return apiRequest<{
    message?: string
    care_packet?: PatientCarePacketRecord
    data?: PatientCarePacketRecord
  }>(`/api/v1/patients/${encodeURIComponent(patientId)}/care-packets`, {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function formatPhpCentavos(centavos: number): string {
  const pesos = centavos / 100
  return `PHP ${pesos.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatDateTimeShort(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatTimeRange(startIso: string | null, endIso: string | null): string {
  if (!startIso) return '—'
  const start = new Date(startIso)
  if (Number.isNaN(start.getTime())) return startIso
  const datePart = start.toLocaleDateString('en-PH', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
  const startTime = start.toLocaleTimeString('en-PH', {
    hour: 'numeric',
    minute: '2-digit',
  })
  if (!endIso) return `${datePart} · ${startTime}`
  const end = new Date(endIso)
  if (Number.isNaN(end.getTime())) return `${datePart} · ${startTime}`
  const endTime = end.toLocaleTimeString('en-PH', {
    hour: 'numeric',
    minute: '2-digit',
  })
  return `${datePart} · ${startTime} – ${endTime}`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

export function humanizeCode(code: string): string {
  return code
    .replaceAll('_', ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}
