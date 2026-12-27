import type {
  ApiErrorPayload,
  AppointmentListResponse,
  AppointmentRecord,
  AppointmentStatus,
  AppointmentVisitType,
  ClinicLandingResponse,
  ClinicSettingsRecord,
  ClinicSettingsResponse,
  ClinicalNoteListResponse,
  ClinicalNoteRecord,
  CreateAppointmentPayload,
  CreateClinicalNotePayload,
  CreateInvoicePayload,
  CreateOdontogramEntryPayload,
  CreateReminderPayload,
  CreateTreatmentItemPayload,
  CreateTreatmentPlanPayload,
  CreateWalkInPatientPayload,
  InviteStaffPayload,
  InviteStaffResponse,
  InvoiceListResponse,
  InvoiceRecord,
  InvoiceStatus,
  LoginResponse,
  OdontogramEntryRecord,
  OdontogramListResponse,
  PatientDuplicatesResponse,
  PatientFileCategory,
  PatientFileListResponse,
  PatientFileRecord,
  PatientFileSignedUrlResponse,
  PatientListResponse,
  PatientPortalInviteResponse,
  PatientRecord,
  PatientRegistrationPayload,
  PatientRegistrationResponse,
  PaymentRecord,
  RecordPaymentPayload,
  ReminderChannel,
  ReminderListResponse,
  ReminderRecord,
  ReminderStatus,
  ReminderType,
  StaffListResponse,
  ToothNotationSystem,
  TransitionAppointmentStatusPayload,
  TreatmentItemRecord,
  TreatmentPlanListResponse,
  TreatmentPlanRecord,
  TreatmentPlanStatus,
  UpdateAppointmentPayload,
  UpdateClinicSettingsPayload,
  UpdateClinicalNotePayload,
  UpdateLandingConfigPayload,
  UpdatePatientPayload,
  UpdateStaffMembershipPayload,
  UpdateStaffMembershipResponse,
  UpdateTreatmentItemPayload,
  UpdateTreatmentPlanPayload,
  VoidInvoicePayload,
} from '../types/api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

type UnauthorizedHandler = () => void

let unauthorizedHandler: UnauthorizedHandler | null = null
let unauthorizedInFlight = false

/**
 * Register a global callback invoked when an authenticated API request receives HTTP 401
 * (e.g. Sanctum token revoked server-side). Returns an unsubscribe function.
 */
export function registerUnauthorizedHandler(handler: UnauthorizedHandler | null): () => void {
  unauthorizedHandler = handler
  return () => {
    if (unauthorizedHandler === handler) {
      unauthorizedHandler = null
    }
  }
}

export function notifyUnauthorizedIfNeeded(
  status: number,
  hadBearerToken: boolean,
  path: string,
): void {
  if (status !== 401 || !hadBearerToken || !unauthorizedHandler || unauthorizedInFlight) {
    return
  }
  if (path.includes('/api/v1/auth/logout')) {
    return
  }
  unauthorizedInFlight = true
  try {
    unauthorizedHandler()
  } finally {
    queueMicrotask(() => {
      unauthorizedInFlight = false
    })
  }
}

export class ApiRequestError extends Error {
  status: number
  errors: Record<string, string[]>

  constructor(message: string, status: number, errors: Record<string, string[]> = {}) {
    super(message)
    this.name = 'ApiRequestError'
    this.status = status
    this.errors = errors
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  body?: unknown
  token?: string | null
  clinicSlug?: string | null
  idempotencyKey?: string
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`
  }
  if (options.clinicSlug) {
    headers['X-Clinic-Slug'] = options.clinicSlug
  }
  if (options.idempotencyKey) {
    headers['X-Idempotency-Key'] = options.idempotencyKey
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    // Never store authenticated or clinical API responses in browser HTTP cache
    cache: 'no-store',
  })

  const data = (await response.json().catch(() => ({}))) as T & ApiErrorPayload

  if (!response.ok) {
    notifyUnauthorizedIfNeeded(response.status, Boolean(options.token), path)
    throw new ApiRequestError(
      data.message ?? `Request failed with status ${response.status}`,
      response.status,
      data.errors ?? {},
    )
  }

  return data
}

const apiFetch = apiRequest

async function apiFetchFormData<T>(
  path: string,
  formData: FormData,
  options: { token?: string | null; clinicSlug?: string | null } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  }

  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`
  }
  if (options.clinicSlug) {
    headers['X-Clinic-Slug'] = options.clinicSlug
  }

