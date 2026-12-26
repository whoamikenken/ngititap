import type { ClinicRole } from '../../types/api'

export const CLINICAL_STAFF_ROLES: readonly ClinicRole[] = [
  'owner',
  'associate_dentist',
  'hygienist',
]

export function canAccessClinicalSoapNotes(role: ClinicRole): boolean {
  return CLINICAL_STAFF_ROLES.includes(role)
}

export function canMutateTreatmentPlans(role: ClinicRole): boolean {
  return CLINICAL_STAFF_ROLES.includes(role)
}
