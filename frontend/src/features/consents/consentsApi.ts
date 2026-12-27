import { apiRequest } from '../../lib/api'

export type ConsentType =
  | 'ra10173_privacy'
  | 'oral_prophylaxis'
  | 'composite_restoration'
  | 'crown_prep'
  | 'surgical_extraction'
  | 'orthodontics'
  | 'custom'

export interface ConsentTypeOption {
  value: ConsentType
  label: string
  defaultTitle: string
  declaration: string
}

export const CONSENT_TYPE_OPTIONS: ConsentTypeOption[] = [
  {
    value: 'ra10173_privacy',
    label: 'RA 10173 Privacy',
    defaultTitle: 'RA 10173 Data Privacy & RA 9484 Clinical Retention',
    declaration:
      'I authorize the clinic to collect, store, and process my personal, medical, allergy, odontogram, and radiographic records strictly for dental diagnosis, treatment, billing, and statutory 10-year clinical retention under RA 10173 and RA 9484.',
  },
  {
    value: 'oral_prophylaxis',
    label: 'Oral Prophylaxis',
    defaultTitle: 'Oral Prophylaxis & Diagnostic Examination',
    declaration:
      'I confirm my medical history is accurate and authorize the clinical team to perform ultrasonic scaling, polishing, and periodontal examination. I understand minor transient gum sensitivity or bleeding may occur after cleaning.',
  },
  {
    value: 'composite_restoration',
    label: 'Composite Restoration',
    defaultTitle: 'Composite Resin Restoration (Filling)',
    declaration:
      'I consent to caries removal and tooth-colored composite resin restoration. I have been informed of potential post-operative thermal sensitivity, bite adjustments, and the possibility of deeper pulp involvement requiring further treatment.',
  },
  {
    value: 'crown_prep',
    label: 'Crown Prep',
    defaultTitle: 'Fixed Prosthodontic Crown Preparation',
    declaration:
      'I authorize tooth preparation, impression or intraoral scanning, temporary crown placement, and final cementation of the prescribed dental crown. I understand risks including sensitivity, temporary dislodgement, and shade/occlusion adjustments.',
  },
  {
    value: 'surgical_extraction',
    label: 'Surgical Extraction',
    defaultTitle: 'Surgical Tooth Extraction / Odontectomy',
    declaration:
      'I consent to local anesthesia and surgical tooth extraction. I have been informed of standard surgical risks including swelling, bleeding, dry socket, infection, adjacent tooth sensitivity, and rare nerve paresthesia, and I agree to follow post-op instructions.',
  },
  {
    value: 'orthodontics',
    label: 'Orthodontics',
    defaultTitle: 'Orthodontic Treatment & Aligners / Braces',
    declaration:
      'I authorize orthodontic appliance placement and periodic adjustments. I understand treatment duration depends on biological response and compliance, and that strict oral hygiene and post-treatment retainer wear are essential.',
  },
  {
    value: 'custom',
    label: 'Custom',
    defaultTitle: 'Custom Dental Procedure Informed Consent',
    declaration:
      'I acknowledge that the dentist has explained the nature, benefits, alternatives, and potential risks of the custom dental procedure specified above, and I voluntarily consent to proceed with treatment.',
  },
]

export function getConsentTypeLabel(type: string | null | undefined): string {
  const match = CONSENT_TYPE_OPTIONS.find((opt) => opt.value === type)
  return match ? match.label : 'RA 10173 Privacy'
}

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
  consent_type?: ConsentType
  procedure_title?: string | null
  signature_file_id?: string | null
  signature_url?: string | null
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
  consent_type?: ConsentType
  procedure_title?: string | null
  signature_data_url?: string | null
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
    consent_type?: ConsentType | 'all'
  } = {},
): Promise<ConsentsListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.missing) qs.set('missing', 'true')
  if (params.consent_type && params.consent_type !== 'all') {
    qs.set('consent_type', params.consent_type)
  }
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
