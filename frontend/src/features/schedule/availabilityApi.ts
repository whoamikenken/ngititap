import { apiRequest } from '../../lib/api'
import type { AppointmentRecord } from '../../types/api'

export interface AvailableSlotItem {
  start: string
  end: string
  local_start: string
  local_end: string
  label: string
  dentist_user_ids: string[]
}

export interface AvailableSlotsResponse {
  date: string
  timezone: string
  duration_minutes: number
  step_minutes: number
  dentist_user_id: string | null
  has_configured_schedule: boolean
  slots: AvailableSlotItem[]
}

export interface FetchAvailableSlotsParams {
  date: string
  dentist_user_id?: string | null
  duration_minutes?: number
  step_minutes?: number
}

export type RecurrenceFrequency = 'weekly' | 'monthly'

export interface RecurrenceRule {
  frequency: RecurrenceFrequency
  interval: number
  count: number
}

export interface CreateAppointmentSeriesPayload {
  patient_id: string
  dentist_user_id?: string | null
  chair_label?: string | null
  scheduled_start: string
  scheduled_end: string
  frequency: RecurrenceFrequency
  interval: number
  count: number
  notes?: string | null
  create_braces_reminders?: boolean
}

export interface AppointmentSeriesResponse {
  message: string
  appointment_series_id: string
  recurrence_rule: RecurrenceRule
  reminders_created: number
  data: AppointmentRecord[]
}

export interface CancelAppointmentSeriesResponse {
  message: string
  appointment_series_id: string
  scope: 'future' | 'all'
  cancelled_count: number
  cancelled_appointment_ids: string[]
  cancelled_reminders_count: number
}

export interface ClinicBlockedTimeRecord {
  id: string
  clinic_id: string
  dentist_user_id: string | null
  dentist: {
    id: string
    name: string
  } | null
  starts_at: string
  ends_at: string
  reason: string
  created_at: string | null
  updated_at: string | null
}

export interface ClinicBlockedTimesResponse {
  data: ClinicBlockedTimeRecord[]
  meta: {
    total: number
    timezone: string
  }
}

export interface CreateClinicBlockedTimePayload {
  dentist_user_id?: string | null
  starts_at: string
  ends_at: string
  reason: string
}

export function availableSlotsQueryKey(
  clinicSlug: string,
  date: string,
  dentistUserId?: string | null,
  durationMinutes = 45,
) {
  return [
    'clinic',
    clinicSlug,
    'appointments',
    'available-slots',
    date,
    dentistUserId || 'any',
    durationMinutes,
  ] as const
}

export function blockedTimesQueryKey(clinicSlug: string) {
  return ['clinic', clinicSlug, 'blocked-times'] as const
}

export function fetchAvailableSlots(
  token: string,
  clinicSlug: string,
  params: FetchAvailableSlotsParams,
): Promise<AvailableSlotsResponse> {
  const qs = new URLSearchParams()
  qs.set('date', params.date)
  if (params.dentist_user_id) {
    qs.set('dentist_user_id', params.dentist_user_id)
  }
  if (params.duration_minutes !== undefined) {
    qs.set('duration_minutes', String(params.duration_minutes))
  }
  if (params.step_minutes !== undefined) {
    qs.set('step_minutes', String(params.step_minutes))
  }

  return apiRequest<AvailableSlotsResponse>(
    `/api/v1/appointments/available-slots?${qs.toString()}`,
    {
      token,
      clinicSlug,
    },
  )
}

export function createAppointmentSeries(
  token: string,
  clinicSlug: string,
  payload: CreateAppointmentSeriesPayload,
  idempotencyKey?: string,
): Promise<AppointmentSeriesResponse> {
  return apiRequest<AppointmentSeriesResponse>('/api/v1/appointments/series', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
    idempotencyKey,
  })
}

export function cancelAppointmentSeries(
  token: string,
  clinicSlug: string,
  seriesId: string,
  scope: 'future' | 'all' = 'future',
): Promise<CancelAppointmentSeriesResponse> {
  return apiRequest<CancelAppointmentSeriesResponse>(
    `/api/v1/appointments/series/${encodeURIComponent(seriesId)}?scope=${encodeURIComponent(scope)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function fetchClinicBlockedTimes(
  token: string,
  clinicSlug: string,
  params?: { from?: string; to?: string; dentist_user_id?: string },
): Promise<ClinicBlockedTimesResponse> {
  const qs = new URLSearchParams()
  if (params?.from) qs.set('from', params.from)
  if (params?.to) qs.set('to', params.to)
  if (params?.dentist_user_id) qs.set('dentist_user_id', params.dentist_user_id)
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<ClinicBlockedTimesResponse>(`/api/v1/clinic/blocked-times${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createClinicBlockedTime(
  token: string,
  clinicSlug: string,
  payload: CreateClinicBlockedTimePayload,
): Promise<{ message: string; blocked_time: ClinicBlockedTimeRecord }> {
  return apiRequest<{ message: string; blocked_time: ClinicBlockedTimeRecord }>(
    '/api/v1/clinic/blocked-times',
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function deleteClinicBlockedTime(
  token: string,
  clinicSlug: string,
  blockedTimeId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/api/v1/clinic/blocked-times/${encodeURIComponent(blockedTimeId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}
