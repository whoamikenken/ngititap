import type {
  AppointmentStatus,
  AppointmentVisitType,
  ClinicRole,
} from '../../types/api'

export type DentistPortalTab =
  | 'dashboard'
  | 'schedule'
  | 'patients'
  | 'odontogram'
  | 'commissions'

export interface DashboardAppointmentSummary {
  id: string
  patient_id: string
  patient_name: string | null
  dentist_user_id: string | null
  dentist_name: string | null
  chair_label: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  status: AppointmentStatus
  visit_type: AppointmentVisitType
  notes: string | null
  life_threatening_allergies?: string[] | null
}

export interface DentistOverviewResponse {
  patients: {
    active_count: number
    archived_count: number
    patient_cap: number
    plan_tier: string
  }
  today: {
    date: string
    appointments_total: number
    checked_in_count: number
    in_chair_count: number
    completed_count: number
    walk_in_count: number
    upcoming: DashboardAppointmentSummary[]
  }
  financial: {
    today_collected_centavos: number
    month_collected_centavos: number
    outstanding_ar_centavos: number
    month_billed_centavos: number
  }
  my_today: {
    assigned_appointments_count: number
    next_appointment: DashboardAppointmentSummary | null
    month_completed_count: number
  }
}

export interface MyCommissionPractitioner {
  user_id: string
  name: string | null
  role: ClinicRole
  specialty: string | null
  prc_license_number: string | null
  chair_assignment: string | null
  commission_rate_bps: number
  completed_visits: number
  gross_collections_centavos: number
  commission_centavos: number
}

export interface MyCommissionCompletedAppointment {
  id: string
  patient_id: string
  patient_name: string | null
  chair_label: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  visit_type: AppointmentVisitType
  notes: string | null
}

export interface MyCommissionsResponse {
  period: {
    from: string
    to: string
  }
  practitioner: MyCommissionPractitioner
  completed_appointments: MyCommissionCompletedAppointment[]
}
