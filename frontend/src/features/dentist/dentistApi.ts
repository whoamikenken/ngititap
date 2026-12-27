import { apiRequest } from '../../lib/api'
import type {
  AppointmentListResponse,
  AppointmentRecord,
  AppointmentStatus,
  ClinicalNoteListResponse,
  ClinicalNoteRecord,
  CreateClinicalNotePayload,
  PatientListResponse,
  TreatmentPlanListResponse,
} from '../../types/api'
import type { DentistOverviewResponse, MyCommissionsResponse } from './dentistTypes'

export async function fetchDentistOverview(
  token: string,
  clinicSlug: string,
): Promise<DentistOverviewResponse> {
  return apiRequest<DentistOverviewResponse>('/api/v1/dashboard/overview', {
    token,
    clinicSlug,
  })
}

export async function fetchDentistAppointments(
  token: string,
  clinicSlug: string,
  params: { date: string; dentistUserId?: string | null },
): Promise<AppointmentListResponse> {
  const query = new URLSearchParams()
  if (params.date) {
    query.set('date', params.date)
  }
  if (params.dentistUserId) {
    query.set('dentist_user_id', params.dentistUserId)
  }

  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<AppointmentListResponse>(`/api/v1/appointments${suffix}`, {
    token,
    clinicSlug,
  })
}

export async function transitionDentistAppointmentStatus(
  token: string,
  clinicSlug: string,
  appointmentId: string,
  status: AppointmentStatus,
): Promise<{ message: string; appointment: AppointmentRecord }> {
  return apiRequest<{ message: string; appointment: AppointmentRecord }>(
    `/api/v1/appointments/${encodeURIComponent(appointmentId)}/status`,
    {
      method: 'PATCH',
      body: { status },
      token,
      clinicSlug,
    },
  )
}

export async function fetchDentistPatients(
  token: string,
  clinicSlug: string,
  search?: string,
): Promise<PatientListResponse> {
  const query = new URLSearchParams()
  if (search && search.trim() !== '') {
    query.set('q', search.trim())
  }
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<PatientListResponse>(`/api/v1/patients${suffix}`, {
    token,
    clinicSlug,
  })
}

export async function fetchDentistPatientTreatmentPlans(
  token: string,
  clinicSlug: string,
  patientId: string,
): Promise<TreatmentPlanListResponse> {
  return apiRequest<TreatmentPlanListResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/treatment-plans`,
    {
      token,
      clinicSlug,
    },
  )
}

export async function fetchDentistPatientClinicalNotes(
  token: string,
  clinicSlug: string,
  patientId: string,
): Promise<ClinicalNoteListResponse> {
  return apiRequest<ClinicalNoteListResponse>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/clinical-notes`,
    {
      token,
      clinicSlug,
    },
  )
}

export async function createDentistPatientClinicalNote(
  token: string,
  clinicSlug: string,
  patientId: string,
  payload: CreateClinicalNotePayload,
): Promise<{ message: string; clinical_note: ClinicalNoteRecord }> {
  return apiRequest<{ message: string; clinical_note: ClinicalNoteRecord }>(
    `/api/v1/patients/${encodeURIComponent(patientId)}/clinical-notes`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export async function fetchMyCommissions(
  token: string,
  clinicSlug: string,
  params: { from?: string; to?: string } = {},
): Promise<MyCommissionsResponse> {
  const query = new URLSearchParams()
  if (params.from) {
    query.set('from', params.from)
  }
  if (params.to) {
    query.set('to', params.to)
  }
  const suffix = query.toString() ? `?${query.toString()}` : ''
  return apiRequest<MyCommissionsResponse>(`/api/v1/reports/my-commissions${suffix}`, {
    token,
    clinicSlug,
  })
}
