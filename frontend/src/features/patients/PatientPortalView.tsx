import { useQuery } from '@tanstack/react-query'
import { Calendar, Phone, ShieldCheck, UserRound } from 'lucide-react'
import { fetchMyPatientProfile } from '../../lib/api'
import { AllergyAlertBanner } from './AllergyAlertBanner'

interface PatientPortalViewProps {
  token: string
  clinicSlug: string
  clinicName: string
}

/**
 * Dedicated Patient Portal view rendered inside Zone 3 (`/app`) when the
 * signed-in member's role in the active clinic is `patient`.
 */
export function PatientPortalView({ token, clinicSlug, clinicName }: PatientPortalViewProps) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patient', 'me'],
    queryFn: () => fetchMyPatientProfile(token, clinicSlug),
  })

  if (isLoading) {
    return <p className="text-sm text-slate-500">Loading your patient chart…</p>
  }

  if (isError || !data) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error instanceof Error ? error.message : 'Unable to load your patient profile.'}
      </div>
    )
  }

  const { patient } = data

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-100 pb-4">
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Patient Portal · {clinicName}
        </p>
        <h1 className="mt-1 text-2xl font-bold text-slate-900">
          {patient.first_name} {patient.last_name}
        </h1>
      </div>

      <AllergyAlertBanner allergies={patient.life_threatening_allergies} />

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
          <p className="font-semibold text-slate-800 flex items-center gap-1.5">
            <UserRound className="h-4 w-4 text-slate-500" aria-hidden="true" />
            Demographics
          </p>
          <p className="text-slate-600">
            Birthdate: <strong className="text-slate-900">{patient.birthdate ?? '—'}</strong>
          </p>
          <p className="text-slate-600 capitalize">
            Sex: <strong className="text-slate-900">{patient.sex.replaceAll('_', ' ')}</strong>
          </p>
          {patient.guardian_name && (
            <p className="text-slate-600">
              Guardian: <strong className="text-slate-900">{patient.guardian_name}</strong>
            </p>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2 text-sm">
          <p className="font-semibold text-slate-800 flex items-center gap-1.5">
            <Phone className="h-4 w-4 text-slate-500" aria-hidden="true" />
            Contact &amp; Privacy Consent
          </p>
          <p className="text-slate-600">
            Mobile: <strong className="text-slate-900">{patient.phone}</strong>
          </p>
          <p className="text-slate-600">
            Email: <strong className="text-slate-900">{patient.email ?? '—'}</strong>
          </p>
          {patient.consents.length > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-emerald-700 pt-1">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              RA 10173 Consent ({patient.consents[0].consent_version}) recorded
            </p>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-xs text-slate-600 flex items-center gap-3">
        <Calendar className="h-5 w-5 text-slate-400 shrink-0" aria-hidden="true" />
        <span>
          Your upcoming dental appointments, treatment plans, and receipts will appear here as your
          clinic activates each module.
        </span>
      </div>
    </div>
  )
}
