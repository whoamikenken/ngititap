import { apiRequest } from '../../lib/api'
import type { OdontogramNotationLabels } from '../../types/api'

export type InventoryCategory =
  | 'consumable'
  | 'instrument'
  | 'medication'
  | 'implant'
  | 'orthodontic'
  | 'other'

export interface InventoryItemRecord {
  id: string
  clinic_id: string
  sku: string | null
  name: string
  category: InventoryCategory
  unit: string
  quantity_on_hand: number
  reorder_level: number
  is_low_stock: boolean
  unit_cost_centavos: number
  total_value_centavos: number
  supplier_name: string | null
  expires_at: string | null
  notes: string | null
  created_at: string | null
  updated_at: string | null
  deleted_at: string | null
}

export interface InventoryListResponse {
  data: InventoryItemRecord[]
  meta: {
    total: number
    low_stock_count: number
    total_value_centavos: number
  }
}

export interface CreateInventoryItemPayload {
  name: string
  category: InventoryCategory
  sku?: string | null
  unit?: string
  quantity_on_hand?: number
  reorder_level?: number
  unit_cost_centavos?: number
  supplier_name?: string | null
  expires_at?: string | null
  notes?: string | null
}

export interface AdjustInventoryStockPayload {
  delta: number
  reason: string
}

export type LabCaseStatus =
  | 'ordered'
  | 'in_production'
  | 'received'
  | 'delivered'
  | 'cancelled'

export interface LabCasePatientSummary {
  id: string
  first_name: string
  last_name: string
  phone: string
}

export interface LabCaseDentistSummary {
  id: string
  name: string
}

export interface LabCaseRecord {
  id: string
  clinic_id: string
  patient_id: string
  dentist_user_id: string | null
  lab_name: string
  case_type: string
  tooth_fdi: number | null
  notation: OdontogramNotationLabels | null
  shade: string | null
  status: LabCaseStatus
  is_overdue: boolean
  sent_at: string | null
  due_at: string | null
  received_at: string | null
  delivered_at: string | null
  lab_fee_centavos: number
  notes: string | null
  patient: LabCasePatientSummary | null
  dentist: LabCaseDentistSummary | null
  created_at?: string | null
  updated_at?: string | null
}

export interface LabCaseListResponse {
  data: LabCaseRecord[]
  meta: {
    total: number
    active_count: number
    overdue_count: number
  }
}

export interface CreateLabCasePayload {
  patient_id: string
  dentist_user_id?: string | null
  lab_name: string
  case_type: string
  tooth_fdi?: number | null
  shade?: string | null
  status?: 'ordered' | 'in_production'
  sent_at?: string | null
  due_at?: string | null
  lab_fee_centavos?: number
  notes?: string | null
}

export interface TransitionLabCaseStatusPayload {
  status: 'in_production' | 'received' | 'delivered' | 'cancelled'
  notes?: string | null
}

export const INVENTORY_CATEGORIES: { value: InventoryCategory; label: string }[] = [
  { value: 'consumable', label: 'Consumable' },
  { value: 'instrument', label: 'Instrument' },
  { value: 'medication', label: 'Medication' },
  { value: 'implant', label: 'Implant' },
  { value: 'orthodontic', label: 'Orthodontic' },
  { value: 'other', label: 'Other' },
]

export const LAB_CASE_STATUSES: { value: LabCaseStatus; label: string }[] = [
  { value: 'ordered', label: 'Ordered' },
  { value: 'in_production', label: 'In Production' },
  { value: 'received', label: 'Received' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'cancelled', label: 'Cancelled' },
]

