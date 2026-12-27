import { ApiRequestError, apiRequest } from '../../lib/api'
import type { ApiErrorPayload } from '../../types/api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export type StaffRole = 'owner' | 'associate_dentist' | 'hygienist' | 'receptionist'

export type AvailabilityDay = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun'

export const AVAILABILITY_DAYS: AvailabilityDay[] = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
]

export const STAFF_ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Clinic Owner / Dentist',
  associate_dentist: 'Associate Dentist',
  hygienist: 'Dental Hygienist',
  receptionist: 'Front Desk / Receptionist',
}

export interface AvailabilitySlot {
  day: AvailabilityDay
  start: string
  end: string
}

export interface StaffRosterMember {
  id: string
  clinic_id: string
  user_id: string
  role: StaffRole
  is_active: boolean
  prc_license_number: string | null
  specialty: string | null
  commission_rate_bps: number
  chair_assignment: string | null
  avatar_url?: string | null
  availability_json: AvailabilitySlot[]
  user: {
    id: string
    name: string
    email: string
    phone: string | null
  } | null
  created_at: string | null
  updated_at: string | null
}

export interface StaffRosterResponse {
  data: StaffRosterMember[]
  meta: {
    total: number
    active_count: number
    active_owner_count: number
  }
}

export interface ClinicDentistRecord {
  user_id: string
  name: string | null
  role: StaffRole
  specialty: string | null
  prc_license_number: string | null
  chair_assignment: string | null
  avatar_url?: string | null
  availability_json: AvailabilitySlot[]
}

export interface ClinicDentistsResponse {
  data: ClinicDentistRecord[]
  meta: {
    total: number
  }
}

export interface InviteStaffRequestPayload {
  name: string
  email: string
  role: StaffRole
  phone?: string | null
  password?: string | null
  prc_license_number?: string | null
  specialty?: string | null
  commission_rate_bps?: number
  chair_assignment?: string | null
  availability_json?: AvailabilitySlot[]
}

export interface InviteStaffRequestResponse {
  message: string
  staff: StaffRosterMember
  user_created: boolean
  reactivated: boolean
  temporary_password: string | null
}

export interface UpdateStaffProfilePayload {
  role?: StaffRole
  is_active?: boolean
  prc_license_number?: string | null
  specialty?: string | null
  commission_rate_bps?: number
  chair_assignment?: string | null
  availability_json?: AvailabilitySlot[]
}

export interface UpdateStaffProfileResponse {
  message: string
  staff: StaffRosterMember
  meta: {
    active_owner_count: number
  }
}

export function fetchStaffRoster(
  token: string,
  clinicSlug: string,
): Promise<StaffRosterResponse> {
  return apiRequest<StaffRosterResponse>('/api/v1/clinic/staff', {
    token,
    clinicSlug,
  })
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

export function inviteStaffMember(
  token: string,
  clinicSlug: string,
  payload: InviteStaffRequestPayload,
): Promise<InviteStaffRequestResponse> {
  return apiRequest<InviteStaffRequestResponse>('/api/v1/clinic/staff/invite', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function updateStaffProfile(
  token: string,
  clinicSlug: string,
  membershipId: string,
  payload: UpdateStaffProfilePayload,
): Promise<UpdateStaffProfileResponse> {
  return apiRequest<UpdateStaffProfileResponse>(
    `/api/v1/clinic/staff/${encodeURIComponent(membershipId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function formatCommissionRate(bps: number): string {
  const pct = bps / 100
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/0$/, '')}%`
}

export function bpsToPercentInput(bps: number): string {
  const pct = bps / 100
  return Number.isInteger(pct) ? String(pct) : pct.toFixed(2).replace(/0$/, '')
}

export function percentInputToBps(input: string): number {
  const parsed = Number.parseFloat(input)
  if (!Number.isFinite(parsed) || parsed <= 0) return 0
  return Math.min(10000, Math.max(0, Math.round(parsed * 100)))
}

export function isPractitionerRole(role: StaffRole): boolean {
  return role === 'owner' || role === 'associate_dentist' || role === 'hygienist'
}

export interface UploadStaffAvatarResponse {
  message: string
  avatar_url: string
  staff: StaffRosterMember
}

export async function uploadStaffAvatar(
  token: string,
  clinicSlug: string,
  membershipId: string,
  file: File,
): Promise<UploadStaffAvatarResponse> {
  const formData = new FormData()
  formData.append('avatar', file)

  const response = await fetch(
    `${API_BASE}/api/v1/clinic/staff/${encodeURIComponent(membershipId)}/avatar`,
    {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Clinic-Slug': clinicSlug,
      },
      body: formData,
      cache: 'no-store',
    },
  )

  const data = (await response.json().catch(() => ({}))) as UploadStaffAvatarResponse &
    ApiErrorPayload

  if (!response.ok) {
    throw new ApiRequestError(
      data.message ?? `Avatar upload failed with status ${response.status}`,
      response.status,
      data.errors ?? {},
    )
  }

  return data
}
