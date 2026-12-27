import { apiRequest } from '../../lib/api'

export interface ConsentPatientSummary {
  id: string
  first_name: string
  last_name: string
  phone: string
  email: string | null
  life_threatening_allergies: string[]
}

export interface SignedConsentRecord {
  id: string
  clinic_id: string
  patient_id: string
  consent_version: string
  consented_at: string
  ip_address: string | null
  user_agent: string | null
  sealed_pdf_file_id: string | null
  sealed_pdf_url: string | null
  sealed_pdf_expires_at: string | null
  sealed_pdf_sha256: string | null
  created_at: string | null
  patient: ConsentPatientSummary | null
}

export interface MissingConsentPatientRecord {
  id: string
  first_name: string
  last_name: string
  phone: string
  email: string | null
  birthdate: string | null
  sex: string | null
  guardian_name: string | null
  life_threatening_allergies: string[]
  is_walk_in: boolean
  created_at: string | null
}

export interface ConsentsListResponse {
  data: SignedConsentRecord[]
  patients_missing_consent: MissingConsentPatientRecord[]
  meta: {
    total_consents: number
    patients_with_consent: number
    patients_missing_consent: number
    signed_url_ttl_seconds: number
  }
}

export interface CaptureConsentPayload {
  ra_10173_privacy_consent: boolean
  consent_version?: string
  life_threatening_allergies?: string[]
}

export interface CaptureConsentResponse {
  message: string
  consent: SignedConsentRecord
}

export function fetchConsents(
  token: string,
  clinicSlug: string,
  params: {
    q?: string
    missing?: boolean
  } = {},
): Promise<ConsentsListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.missing) qs.set('missing', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<ConsentsListResponse>(`/api/v1/consents${suffix}`, {
    token,
    clinicSlug,
  })
}

export function captureChairsideConsent(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: CaptureConsentPayload,
): Promise<CaptureConsentResponse> {
  return apiRequest<CaptureConsentResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/consents`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function formatConsentTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}
