import { apiRequest } from '../../lib/api'

export interface OverviewUpcomingAppointment {
  id: string
  patient_id: string
  patient_name: string | null
  life_threatening_allergies?: string[]
  dentist_user_id: string | null
  dentist_name: string | null
  chair_label: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  status: 'scheduled' | 'checked_in' | 'in_chair' | 'completed' | 'cancelled' | 'no_show'
  visit_type: 'appointment' | 'walk_in'
  notes: string | null
}

export interface OverviewAuditActivity {
  id: string
  action: string
  actor_name: string
  created_at: string | null
  auditable_type: string
  auditable_id: string | null
}

export interface DashboardOverviewResponse {
  patients: {
    active_count: number
    archived_count: number
    patient_cap: number | null
    plan_tier: string
  }
  today: {
    date: string
    appointments_total: number
    checked_in_count: number
    in_chair_count: number
    completed_count: number
    walk_in_count: number
    upcoming: OverviewUpcomingAppointment[]
  }
  financial: {
    today_collected_centavos: number
    month_collected_centavos: number
    outstanding_ar_centavos: number
    month_billed_centavos: number
  }
  reminders: {
    pending_count: number
    due_now_count: number
  }
  inventory: {
    low_stock_count: number
    total_items: number
  }
  lab_cases: {
    active_count: number
    overdue_count: number
  }
  consents: {
    total_consents: number
    patients_missing_consent_count: number
  }
  recent_activity: OverviewAuditActivity[]
  my_today: {
    assigned_appointments_count: number
    next_appointment: OverviewUpcomingAppointment | null
    month_completed_count: number
  }
  sidebar_counts?: {
    patients_count: number
    active_queue_count: number
    pending_reminders_count: number
    low_stock_count: number
    pending_consents_count: number
    pending_approval_count: number
  }
}

export function fetchDashboardOverview(
  token: string,
  clinicSlug: string,
): Promise<DashboardOverviewResponse> {
  return apiRequest<DashboardOverviewResponse>('/api/v1/dashboard/overview', {
    token,
    clinicSlug,
  })
}

export function transitionOverviewAppointmentStatus(
  token: string,
  clinicSlug: string,
  appointmentId: string,
  status: OverviewUpcomingAppointment['status'],
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/api/v1/appointments/${encodeURIComponent(appointmentId)}/status`,
    {
      method: 'PATCH',
      body: { status },
      token,
      clinicSlug,
    },
  )
}

export function formatPhpCentavos(centavos: number): string {
  const isNegative = centavos < 0
  const abs = Math.abs(Math.round(centavos))
  const pesos = Math.floor(abs / 100)
  const remainder = abs % 100
  const formattedPesos = pesos.toLocaleString('en-PH')
  const formattedCents = String(remainder).padStart(2, '0')
  return `${isNegative ? '-' : ''}₱${formattedPesos}.${formattedCents}`
}

export function formatTimeRange(startIso: string | null, endIso: string | null): string {
  if (!startIso) return 'TBD'
  const start = new Date(startIso)
  if (Number.isNaN(start.getTime())) return 'TBD'
  const opts: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }
  const startText = start.toLocaleTimeString('en-PH', opts)
  if (!endIso) return startText
  const end = new Date(endIso)
  if (Number.isNaN(end.getTime())) return startText
  return `${startText} – ${end.toLocaleTimeString('en-PH', opts)}`
}

export function formatAuditTimestamp(iso: string | null): string {
  if (!iso) return 'Just now'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export function formatActionLabel(action: string): string {
  return action
    .replace(/\./g, ' · ')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

export function formatPlanTier(tier: string): string {
  return tier
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}