  const response = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers,
    body: formData,
    cache: 'no-store',
  })

  const data = (await response.json().catch(() => ({}))) as T & ApiErrorPayload

  if (!response.ok) {
    notifyUnauthorizedIfNeeded(response.status, Boolean(options.token), path)
    throw new ApiRequestError(
      data.message ?? `Request failed with status ${response.status}`,
      response.status,
      data.errors ?? {},
    )
  }

  return data
}

export function fetchClinicLanding(clinicSlug: string): Promise<ClinicLandingResponse> {
  return apiFetch<ClinicLandingResponse>(`/api/v1/clinics/${encodeURIComponent(clinicSlug)}/landing`, {
    clinicSlug,
  })
}

export function registerPatient(
  clinicSlug: string,
  payload: PatientRegistrationPayload,
): Promise<PatientRegistrationResponse> {
  return apiFetch<PatientRegistrationResponse>(
    `/api/v1/clinics/${encodeURIComponent(clinicSlug)}/patients/register`,
    {
      method: 'POST',
      body: payload,
      clinicSlug,
    },
  )
}

export function loginUser(email: string, password: string): Promise<LoginResponse> {
  return apiFetch<LoginResponse>('/api/v1/auth/login', {
    method: 'POST',
    body: { email, password, device_name: 'ngititap-web-pwa' },
  })
}

export function logoutUser(token: string): Promise<{ message: string }> {
  return apiFetch<{ message: string }>('/api/v1/auth/logout', {
    method: 'POST',
    token,
  })
}

export function updateClinicLandingConfig(
  token: string,
  clinicSlug: string,
  payload: UpdateLandingConfigPayload,
): Promise<{ message: string; landing: ClinicLandingResponse['landing'] }> {
  return apiFetch<{ message: string; landing: ClinicLandingResponse['landing'] }>(
    '/api/v1/clinic/landing-config',
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function fetchClinicSettings(
  token: string,
  clinicSlug: string,
): Promise<ClinicSettingsResponse> {
  return apiFetch<ClinicSettingsResponse>('/api/v1/clinic/settings', {
    token,
    clinicSlug,
  })
}

export function updateClinicSettings(
  token: string,
  clinicSlug: string,
  payload: UpdateClinicSettingsPayload,
): Promise<{ message: string; clinic: ClinicSettingsRecord }> {
  return apiFetch<{ message: string; clinic: ClinicSettingsRecord }>('/api/v1/clinic/settings', {
    method: 'PATCH',
    body: payload,
    token,
    clinicSlug,
  })
}

export async function uploadClinicLogo(
  token: string,
  clinicSlug: string,
  file: File,
): Promise<{ message: string; logo_url: string; clinic: ClinicSettingsRecord }> {
  const formData = new FormData()
  formData.append('logo', file)

  const res = await fetch(`${API_BASE}/api/v1/clinic/logo`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      'X-Clinic-Slug': clinicSlug,
    },
    body: formData,
    cache: 'no-store',
  })

  const data = (await res.json().catch(() => ({}))) as {
    message?: string
    errors?: Record<string, string[]>
    logo_url?: string
    clinic?: ClinicSettingsRecord
  }

  if (!res.ok || !data.clinic) {
    notifyUnauthorizedIfNeeded(res.status, Boolean(token), '/api/v1/clinic/logo')
    throw new ApiRequestError(
      data.message ?? `Failed to upload clinic logo (${res.status})`,
      res.status,
      data.errors ?? {},
    )
  }

  return {
    message: data.message ?? 'Clinic logo updated.',
    logo_url: data.logo_url ?? data.clinic.logo_url ?? '',
    clinic: data.clinic,
  }
}

