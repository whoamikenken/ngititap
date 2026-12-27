import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  Eraser,
  ExternalLink,
  PenTool,
  ShieldCheck,
  Tablet,
  X,
} from 'lucide-react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { ApiRequestError } from '../../lib/api'
import type { PatientRecord } from '../../types/api'
import {
  CONSENT_TYPE_OPTIONS,
  getConsentTypeLabel,
  type CaptureConsentPayload,
  type ConsentType,
  type MissingConsentPatientRecord,
  type SignedConsentRecord,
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
  kioskMode?: boolean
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
  kioskMode = false,
  preselectedPatient,
  patients,
  isLoadingPatients,
  isSubmitting,
  onClose,
  onSubmit,
}: ChairsideConsentModalProps) {
  const [selectedPatientId, setSelectedPatientId] = useState(preselectedPatient?.id ?? '')
  const [consentType, setConsentType] = useState<ConsentType>('ra10173_privacy')
  const [procedureTitle, setProcedureTitle] = useState(CONSENT_TYPE_OPTIONS[0].defaultTitle)
  const [consentVersion, setConsentVersion] = useState('ra10173-v1.0')
  const [allergiesText, setAllergiesText] = useState(
    preselectedPatient?.life_threatening_allergies.join(', ') ?? '',
  )
  const [acceptedPrivacyNotice, setAcceptedPrivacyNotice] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sealedConsent, setSealedConsent] = useState<SignedConsentRecord | null>(null)

  // HTML5 Canvas E-Signature Pad state
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const isDrawingRef = useRef(false)
  const [hasSignature, setHasSignature] = useState(false)
  const [typedSignature, setTypedSignature] = useState('')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2.5
    ctx.strokeStyle = '#00288E'
  }, [isOpen, kioskMode, sealedConsent])

  if (!isOpen) return null

  const activePatientId = preselectedPatient ? preselectedPatient.id : selectedPatientId
  const activeTypeConfig =
    CONSENT_TYPE_OPTIONS.find((opt) => opt.value === consentType) ?? CONSENT_TYPE_OPTIONS[0]

  function handleConsentTypeChange(nextType: ConsentType) {
    setConsentType(nextType)
    const cfg = CONSENT_TYPE_OPTIONS.find((opt) => opt.value === nextType)
    if (cfg) {
      setProcedureTitle(cfg.defaultTitle)
    }
  }

  function handlePatientChange(nextId: string) {
    setSelectedPatientId(nextId)
    const match = patients.find((p) => p.id === nextId)
    if (match) {
      setAllergiesText(match.life_threatening_allergies.join(', '))
    } else {
      setAllergiesText('')
    }
  }

  function getCanvasCoords(event: PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    const scaleX = canvas.width / (rect.width || 1)
    const scaleY = canvas.height / (rect.height || 1)
    return {
      x: (event.clientX - rect.left) * scaleX,
      y: (event.clientY - rect.top) * scaleY,
    }
  }

  function handlePointerDown(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    canvas.setPointerCapture(event.pointerId)
    const { x, y } = getCanvasCoords(event)
    isDrawingRef.current = true
    ctx.beginPath()
    ctx.moveTo(x, y)
    // Draw a subtle dot for single-tap marks
    ctx.lineTo(x + 0.1, y + 0.1)
    ctx.stroke()
    setHasSignature(true)
  }

  function handlePointerMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const { x, y } = getCanvasCoords(event)
    ctx.lineTo(x, y)
    ctx.stroke()
  }

  function handlePointerUp(event: PointerEvent<HTMLCanvasElement>) {
    if (!isDrawingRef.current) return
    isDrawingRef.current = false
    const canvas = canvasRef.current
    if (canvas && canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId)
    }
  }

  function clearSignature() {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    setHasSignature(false)
    setTypedSignature('')
  }

  function applyTypedSignature() {
    const trimmed = typedSignature.trim()
    if (!trimmed) return
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.save()
    ctx.fillStyle = '#00288E'
    ctx.font = 'italic 36px Georgia, "Times New Roman", serif'
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(trimmed, canvas.width / 2, canvas.height / 2, canvas.width - 48)
    ctx.strokeStyle = 'rgba(0, 40, 142, 0.25)'
    ctx.lineWidth = 1.25
    ctx.beginPath()
    ctx.moveTo(40, canvas.height - 24)
    ctx.lineTo(canvas.width - 40, canvas.height - 24)
    ctx.stroke()
    ctx.restore()

    // Restore pen stroke settings for subsequent pointer drawing
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.lineWidth = 2.5
    ctx.strokeStyle = '#00288E'
    setHasSignature(true)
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

    let signatureDataUrl: string | null = null
    if (hasSignature && canvasRef.current) {
      signatureDataUrl = canvasRef.current.toDataURL('image/png')
    }

    const payload: CaptureConsentPayload = {
      ra_10173_privacy_consent: true,
      consent_version: consentVersion.trim() || 'ra10173-v1.0',
      life_threatening_allergies: parsedAllergies,
    }
    if (consentType !== 'ra10173_privacy') {
      payload.consent_type = consentType
      payload.procedure_title = procedureTitle.trim() || activeTypeConfig.defaultTitle
    }
    if (signatureDataUrl) {
      payload.signature_data_url = signatureDataUrl
    }

    try {
      const created = await onSubmit(activePatientId, payload)
      setSealedConsent(created)
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  const wrapperClass = kioskMode
    ? 'fixed inset-0 z-50 flex flex-col overflow-y-auto p-4 sm:p-8'
    : 'fixed inset-0 z-50 flex items-center justify-center p-4'

  const cardClass = kioskMode
    ? 'mx-auto w-full max-w-3xl rounded-[20px] border p-6 sm:p-8 space-y-6 shadow-2xl my-auto'
    : 'w-full max-w-2xl max-h-[92vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-5 shadow-xl'

  return (
    <AccessibleModal
      isOpen={isOpen}
      onClose={onClose}
      titleId="chairside-consent-modal-title"
      overlayClassName={wrapperClass}
      overlayStyle={{
        backgroundColor: kioskMode ? 'var(--hc-surface)' : 'rgba(23, 19, 15, 0.56)',
      }}
      data-kiosk-mode={kioskMode ? 'true' : 'false'}
    >
      <div
        className={cardClass}
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-on-surface)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p
              className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider"
              style={{ color: kioskMode ? 'var(--hc-primary)' : 'var(--hc-on-muted)' }}
            >
              {kioskMode && <Tablet className="h-3.5 w-3.5" aria-hidden="true" />}
              {kioskMode ? `Tablet Kiosk Mode · ${clinicName}` : 'Chairside Tablet Capture'}
            </p>
            <h3
              id="chairside-consent-modal-title"
              className={`hc-font-display font-bold ${kioskMode ? 'text-3xl mt-1' : 'text-2xl'}`}
            >
              {kioskMode
                ? 'Patient Digital Consent & E-Signature'
                : 'Digital Consent & Allergy Confirmation'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={kioskMode ? 'Exit Tablet Kiosk Mode' : 'Close Chairside Consent dialog'}
            className={
              kioskMode
                ? 'hc-btn-secondary inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shrink-0'
                : 'hc-btn-secondary inline-flex h-11 w-11 items-center justify-center rounded-full shrink-0'
            }
          >
            <X className="h-4 w-4" aria-hidden="true" />
            {kioskMode && <span>Exit Kiosk</span>}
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
                <strong>{getConsentTypeLabel(sealedConsent.consent_type)}</strong> (
                <span className="hc-font-mono font-bold">{sealedConsent.consent_version}</span>) has
                been archived with timestamp and SHA-256 digest under RA 10173 &amp; RA 9484.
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
                <p
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--hc-on-muted)' }}
                >
                  Selected Patient
                </p>
                <p className="font-bold text-sm mt-0.5">
                  {preselectedPatient.first_name} {preselectedPatient.last_name}
                </p>
                <p className="hc-font-mono text-xs mt-0.5" style={{ color: 'var(--hc-on-muted)' }}>
                  {preselectedPatient.phone}
                  {preselectedPatient.guardian_name
                    ? ` · Guardian: ${preselectedPatient.guardian_name}`
                    : ''}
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

            {/* Procedure-Specific Consent Type Selector */}
            <div className="space-y-2">
              <label htmlFor="consent-type-select" className="block text-xs font-bold">
                Consent Type / Procedure Template
              </label>
              <div
                className="flex flex-wrap gap-1.5"
                role="group"
                aria-label="Procedure consent type"
              >
                {CONSENT_TYPE_OPTIONS.map((opt) => {
                  const active = consentType === opt.value
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleConsentTypeChange(opt.value)}
                      className="rounded-full border px-3 py-1.5 text-xs font-bold transition-colors"
                      style={{
                        backgroundColor: active ? 'var(--hc-primary)' : 'var(--hc-surface-low)',
                        color: active ? 'var(--hc-on-primary)' : 'var(--hc-on-surface)',
                        borderColor: active ? 'var(--hc-primary)' : 'var(--hc-outline)',
                      }}
                    >
                      {opt.label}
                    </button>
                  )
                })}
              </div>
              <select
                id="consent-type-select"
                aria-label="Consent type selector"
                value={consentType}
                onChange={(e) => handleConsentTypeChange(e.target.value as ConsentType)}
                className="sr-only"
              >
                {CONSENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {consentType !== 'ra10173_privacy' && (
              <div>
                <label htmlFor="consent-procedure-title" className="block text-xs font-bold mb-1">
                  Procedure Title / Tooth Reference
                </label>
                <input
                  id="consent-procedure-title"
                  type="text"
                  maxLength={200}
                  value={procedureTitle}
                  onChange={(e) => setProcedureTitle(e.target.value)}
                  placeholder="e.g. Crown Prep (#16) Informed Consent"
                  className="w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>
            )}

            <div
              className="rounded-[12px] border p-4 space-y-2.5"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-primary)',
              }}
            >
              <div
                className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider"
                style={{ color: 'var(--hc-primary)' }}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {activeTypeConfig.label} · Philippine RA 10173 &amp; RA 9484 Notice
                </span>
              </div>
              <p
                className={`leading-relaxed ${kioskMode ? 'text-sm' : 'text-xs'}`}
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {activeTypeConfig.declaration}
              </p>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
                <strong>{clinicName}</strong> archives this signed declaration as an immutable,
                timestamped sealed PDF with SHA-256 verification under RA 10173 &amp; RA 9484.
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

            {/* Interactive HTML5 Canvas E-Signature Pad */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                  <PenTool className="h-3.5 w-3.5" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
                  Patient / Guardian E-Signature Pad
                </span>
                <button
                  type="button"
                  onClick={clearSignature}
                  disabled={!hasSignature}
                  className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold disabled:opacity-40"
                >
                  <Eraser className="h-3 w-3" aria-hidden="true" />
                  Clear
                </button>
              </div>
              <div
                className="relative overflow-hidden rounded-[12px] border border-dashed"
                style={{
                  backgroundColor: '#FFFFFF',
                  borderColor: hasSignature ? 'var(--hc-primary)' : 'var(--hc-outline)',
                }}
              >
                <canvas
                  ref={canvasRef}
                  width={600}
                  height={kioskMode ? 180 : 130}
                  aria-label="Digital signature capture pad"
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerLeave={handlePointerUp}
                  className="block w-full touch-none cursor-crosshair"
                  style={{ height: kioskMode ? '180px' : '130px' }}
                />
                {!hasSignature && (
                  <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                    Sign here using mouse, stylus, or finger (Tablet / Mouse)
                  </p>
                )}
              </div>
              <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                {hasSignature
                  ? 'E-signature captured and ready to embed in the sealed RA 10173 PDF.'
                  : 'Optional: Draw patient signature above or type full legal name below.'}
              </p>

              {/* Keyboard-accessible typed signature alternative (WCAG 2.1 AA) */}
              <div
                className="rounded-[10px] border p-3 space-y-2"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <label
                  htmlFor="consent-typed-signature"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Type full legal name to sign (Keyboard-Accessible Alternative)
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    id="consent-typed-signature"
                    type="text"
                    maxLength={120}
                    value={typedSignature}
                    onChange={(e) => setTypedSignature(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && typedSignature.trim()) {
                        e.preventDefault()
                        applyTypedSignature()
                      }
                    }}
                    placeholder="e.g. Maria Clara Santos"
                    className="flex-1 rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-card)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={applyTypedSignature}
                    disabled={!typedSignature.trim()}
                    className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold disabled:opacity-40 shrink-0"
                  >
                    Apply Signature
                  </button>
                </div>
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
              <span className={`leading-relaxed ${kioskMode ? 'text-sm' : 'text-xs'}`}>
                I confirm that the patient (or legal guardian) has reviewed and explicitly consents
                to the <strong>{activeTypeConfig.label}</strong> declaration,{' '}
                <strong>RA 10173 Data Privacy Notice</strong>, and{' '}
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
                className="hc-btn-primary rounded-full px-5 py-2.5 text-xs font-bold disabled:opacity-50"
              >
                {isSubmitting
                  ? 'Sealing PDF...'
                  : hasSignature
                    ? 'Record E-Signature & Seal PDF'
                    : 'Record & Seal Consent PDF'}
              </button>
            </div>
          </form>
        )}
      </div>
    </AccessibleModal>
  )
}
