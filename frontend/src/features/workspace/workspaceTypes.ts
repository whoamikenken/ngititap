import type { ClinicRole, ToothNotationSystem } from '../../types/api'

export type WorkspaceTab =
  | 'overview'
  | 'patients'
  | 'schedule'
  | 'odontogram'
  | 'treatments'
  | 'billing'
  | 'inventory'
  | 'reports'
  | 'consents'
  | 'reminders'
  | 'roster'
  | 'settings'

export type PortalMode = 'admin' | 'dentist'

export interface WorkspaceModuleViewProps {
  token: string
  clinicId: string
  clinicSlug: string
  clinicName: string
  role: ClinicRole
  currentUserId: string
  currentUserName: string
  defaultToothNotation: ToothNotationSystem
  onNavigateTab: (tab: WorkspaceTab) => void
  onOpenPatientChart: (patientId: string, targetTab?: 'odontogram' | 'treatments') => void
  onOpenNewAppointment?: () => void
}