export function deleteClinicLogo(
  token: string,
  clinicSlug: string,
): Promise<{ message: string; logo_url: null; clinic: ClinicSettingsRecord }> {
  return apiFetch<{ message: string; logo_url: null; clinic: ClinicSettingsRecord }>(
    '/api/v1/clinic/logo',
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchClinicStaff(
  token: string,
  clinicSlug: string,
): Promise<StaffListResponse> {
  return apiFetch<StaffListResponse>('/api/v1/clinic/staff', {
    token,
    clinicSlug,
  })
}

export function inviteClinicStaff(
  token: string,
  clinicSlug: string,
  payload: InviteStaffPayload,
): Promise<InviteStaffResponse> {
  return apiFetch<InviteStaffResponse>('/api/v1/clinic/staff/invite', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function updateClinicStaffMembership(
  token: string,
  clinicSlug: string,
  membershipId: string,
  payload: UpdateStaffMembershipPayload,
): Promise<UpdateStaffMembershipResponse> {
  return apiFetch<UpdateStaffMembershipResponse>(
    `/api/v1/clinic/staff/${encodeURIComponent(membershipId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function fetchPatients(
  token: string,
  clinicSlug: string,
  params: { q?: string; archived?: 'exclude' | 'only' | 'with' } = {},
): Promise<PatientListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.archived && params.archived !== 'exclude') qs.set('archived', params.archived)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<PatientListResponse>(`/api/v1/patients${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createWalkInPatient(
  token: string,
  clinicSlug: string,
  payload: CreateWalkInPatientPayload,
  idempotencyKey?: string,
): Promise<{ message: string; patient: PatientRecord }> {
  return apiFetch<{ message: string; patient: PatientRecord }>('/api/v1/patients', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
    idempotencyKey,
  })
}

export function updatePatient(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: UpdatePatientPayload,
): Promise<{ message: string; patient: PatientRecord }> {
  return apiFetch<{ message: string; patient: PatientRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function archivePatient(
  token: string,
  clinicSlug: string,
  patientId: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(`/api/v1/patients/${encodeURIComponent(patientId)}`, {
    method: 'DELETE',
    token,
    clinicSlug,
  })
}

export function restorePatient(
  token: string,
  clinicSlug: string,
  patientId: string,
): Promise<{ message: string; patient: PatientRecord }> {
  return apiFetch<{ message: string; patient: PatientRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/restore`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function fetchPatientDuplicates(
  token: string,
  clinicSlug: string,
  params: {
    phone?: string
    first_name?: string
    last_name?: string
    birthdate?: string
    exclude_patient_id?: string
  },
): Promise<PatientDuplicatesResponse> {
  const qs = new URLSearchParams()
  if (params.phone && params.phone.trim()) qs.set('phone', params.phone.trim())
  if (params.first_name && params.first_name.trim()) qs.set('first_name', params.first_name.trim())
  if (params.last_name && params.last_name.trim()) qs.set('last_name', params.last_name.trim())
  if (params.birthdate && params.birthdate.trim()) qs.set('birthdate', params.birthdate.trim())
  if (params.exclude_patient_id) qs.set('exclude_patient_id', params.exclude_patient_id)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<PatientDuplicatesResponse>(`/api/v1/patients/duplicates${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createPatientPortalInvite(
  token: string,
  clinicSlug: string,
  patientId: string,
): Promise<PatientPortalInviteResponse> {
  return apiFetch<PatientPortalInviteResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/portal-invite`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function fetchMyPatientProfile(
  token: string,
  clinicSlug: string,
): Promise<{ patient: PatientRecord }> {
  return apiFetch<{ patient: PatientRecord }>('/api/v1/patient/me', {
    token,
    clinicSlug,
  })
}

export function fetchAppointments(
  token: string,
  clinicSlug: string,
  params: {
    date?: string
    dentist_user_id?: string
    status?: AppointmentStatus | ''
    visit_type?: AppointmentVisitType | ''
    patient_id?: string
  } = {},
): Promise<AppointmentListResponse> {
  const qs = new URLSearchParams()
  if (params.date) qs.set('date', params.date)
  if (params.dentist_user_id) qs.set('dentist_user_id', params.dentist_user_id)
  if (params.status) qs.set('status', params.status)
  if (params.visit_type) qs.set('visit_type', params.visit_type)
  if (params.patient_id) qs.set('patient_id', params.patient_id)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiFetch<AppointmentListResponse>(`/api/v1/appointments${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createAppointment(
  token: string,
  clinicSlug: string,
  payload: CreateAppointmentPayload,
  idempotencyKey?: string,
): Promise<{ message: string; appointment: AppointmentRecord }> {
  return apiFetch<{ message: string; appointment: AppointmentRecord }>('/api/v1/appointments', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
    idempotencyKey,
  })
}

export function updateAppointment(
  token: string,
  clinicSlug: string,
  appointmentId: string,
  payload: UpdateAppointmentPayload,
): Promise<{ message: string; appointment: AppointmentRecord }> {
  return apiFetch<{ message: string; appointment: AppointmentRecord }>(
    `/api/v1/appointments/${encodeURIComponent(appointmentId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function transitionAppointmentStatus(
  token: string,
  clinicSlug: string,
  appointmentId: string,
  payload: TransitionAppointmentStatusPayload,
  idempotencyKey?: string,
): Promise<{ message: string; appointment: AppointmentRecord }> {
  return apiFetch<{ message: string; appointment: AppointmentRecord }>(
    `/api/v1/appointments/${encodeURIComponent(appointmentId)}/status`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
      idempotencyKey,
    },
  )
}

export function deleteAppointment(
  token: string,
  clinicSlug: string,
  appointmentId: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(
    `/api/v1/appointments/${encodeURIComponent(appointmentId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchPatientOdontogram(
  token: string,
  clinicSlug: string,
  patientId: string,
  notation?: ToothNotationSystem,
): Promise<OdontogramListResponse> {
  const qs = notation ? `?notation=${encodeURIComponent(notation)}` : ''
  return apiFetch<OdontogramListResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/odontogram${qs}`,
    {
      token,
      clinicSlug,
    },
  )
}

export function createOdontogramEntry(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: CreateOdontogramEntryPayload,
  idempotencyKey?: string,
): Promise<{ message: string; entry: OdontogramEntryRecord }> {
  return apiFetch<{ message: string; entry: OdontogramEntryRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/odontogram`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
      idempotencyKey,
    },
  )
}

export function archiveOdontogramEntry(
  token: string,
  clinicSlug: string,
  patientId: string,
  entryId: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/odontogram/${encodeURIComponent(entryId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchInvoices(
  token: string,
  clinicSlug: string,
  params: { q?: string; status?: InvoiceStatus | 'all'; patient_id?: string } = {},
): Promise<InvoiceListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.patient_id) qs.set('patient_id', params.patient_id)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  return apiFetch<InvoiceListResponse>(`/api/v1/invoices${suffix}`, {
    token,
    clinicSlug,
  })
}

export function fetchInvoice(
  token: string,
  clinicSlug: string,
  invoiceId: string,
): Promise<{ invoice: InvoiceRecord }> {
  return apiFetch<{ invoice: InvoiceRecord }>(`/api/v1/invoices/${encodeURIComponent(invoiceId)}`, {
    token,
    clinicSlug,
  })
}

export function createInvoice(
  token: string,
  clinicSlug: string,
  payload: CreateInvoicePayload,
): Promise<{ message: string; invoice: InvoiceRecord }> {
  return apiFetch<{ message: string; invoice: InvoiceRecord }>('/api/v1/invoices', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function recordInvoicePayment(
  token: string,
  clinicSlug: string,
  invoiceId: string,
  payload: RecordPaymentPayload,
): Promise<{ message: string; payment: PaymentRecord; invoice: InvoiceRecord }> {
  return apiFetch<{ message: string; payment: PaymentRecord; invoice: InvoiceRecord }>(
    `/api/v1/invoices/${encodeURIComponent(invoiceId)}/payments`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function voidInvoice(
  token: string,
  clinicSlug: string,
  invoiceId: string,
  payload: VoidInvoicePayload,
): Promise<{ message: string; invoice: InvoiceRecord }> {
  return apiFetch<{ message: string; invoice: InvoiceRecord }>(
    `/api/v1/invoices/${encodeURIComponent(invoiceId)}/void`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function fetchPatientFiles(
  token: string,
  clinicSlug: string,
  patientId: string,
  category?: PatientFileCategory | 'all',
): Promise<PatientFileListResponse> {
  const qs = category && category !== 'all' ? `?category=${encodeURIComponent(category)}` : ''
  return apiFetch<PatientFileListResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/files${qs}`,
    {
      token,
      clinicSlug,
    },
  )
}

export function uploadPatientFile(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: {
    file: File
    category: PatientFileCategory
    notes?: string
  },
): Promise<{ message: string; file: PatientFileRecord }> {
  const formData = new FormData()
  formData.append('file', payload.file)
  formData.append('category', payload.category)
  if (payload.notes && payload.notes.trim()) {
    formData.append('notes', payload.notes.trim())
  }

  return apiFetchFormData<{ message: string; file: PatientFileRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/files`,
    formData,
    {
      token,
      clinicSlug,
    },
  )
}

export function fetchPatientFileSignedUrl(
  token: string,
  clinicSlug: string,
  patientId: string,
  fileId: string,
): Promise<PatientFileSignedUrlResponse> {
  return apiFetch<PatientFileSignedUrlResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/files/${encodeURIComponent(fileId)}/signed-url`,
    {
      token,
      clinicSlug,
    },
  )
}

export function archivePatientFile(
  token: string,
  clinicSlug: string,
  patientId: string,
  fileId: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/files/${encodeURIComponent(fileId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchTreatmentPlans(
  token: string,
  clinicSlug: string,
  patientId: string,
  status?: TreatmentPlanStatus | '',
): Promise<TreatmentPlanListResponse> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : ''
  return apiFetch<TreatmentPlanListResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans${qs}`,
    {
      token,
      clinicSlug,
    },
  )
}

export function createTreatmentPlan(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: CreateTreatmentPlanPayload,
): Promise<{ message: string; treatment_plan: TreatmentPlanRecord }> {
  return apiFetch<{ message: string; treatment_plan: TreatmentPlanRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function updateTreatmentPlan(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
  payload: UpdateTreatmentPlanPayload,
): Promise<{ message: string; treatment_plan: TreatmentPlanRecord }> {
  return apiFetch<{ message: string; treatment_plan: TreatmentPlanRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function approveTreatmentPlan(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
): Promise<{ message: string; treatment_plan: TreatmentPlanRecord }> {
  return apiFetch<{ message: string; treatment_plan: TreatmentPlanRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}/approve`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function archiveTreatmentPlan(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function createTreatmentItem(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
  payload: CreateTreatmentItemPayload,
): Promise<{ message: string; item: TreatmentItemRecord; treatment_plan: TreatmentPlanRecord }> {
  return apiFetch<{ message: string; item: TreatmentItemRecord; treatment_plan: TreatmentPlanRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}/items`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function updateTreatmentItem(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
  itemId: string,
  payload: UpdateTreatmentItemPayload,
): Promise<{ message: string; item: TreatmentItemRecord; treatment_plan: TreatmentPlanRecord }> {
  return apiFetch<{ message: string; item: TreatmentItemRecord; treatment_plan: TreatmentPlanRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function archiveTreatmentItem(
  token: string,
  clinicSlug: string,
  patientId: string,
  planId: string,
  itemId: string,
): Promise<{ message: string; treatment_plan: TreatmentPlanRecord }> {
  return apiFetch<{ message: string; treatment_plan: TreatmentPlanRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans/${encodeURIComponent(planId)}/items/${encodeURIComponent(itemId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchClinicalNotes(
  token: string,
  clinicSlug: string,
  patientId: string,
): Promise<ClinicalNoteListResponse> {
  return apiFetch<ClinicalNoteListResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/clinical-notes`,
    {
      token,
      clinicSlug,
    },
  )
}

export function createClinicalNote(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: CreateClinicalNotePayload,
): Promise<{ message: string; clinical_note: ClinicalNoteRecord }> {
  return apiFetch<{ message: string; clinical_note: ClinicalNoteRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/clinical-notes`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function updateClinicalNote(
  token: string,
  clinicSlug: string,
  patientId: string,
  noteId: string,
  payload: UpdateClinicalNotePayload,
): Promise<{ message: string; clinical_note: ClinicalNoteRecord }> {
  return apiFetch<{ message: string; clinical_note: ClinicalNoteRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/clinical-notes/${encodeURIComponent(noteId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function archiveClinicalNote(
  token: string,
  clinicSlug: string,
  patientId: string,
  noteId: string,
): Promise<{ message: string }> {
  return apiFetch<{ message: string }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/clinical-notes/${encodeURIComponent(noteId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchReminders(
  token: string,
  clinicSlug: string,
  params: {
    q?: string
    type?: ReminderType | 'all'
    status?: ReminderStatus | 'all'
    channel?: ReminderChannel | 'all'
    patient_id?: string
  } = {},
): Promise<ReminderListResponse> {
  const qs = new URLSearchParams()
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  if (params.type && params.type !== 'all') qs.set('type', params.type)
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.channel && params.channel !== 'all') qs.set('channel', params.channel)
  if (params.patient_id) qs.set('patient_id', params.patient_id)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiFetch<ReminderListResponse>(`/api/v1/reminders${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createReminder(
  token: string,
  clinicSlug: string,
  payload: CreateReminderPayload,
): Promise<{ message: string; reminder: ReminderRecord }> {
  return apiFetch<{ message: string; reminder: ReminderRecord }>('/api/v1/reminders', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function sendReminderNow(
  token: string,
  clinicSlug: string,
  reminderId: string,
): Promise<{ message: string; reminder: ReminderRecord }> {
  return apiFetch<{ message: string; reminder: ReminderRecord }>(
    `/api/v1/reminders/${encodeURIComponent(reminderId)}/send-now`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function cancelReminder(
  token: string,
  clinicSlug: string,
  reminderId: string,
): Promise<{ message: string; reminder: ReminderRecord }> {
  return apiFetch<{ message: string; reminder: ReminderRecord }>(
    `/api/v1/reminders/${encodeURIComponent(reminderId)}/cancel`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}