export function formatPhpFromCentavos(centavos: number): string {
  const amount = centavos / 100
  return `₱${amount.toLocaleString('en-PH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

export function phpInputToCentavos(value: string): number {
  const parsed = Number.parseFloat(value)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.round(parsed * 100)
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('en-PH', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function fetchInventoryItems(
  token: string,
  clinicSlug: string,
  params: {
    q?: string
    category?: InventoryCategory | 'all'
    low_stock?: boolean
  } = {},
): Promise<InventoryListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.category && params.category !== 'all') qs.set('category', params.category)
  if (params.low_stock) qs.set('low_stock', 'true')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<InventoryListResponse>(`/api/v1/inventory${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createInventoryItem(
  token: string,
  clinicSlug: string,
  payload: CreateInventoryItemPayload,
): Promise<{ message: string; item: InventoryItemRecord }> {
  return apiRequest<{ message: string; item: InventoryItemRecord }>('/api/v1/inventory', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function updateInventoryItem(
  token: string,
  clinicSlug: string,
  itemId: string,
  payload: Partial<CreateInventoryItemPayload>,
): Promise<{ message: string; item: InventoryItemRecord }> {
  return apiRequest<{ message: string; item: InventoryItemRecord }>(
    `/api/v1/inventory/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function adjustInventoryStock(
  token: string,
  clinicSlug: string,
  itemId: string,
  payload: AdjustInventoryStockPayload,
): Promise<{ message: string; item: InventoryItemRecord }> {
  return apiRequest<{ message: string; item: InventoryItemRecord }>(
    `/api/v1/inventory/${encodeURIComponent(itemId)}/adjust`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function archiveInventoryItem(
  token: string,
  clinicSlug: string,
  itemId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/api/v1/inventory/${encodeURIComponent(itemId)}`, {
    method: 'DELETE',
    token,
    clinicSlug,
  })
}

export function fetchLabCases(
  token: string,
  clinicSlug: string,
  params: {
    q?: string
    status?: LabCaseStatus | 'all'
  } = {},
): Promise<LabCaseListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<LabCaseListResponse>(`/api/v1/lab-cases${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createLabCase(
  token: string,
  clinicSlug: string,
  payload: CreateLabCasePayload,
): Promise<{ message: string; lab_case: LabCaseRecord }> {
  return apiRequest<{ message: string; lab_case: LabCaseRecord }>('/api/v1/lab-cases', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function updateLabCase(
  token: string,
  clinicSlug: string,
  caseId: string,
  payload: Partial<Omit<CreateLabCasePayload, 'patient_id' | 'status'>>,
): Promise<{ message: string; lab_case: LabCaseRecord }> {
  return apiRequest<{ message: string; lab_case: LabCaseRecord }>(
    `/api/v1/lab-cases/${encodeURIComponent(caseId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function transitionLabCaseStatus(
  token: string,
  clinicSlug: string,
  caseId: string,
  payload: TransitionLabCaseStatusPayload,
): Promise<{ message: string; lab_case: LabCaseRecord }> {
  return apiRequest<{ message: string; lab_case: LabCaseRecord }>(
    `/api/v1/lab-cases/${encodeURIComponent(caseId)}/status`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function archiveLabCase(
  token: string,
  clinicSlug: string,
  caseId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/api/v1/lab-cases/${encodeURIComponent(caseId)}`, {
    method: 'DELETE',
    token,
    clinicSlug,
  })
}

export type SporeTestResult = 'pass' | 'fail' | 'pending'

export interface SterilizationLogRecord {
  id: string
  clinic_id: string
  cycle_number: string
  autoclave_unit: string
  temperature_c: number | string
  pressure_psi: number | string
  duration_minutes: number
  spore_test_result: SporeTestResult
  operator_user_id: string | null
  operator_name: string | null
  completed_at: string | null
  notes: string | null
  created_at: string | null
  updated_at: string | null
}

export interface SterilizationLogListResponse {
  data: SterilizationLogRecord[]
  meta: {
    total: number
    pass_count: number
    fail_count: number
    pending_count: number
  }
}

export interface CreateSterilizationLogPayload {
  cycle_number: string
  autoclave_unit: string
  temperature_c: number
  pressure_psi: number
  duration_minutes: number
  spore_test_result?: SporeTestResult
  completed_at?: string | null
  notes?: string | null
}

export const SPORE_TEST_RESULTS: { value: SporeTestResult; label: string }[] = [
  { value: 'pass', label: 'Spore Pass' },
  { value: 'fail', label: 'Spore Fail' },
  { value: 'pending', label: 'Pending' },
]

export function fetchSterilizationLogs(
  token: string,
  clinicSlug: string,
  params: {
    q?: string
    spore_test_result?: SporeTestResult | 'all'
  } = {},
): Promise<SterilizationLogListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.spore_test_result && params.spore_test_result !== 'all') {
    qs.set('spore_test_result', params.spore_test_result)
  }
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<SterilizationLogListResponse>(`/api/v1/sterilization-logs${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createSterilizationLog(
  token: string,
  clinicSlug: string,
  payload: CreateSterilizationLogPayload,
): Promise<{ message: string; log: SterilizationLogRecord }> {
  return apiRequest<{ message: string; log: SterilizationLogRecord }>(
    '/api/v1/sterilization-logs',
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function deleteSterilizationLog(
  token: string,
  clinicSlug: string,
  logId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/api/v1/sterilization-logs/${encodeURIComponent(logId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}
