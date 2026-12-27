/**
 * Centralized tenant-scoped TanStack Query key factory.
 *
 * Every key is unconditionally prefixed with `['clinic', clinicSlug, ...]` to
 * prevent cross-tenant cache bleed on shared clinic tablets and multi-clinic accounts.
 */
export function clinicQueryKeys(clinicSlug: string) {
  return {
    root: ['clinic', clinicSlug] as const,
    landing: ['clinic', clinicSlug, 'landing'] as const,
    settings: ['clinic', clinicSlug, 'settings'] as const,
    staff: ['clinic', clinicSlug, 'staff'] as const,
    dentists: ['clinic', clinicSlug, 'dentists'] as const,
    overview: ['clinic', clinicSlug, 'overview'] as const,
    patients: ['clinic', clinicSlug, 'patients'] as const,
    patientsList: (q: string, archived: 'exclude' | 'only' | 'with') =>
      ['clinic', clinicSlug, 'patients', q, archived] as const,
    patientDuplicates: (params: {
      phone?: string
      first_name?: string
      last_name?: string
      birthdate?: string
    }) => ['clinic', clinicSlug, 'patients', 'duplicates', params] as const,
    appointments: ['clinic', clinicSlug, 'appointments'] as const,
    appointmentsList: (filters: Record<string, string | undefined>) =>
      ['clinic', clinicSlug, 'appointments', filters] as const,
    odontogram: (patientId: string) => ['clinic', clinicSlug, 'odontogram', patientId] as const,
    treatmentPlans: (patientId: string) =>
      ['clinic', clinicSlug, 'treatment-plans', patientId] as const,
    clinicalNotes: (patientId: string) =>
      ['clinic', clinicSlug, 'clinical-notes', patientId] as const,
    patientFiles: (patientId: string) =>
      ['clinic', clinicSlug, 'patient-files', patientId] as const,
    invoices: ['clinic', clinicSlug, 'invoices'] as const,
    reminders: ['clinic', clinicSlug, 'reminders'] as const,
    inventory: ['clinic', clinicSlug, 'inventory'] as const,
    labCases: ['clinic', clinicSlug, 'lab-cases'] as const,
    consents: ['clinic', clinicSlug, 'consents'] as const,
    notifications: ['clinic', clinicSlug, 'notifications'] as const,
    auditLogs: ['clinic', clinicSlug, 'audit-logs'] as const,
    auditLogsList: (filters: Record<string, string | number | undefined>) =>
      ['clinic', clinicSlug, 'audit-logs', filters] as const,
    patientAuditTimeline: (patientId: string) =>
      ['clinic', clinicSlug, 'audit-logs', 'patient', patientId] as const,
  }
}
