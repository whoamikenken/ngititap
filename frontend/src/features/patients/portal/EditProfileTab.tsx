import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, CheckCircle2, Save } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { ApiRequestError } from '../../../lib/api'
import type { PatientRecord } from '../../../types/api'
import { updatePatientSelfProfile } from './types'

interface EditProfileTabProps {
  token: string
  clinicSlug: string
  patient: PatientRecord
}

const MEDICAL_CONDITION_FLAGS = [
  { key: 'hypertension', label: 'Hypertension (High Blood Pressure)' },
  { key: 'diabetes', label: 'Diabetes Mellitus' },
  { key: 'asthma', label: 'Asthma / Respiratory Condition' },
  { key: 'heart_disease', label: 'Heart Condition' },
  { key: 'bleeding_disorder', label: 'Bleeding / Clotting Disorder' },
] as const

function parseCommaList(raw: string): string[] {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export function EditProfileTab({ token, clinicSlug, patient }: EditProfileTabProps) {
  const queryClient = useQueryClient()
  const existingHistory = patient.medical_history_json ?? {}

  const [phone, setPhone] = useState(patient.phone ?? '')
  const [email, setEmail] = useState(patient.email ?? '')
  const [guardianName, setGuardianName] = useState(patient.guardian_name ?? '')
  const [allergiesInput, setAllergiesInput] = useState(
    (patient.life_threatening_allergies ?? []).join(', '),
  )
  const [conditions, setConditions] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {}
    for (const flag of MEDICAL_CONDITION_FLAGS) {
      initial[flag.key] = Boolean(existingHistory[flag.key])
    }
    return initial
  })
  const [medicalNotes, setMedicalNotes] = useState<string>(
    typeof existingHistory.notes === 'string' ? existingHistory.notes : '',
  )
  const [successMessage, setSuccessMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: () => {
      const mergedMedicalHistory: Record<string, unknown> = {
        ...existingHistory,
        ...conditions,
        notes: medicalNotes.trim() || null,
      }

      return updatePatientSelfProfile(token, clinicSlug, {
        phone: phone.trim(),
        email: email.trim() || null,
        guardian_name: guardianName.trim() || null,
        life_threatening_allergies: parseCommaList(allergiesInput),
        medical_history_json: mergedMedicalHistory,
      })
    },
    onMutate: () => {
      setSuccessMessage(null)
      setErrorMessage(null)
    },
    onSuccess: (res) => {
      setSuccessMessage(res.message || 'Patient profile updated.')
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patient', 'me'],
      })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const detail = Object.values(err.errors).flat().join(' ')
        setErrorMessage(detail ? `${err.message} ${detail}` : err.message)
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to save profile changes.')
      }
    },
  })

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    saveMutation.mutate()
  }

  const parsedAllergies = parseCommaList(allergiesInput)

  return (
    <form onSubmit={handleSubmit} className="hc-card p-5 sm:p-6 space-y-6">
      <div>
        <p
          className="text-xs font-semibold uppercase tracking-[0.14em]"
          style={{ color: 'var(--hc-secondary)' }}
        >
          Demographics &amp; Medical Intake
        </p>
        <h2
          className="hc-font-display mt-1 text-2xl font-semibold"
          style={{ color: 'var(--hc-on-surface)' }}
        >
          Edit My Profile
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
          Keep your Philippine mobile number, guardian contact, allergies, and medical history
          up-to-date for safe chairside care.
        </p>
      </div>

      {successMessage && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{ backgroundColor: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)' }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {successMessage}
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
        >
          <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {errorMessage}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="profile-phone"
            className="block text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Mobile Number (+63)
          </label>
          <input
            id="profile-phone"
            type="tel"
            required
            placeholder="+639171234567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className="hc-font-mono w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="profile-email"
            className="block text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Email Address
          </label>
          <input
            id="profile-email"
            type="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="profile-guardian"
          className="block text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--hc-on-muted)' }}
        >
          Guardian / Emergency Contact Name (Optional)
        </label>
        <input
          id="profile-guardian"
          type="text"
          maxLength={160}
          placeholder="e.g., Elena Cruz (Mother)"
          value={guardianName}
          onChange={(e) => setGuardianName(e.target.value)}
          className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        />
      </div>

      {/* Life-Threatening Allergies */}
      <div className="space-y-2">
        <label
          htmlFor="profile-allergies"
          className="block text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--hc-error)' }}
        >
          Life-Threatening Allergies (comma-separated)
        </label>
        <input
          id="profile-allergies"
          type="text"
          placeholder="e.g., Penicillin, Latex, Lidocaine"
          value={allergiesInput}
          onChange={(e) => setAllergiesInput(e.target.value)}
          className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        />
        {parsedAllergies.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {parsedAllergies.map((allergy) => (
              <span
                key={allergy}
                className="rounded-full bg-red-600 px-2.5 py-0.5 text-[11px] font-bold text-white"
              >
                {allergy}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Medical History Checkboxes + Notes */}
      <fieldset className="space-y-3">
        <legend
          className="text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--hc-on-muted)' }}
        >
          Medical History Conditions
        </legend>
        <div className="grid gap-2.5 sm:grid-cols-2">
          {MEDICAL_CONDITION_FLAGS.map((flag) => (
            <label
              key={flag.key}
              className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm cursor-pointer"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                border: '1px solid var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              <input
                type="checkbox"
                checked={Boolean(conditions[flag.key])}
                onChange={(e) =>
                  setConditions((prev) => ({
                    ...prev,
                    [flag.key]: e.target.checked,
                  }))
                }
                className="h-4 w-4 rounded"
                style={{ accentColor: 'var(--hc-primary)' }}
              />
              <span>{flag.label}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="space-y-1.5">
        <label
          htmlFor="profile-medical-notes"
          className="block text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--hc-on-muted)' }}
        >
          Additional Medical History &amp; Current Medications
        </label>
        <textarea
          id="profile-medical-notes"
          rows={3}
          placeholder="List current maintenance medications, recent surgeries, or special dental precautions…"
          value={medicalNotes}
          onChange={(e) => setMedicalNotes(e.target.value)}
          className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        />
      </div>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={saveMutation.isPending}
          className="hc-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold sm:w-auto disabled:opacity-60"
        >
          <Save className="h-4 w-4" aria-hidden="true" />
          {saveMutation.isPending ? 'Saving Profile…' : 'Save Profile Changes'}
        </button>
      </div>
    </form>
  )
}
