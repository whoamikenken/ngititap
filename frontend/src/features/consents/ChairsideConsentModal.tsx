import { useState, type FormEvent } from 'react'
import { AlertCircle, CheckCircle2, ExternalLink, ShieldCheck, X } from 'lucide-react'
import { ApiRequestError } from '../../lib/api'
import type { PatientRecord } from '../../types/api'
import type {
  CaptureConsentPayload,
  MissingConsentPatientRecord,
  SignedConsentRecord,
} from './consentsApi'

function extractErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    const firstFieldError = Object.values(err.errors).flat()[0]
    return firstFieldError || err.message
  }
  if (err instanceof Error) return err.message
  return 'Unable to record consent right now. Please try again.'
}

interface ChairsideConsentModalProps {
  isOpen: boolean
  clinicName: string
  preselectedPatient: MissingConsentPatientRecord | null
  patients: PatientRecord[]
  isLoadingPatients: boolean
  isSubmitting: boolean
  onClose: () => void
  onSubmit: (patientId: string, payload: CaptureConsentPayload) => Promise<SignedConsentRecord>
}

export function ChairsideConsentModal({
  isOpen,
  clinicName,
  preselectedPatient,
  patients,
  isLoadingPatients,
  isSubmitting,
  onClose,
  onSubmit,
}: ChairsideConsentModalProps) {
  const [selectedPatientId, setSelectedPatientId] = useState(preselectedPatient?.id ?? '')
  const [consentVersion, setConsentVersion] = useState('ra10173-v1.0')
  const [allergiesText, setAllergiesText] = useState(
    preselectedPatient?.life_threatening_allergies.join(', ') ?? '',
  )
  const [acceptedPrivacyNotice, setAcceptedPrivacyNotice] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sealedConsent, setSealedConsent] = useState<SignedConsentRecord | null>(null)

  if (!isOpen) return null

  const activePatientId = preselectedPatient ? preselectedPatient.id : selectedPatientId

  function handlePatientChange(nextId: string) {
    setSelectedPatientId(nextId)
    const match = patients.find((p) => p.id === nextId)
    if (match) {
      setAllergiesText(match.life_threatening_allergies.join(', '))
    } else {
      setAllergiesText('')
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    if (!activePatientId) {
      setError('Please select a patient before recording consent.')
      return
    }
    if (!acceptedPrivacyNotice) {
      setError('Explicit RA 10173 & RA 9484 patient authorization must be checked.')
      return
    }

    const parsedAllergies = allergiesText
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0)

    try {
      const created = await onSubmit(activePatientId, {
        ra_10173_privacy_consent: true,
        consent_version: consentVersion.trim() || 'ra10173-v1.0',
        life_threatening_allergies: parsedAllergies,
      })
      setSealedConsent(created)
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 19, 15, 0.56)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="chairside-consent-modal-title"
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-5 shadow-xl"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-on-surface)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              Chairside Tablet Capture
            </p>
            <h3 id="chairside-consent-modal-title" className="hc-font-display text-2xl font-bold">
              Digital Consent &amp; Allergy Confirmation
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Chairside Consent dialog"
            className="hc-btn-secondary inline-flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {sealedConsent ? (
          <div className="space-y-4">
            <div
              className="rounded-[12px] border p-4 space-y-2"
              style={{
                backgroundColor: 'var(--hc-success-bg)',
                color: 'var(--hc-on-success-bg)',
                borderColor: 'var(--hc-success)',
              }}
            >
              <div className="flex items-center gap-2 font-bold text-sm">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Consent Recorded &amp; Sealed PDF Generated</span>
              </div>
              <p className="text-xs leading-relaxed">
                Version <span className="hc-font-mono font-bold">{sealedConsent.consent_version}</span>{' '}
                has been archived with timestamp and SHA-256 digest under RA 10173 &amp; RA 9484.
              </p>
              {sealedConsent.sealed_pdf_sha256 && (
                <p className="hc-font-mono text-[11px] break-all opacity-90">
                  SHA-256: {sealedConsent.sealed_pdf_sha256}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {sealedConsent.sealed_pdf_url && (
                <a
                  href={sealedConsent.sealed_pdf_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                >
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  View Sealed PDF
                </a>
              )}
              <button
                type="button"
                onClick={onClose}
                className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  color: 'var(--hc-on-error-bg)',
                  borderColor: 'var(--hc-error)',
                }}
              >
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {preselectedPatient ? (
              <div
                className="rounded-[12px] border p-3.5"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  Selected Patient
                </p>
                <p className="font-bold text-sm mt-0.5">
                  {preselectedPatient.first_name} {preselectedPatient.last_name}
                </p>
                <p className="hc-font-mono text-xs mt-0.5" style={{ color: 'var(--hc-on-muted)' }}>
                  {preselectedPatient.phone}
                  {preselectedPatient.guardian_name ? ` · Guardian: ${preselectedPatient.guardian_name}` : ''}
                </p>
              </div>
            ) : (
              <div>
                <label htmlFor="consent-patient-select" className="block text-xs font-bold mb-1">
                  Patient <span style={{ color: 'var(--hc-error)' }}>*</span>
                </label>
                <select
                  id="consent-patient-select"
                  required
                  value={selectedPatientId}
                  onChange={(e) => handlePatientChange(e.target.value)}
                  disabled={isLoadingPatients}
                  className="w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                >
                  <option value="">
                    {isLoadingPatients ? 'Loading clinic patients...' : 'Select a clinic patient'}
                  </option>
                  {patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.first_name} {p.last_name} ({p.phone})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div
              className="rounded-[12px] border p-4 space-y-2.5"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-primary)',
              }}
            >
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-primary)' }}>
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Philippine RA 10173 &amp; RA 9484 Notice</span>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-surface)' }}>
                In compliance with the <strong>Data Privacy Act of 2012 (Republic Act No. 10173)</strong>{' '}
                and the <strong>Philippine Dental Act of 2007 (Republic Act No. 9484)</strong>,{' '}
                <strong>{clinicName}</strong> collects and processes personal, medical, allergy,
                odontogram, and radiographic records strictly for dental diagnosis, treatment,
                billing, and statutory 10-year clinical retention.
              </p>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
                Submitting this form generates an immutable, timestamped sealed PDF stored privately
                with cryptographic SHA-256 verification.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="consent-version" className="block text-xs font-bold mb-1">
                  Consent Form Version
                </label>
                <input
                  id="consent-version"
                  type="text"
                  maxLength={64}
                  value={consentVersion}
                  onChange={(e) => setConsentVersion(e.target.value)}
                  className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>

              <div>
                <label htmlFor="consent-allergies" className="block text-xs font-bold mb-1">
                  Life-Threatening Allergies (Optional, comma-separated)
                </label>
                <input
                  id="consent-allergies"
                  type="text"
                  value={allergiesText}
                  onChange={(e) => setAllergiesText(e.target.value)}
                  placeholder="e.g. Penicillin, Latex, Lidocaine"
                  className="w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>
            </div>

            <label
              htmlFor="ra-10173-checkbox"
              className="flex items-start gap-2.5 rounded-[10px] border p-3 cursor-pointer"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <input
                id="ra-10173-checkbox"
                type="checkbox"
                checked={acceptedPrivacyNotice}
                onChange={(e) => setAcceptedPrivacyNotice(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span className="text-xs leading-relaxed">
                I confirm that the patient (or legal guardian) has reviewed and explicitly consents
                to the <strong>RA 10173 Data Privacy Notice</strong> and{' '}
                <strong>RA 9484 10-year dental record retention</strong> policy of {clinicName}.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !acceptedPrivacyNotice}
                className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-50"
              >
                {isSubmitting ? 'Sealing PDF...' : 'Record & Seal Consent PDF'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
