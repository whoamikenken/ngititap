import { apiRequest } from '../../lib/api'
import type { InvoiceRecord, TreatmentPlanRecord } from '../../types/api'

export const DEFAULT_PROCEDURE_CATEGORIES = [
  'Preventive & Hygiene',
  'Restorative',
  'Endodontics',
  'Oral Surgery',
  'Prosthodontics',
  'Orthodontics',
  'Cosmetic & Aesthetic',
  'Pediatric Dentistry',
  'Diagnostics & X-Ray',
  'General Dentistry',
] as const

export interface ClinicProcedureRecord {
  id: string
  clinic_id: string
  code: string | null
  name: string
  category: string
  description: string | null
  default_price_centavos: number
  default_duration_minutes: number
  is_vat_exempt_eligible: boolean
  is_public_on_landing: boolean
  is_active: boolean
  created_at: string | null
  updated_at: string | null
}

export interface ClinicProcedureListResponse {
  data: ClinicProcedureRecord[]
  meta: {
    total: number
    active_count: number
    public_count: number
    categories: string[]
  }
}

export interface CreateClinicProcedurePayload {
  code?: string | null
  name: string
  category?: string
  description?: string | null
  default_price_centavos: number
  default_duration_minutes?: number
  is_vat_exempt_eligible?: boolean
  is_public_on_landing?: boolean
  is_active?: boolean
}

export interface UpdateClinicProcedurePayload {
  code?: string | null
  name?: string
  category?: string
  description?: string | null
  default_price_centavos?: number
  default_duration_minutes?: number
  is_vat_exempt_eligible?: boolean
  is_public_on_landing?: boolean
  is_active?: boolean
}

export interface CreateInvoiceFromTreatmentPlanPayload {
  item_ids?: string[]
  dentist_user_id?: string | null
  appointment_id?: string | null
  is_senior_or_pwd?: boolean
  senior_pwd_id_number?: string | null
  status?: 'draft' | 'issued'
}

export interface CreateInvoiceFromTreatmentPlanResponse {
  message: string
  billed_item_ids: string[]
  invoice: InvoiceRecord
  treatment_plan: TreatmentPlanRecord
}

export function fetchClinicProcedures(
  token: string,
  clinicSlug: string,
  params: { q?: string; category?: string; active?: 'all' | 'true' | 'false' } = {},
): Promise<ClinicProcedureListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.category && params.category !== 'all') qs.set('category', params.category)
  if (params.active && params.active !== 'all') qs.set('active', params.active)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<ClinicProcedureListResponse>(`/api/v1/clinic/procedures${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createClinicProcedure(
  token: string,
  clinicSlug: string,
  payload: CreateClinicProcedurePayload,
): Promise<{ message: string; procedure: ClinicProcedureRecord }> {
  return apiRequest<{ message: string; procedure: ClinicProcedureRecord }>(
    '/api/v1/clinic/procedures',
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function updateClinicProcedure(
  token: string,
  clinicSlug: string,
  procedureId: string,
  payload: UpdateClinicProcedurePayload,
): Promise<{ message: string; procedure: ClinicProcedureRecord }> {
  return apiRequest<{ message: string; procedure: ClinicProcedureRecord }>(
    `/api/v1/clinic/procedures/${encodeURIComponent(procedureId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function deleteClinicProcedure(
  token: string,
  clinicSlug: string,
  procedureId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/api/v1/clinic/procedures/${encodeURIComponent(procedureId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function createInvoiceFromTreatmentPlan(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
  payload: CreateInvoiceFromTreatmentPlanPayload,
  idempotencyKey?: string,
): Promise<CreateInvoiceFromTreatmentPlanResponse> {
  return apiRequest<CreateInvoiceFromTreatmentPlanResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}/create-invoice`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
      idempotencyKey,
    },
  )
}
