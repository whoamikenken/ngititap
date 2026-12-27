import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, CheckCircle2, Download, FileCheck2, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { SkeletonBlock } from '../../../components/SkeletonBlock'
import { ApiRequestError } from '../../../lib/api'
import type { PatientRecord } from '../../../types/api'
import {
  fetchPatientPortalConsents,
  formatDateTimeShort,
  renewPatientPortalConsent,
} from './types'

interface DigitalConsentTabProps {
  token: string
  clinicSlug: string
  clinicName: string
  patient: PatientRecord
}

export function DigitalConsentTab({
  token,
  clinicSlug,
  clinicName,
  patient,
}: DigitalConsentTabProps) {
  const queryClient = useQueryClient()
  const [consentChecked, setConsentChecked] = useState(false)
  const [allergiesText, setAllergiesText] = useState(
    (patient.life_threatening_allergies ?? []).join(', '),
  )
  const [intakeUpdateNote, setIntakeUpdateNote] = useState('')
  const [formError, setFormError] = useState<string | null>(null)
  const [formSuccess, setFormSuccess] = useState<string | null>(null)

  const consentsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'patient', 'me', 'consents'],
    queryFn: () => fetchPatientPortalConsents(token, clinicSlug),
    staleTime: 60_000,
  })

  const renewMutation = useMutation({
    mutationFn: () => {
      const allergies = allergiesText
        .split(',')
        .map((item) => item.trim())
        .filter((item) => item.length > 0)

      return renewPatientPortalConsent(token, clinicSlug, {
        ra_10173_privacy_consent: consentChecked,
        consent_version: 'ra10173-v1.0',
        life_threatening_allergies: allergies,
        ...(intakeUpdateNote.trim()
          ? {
              medical_history_updates: {
                latest_intake_note: intakeUpdateNote.trim(),
              },
            }
          : {}),
      })
    },
    onMutate: () => {
      setFormError(null)
      setFormSuccess(null)
    },
    onSuccess: (res) => {
      setFormSuccess(res.message || 'RA 10173 digital consent recorded successfully.')
      setConsentChecked(false)
      setIntakeUpdateNote('')
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patient', 'me', 'consents'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patient', 'me'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patient', 'me', 'files'],
      })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setFormError(err.message)
      } else {
        setFormError(err instanceof Error ? err.message : 'Unable to record consent.')
      }
    },
  })

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!consentChecked) {
      setFormError('You must agree to the Philippine Data Privacy Act (RA 10173) notice to continue.')
      return
    }
    renewMutation.mutate()
  }

  const consents = consentsQuery.data?.data ?? []

  return (
    <div className="space-y-6">
      {/* Signed Consent History */}
      <section className="hc-card p-5 sm:p-6 space-y-4">
        <div>
          <p
            className="text-xs font-semibold uppercase tracking-[0.14em]"
            style={{ color: 'var(--hc-secondary)' }}
          >
            Philippine Data Privacy Act · RA 10173
          </p>
          <h2
            className="hc-font-display mt-1 text-2xl font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Signed Consent History
          </h2>
          <p className="mt-1 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            Sealed consent PDFs are stored privately and delivered via 5-minute signed links.
          </p>
        </div>

        {consentsQuery.isLoading ? (
          <SkeletonBlock
            variant="rows"
            count={2}
            label="Loading your signed consent records…"
          />
        ) : consentsQuery.isError ? (
          <div
            role="alert"
            className="rounded-xl p-4 text-sm"
            style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
          >
            {consentsQuery.error instanceof Error
              ? consentsQuery.error.message
              : 'Unable to load consent history.'}
          </div>
        ) : consents.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            No RA 10173 consent records found yet. Please complete the digital consent form below.
          </p>
        ) : (
          <ul className="space-y-3">
            {consents.map((record) => (
              <li
                key={record.id}
                className="flex flex-col gap-3 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  border: '1px solid var(--hc-outline)',
                }}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold"
                      style={{
                        backgroundColor: 'var(--hc-success-bg)',
                        color: 'var(--hc-on-success-bg)',
                      }}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                      {record.consent_version}
                    </span>
                    <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      {formatDateTimeShort(record.consented_at)}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    IP:{' '}
                    <span className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
                      {record.ip_address ?? '—'}
                    </span>
                    {record.sealed_pdf_sha256 && (
                      <>
                        {' · '}SHA-256:{' '}
                        <span className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
                          {record.sealed_pdf_sha256.slice(0, 12)}
                        </span>
                      </>
                    )}
                  </p>
                </div>

                {record.sealed_pdf_url ? (
                  <a
                    href={record.sealed_pdf_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hc-btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download Sealed PDF
                  </a>
                ) : (
                  <span className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    PDF archived / unavailable
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Renew / Update Digital Consent & Intake Form */}
      <form onSubmit={handleSubmit} className="hc-card p-5 sm:p-6 space-y-5">
        <div>
          <h3
            className="hc-font-display flex items-center gap-2 text-xl font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <FileCheck2 className="h-5 w-5" style={{ color: 'var(--hc-primary)' }} />
            Renew / Update Digital Consent &amp; Intake
          </h3>
          <p className="mt-1 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            Submitting this form generates a new timestamped, SHA-256 sealed RA 10173 PDF for{' '}
            {clinicName}.
          </p>
        </div>

        {formSuccess && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
            style={{ backgroundColor: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)' }}
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {formSuccess}
          </div>
        )}

        {formError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
            style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {formError}
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="consent-allergies"
            className="block text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Confirm Life-Threatening Allergies (comma-separated)
          </label>
          <input
            id="consent-allergies"
            type="text"
            placeholder="None, or e.g., Penicillin, Latex"
            value={allergiesText}
            onChange={(e) => setAllergiesText(e.target.value)}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="consent-intake-note"
            className="block text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Medical Intake Update Note (Optional)
          </label>
          <textarea
            id="consent-intake-note"
            rows={2}
            placeholder="Any recent changes in medications, pregnancy status, or health conditions…"
            value={intakeUpdateNote}
            onChange={(e) => setIntakeUpdateNote(e.target.value)}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        <label
          htmlFor="portal-ra10173-checkbox"
          className="flex items-start gap-3 rounded-xl p-4 text-xs sm:text-sm cursor-pointer"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            border: '1px solid var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        >
          <input
            id="portal-ra10173-checkbox"
            type="checkbox"
            checked={consentChecked}
            onChange={(e) => {
              setConsentChecked(e.target.checked)
              if (e.target.checked) setFormError(null)
            }}
            className="mt-0.5 h-4 w-4 shrink-0 rounded"
            style={{ accentColor: 'var(--hc-primary)' }}
          />
          <span>
            I hereby give my informed consent under the{' '}
            <strong>Philippine Data Privacy Act of 2012 (RA 10173)</strong> for {clinicName} to
            collect, process, and securely retain my dental records and clinical images in
            accordance with RA 9484 retention requirements.
          </span>
        </label>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={renewMutation.isPending}
            className="hc-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold sm:w-auto disabled:opacity-60"
          >
            <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            {renewMutation.isPending ? 'Sealing Consent PDF…' : 'Submit Digital Consent'}
          </button>
        </div>
      </form>
    </div>
  )
}
