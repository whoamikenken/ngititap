import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ExternalLink,
  FileCheck2,
  FilePlus2,
  PenTool,
  Search,
  ShieldAlert,
  ShieldCheck,
  Tablet,
  UserCheck,
} from 'lucide-react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { ApiRequestError, fetchPatients } from '../../lib/api'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import { ChairsideConsentModal } from './ChairsideConsentModal'
import {
  CONSENT_TYPE_OPTIONS,
  captureChairsideConsent,
  fetchConsents,
  formatConsentTimestamp,
  getConsentTypeLabel,
  type CaptureConsentPayload,
  type ConsentType,
  type MissingConsentPatientRecord,
} from './consentsApi'

type ConsentViewTab = 'signed' | 'missing'

function formatApiError(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message
  if (err instanceof Error) return err.message
  return 'Unable to load consent registry.'
}

function AllergyBadges({ allergies }: { allergies: string[] }) {
  if (!allergies || allergies.length === 0) {
    return (
      <span
        className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
        style={{
          backgroundColor: 'var(--hc-surface-mid)',
          color: 'var(--hc-on-muted)',
        }}
      >
        No known allergies
      </span>
    )
  }

  return (
    <div className="flex flex-wrap gap-1">
      {allergies.map((allergy) => (
        <span
          key={allergy}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />
          {allergy}
        </span>
      ))}
    </div>
  )
}

export function DigitalConsentIntakeView({
  token,
  clinicSlug,
  clinicName,
}: WorkspaceModuleViewProps) {
  const queryClient = useQueryClient()
  const [activeTab, setActiveTab] = useState<ConsentViewTab>('signed')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [consentTypeFilter, setConsentTypeFilter] = useState<ConsentType | 'all'>('all')
  const [showCaptureModal, setShowCaptureModal] = useState(false)
  const [isKioskMode, setIsKioskMode] = useState(false)
  const [preselectedPatient, setPreselectedPatient] =
    useState<MissingConsentPatientRecord | null>(null)

  const consentsQuery = useQuery({
    queryKey: ['consents', clinicSlug, { view: activeTab, q: debouncedSearch, consentTypeFilter }],
    queryFn: () =>
      fetchConsents(token, clinicSlug, {
        q: debouncedSearch,
        missing: activeTab === 'missing',
        consent_type: activeTab === 'signed' ? consentTypeFilter : 'all',
      }),
    enabled: Boolean(token && clinicSlug),
  })

  const patientsQuery = useQuery({
    queryKey: ['patients', clinicSlug, 'consent-capture-select'],
    queryFn: () => fetchPatients(token, clinicSlug),
    enabled: Boolean(token && clinicSlug && showCaptureModal && !preselectedPatient),
  })

  const captureMutation = useMutation({
    mutationFn: ({
      patientId,
      payload,
    }: {
      patientId: string
      payload: CaptureConsentPayload
    }) => captureChairsideConsent(token, clinicSlug, patientId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['consents', clinicSlug] })
    },
  })

  const signedConsents = consentsQuery.data?.data ?? []
  const missingPatients = consentsQuery.data?.patients_missing_consent ?? []
  const meta = consentsQuery.data?.meta ?? {
    total_consents: 0,
    patients_with_consent: 0,
    patients_missing_consent: 0,
    signed_url_ttl_seconds: 300,
  }

  function openCaptureForPatient(patient: MissingConsentPatientRecord | null, kiosk = false) {
    setPreselectedPatient(patient)
    setIsKioskMode(kiosk)
    setShowCaptureModal(true)
  }

  return (
    <div className="mt-6 space-y-5">
      {/* Header */}
      <section
        className="rounded-[16px] border p-5 sm:p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--hc-primary-container)',
                  color: 'var(--hc-on-primary-container)',
                }}
              >
                <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
                RA 10173 &amp; RA 9484 Compliance
              </span>
              <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                {clinicName}
              </span>
            </div>
            <h2
              className="hc-font-display text-2xl sm:text-3xl font-bold leading-tight"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Digital Consent Registry &amp; Chairside Intake
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openCaptureForPatient(null, true)}
              className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
            >
              <Tablet className="h-4 w-4" aria-hidden="true" />
              Send Form to Tablet Kiosk
            </button>
            <button
              type="button"
              onClick={() => openCaptureForPatient(null, false)}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
            >
              <FilePlus2 className="h-4 w-4" aria-hidden="true" />
              Capture Chairside Consent
            </button>
          </div>
        </div>
      </section>

      {/* RA 10173 Compliance KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="hc-card p-5 space-y-1">
          <p
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Total Signed Consents
          </p>
          <p
            className="hc-font-display text-3xl font-bold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            {meta.total_consents}
          </p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Sealed RA 10173 audit records
          </p>
        </div>

        <div className="hc-card p-5 space-y-1">
          <p
            className="text-xs font-bold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Patients Covered
          </p>
          <p
            className="hc-font-display text-3xl font-bold"
            style={{ color: 'var(--hc-success)' }}
          >
            {meta.patients_with_consent}
          </p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Active patients with consent on file
          </p>
        </div>

        <div
          className="rounded-[16px] border p-5 space-y-1"
          style={{
            backgroundColor:
              meta.patients_missing_consent > 0 ? 'var(--hc-warning-bg)' : 'var(--hc-card)',
            borderColor:
              meta.patients_missing_consent > 0 ? 'var(--hc-warning)' : 'var(--hc-outline)',
          }}
        >
          <p
            className="text-xs font-bold uppercase tracking-wider"
            style={{
              color:
                meta.patients_missing_consent > 0
                  ? 'var(--hc-on-warning-bg)'
                  : 'var(--hc-on-muted)',
            }}
          >
            Patients Missing Consent
          </p>
          <p
            className="hc-font-display text-3xl font-bold"
            style={{
              color:
                meta.patients_missing_consent > 0
                  ? 'var(--hc-on-warning-bg)'
                  : 'var(--hc-on-surface)',
            }}
          >
            {meta.patients_missing_consent}
          </p>
          <p
            className="text-xs"
            style={{
              color:
                meta.patients_missing_consent > 0
                  ? 'var(--hc-on-warning-bg)'
                  : 'var(--hc-on-muted)',
            }}
          >
            Requires chairside RA 10173 capture
          </p>
        </div>
      </div>

      {/* Pill Toggle + Search */}
      <div className="hc-card p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex flex-wrap items-center gap-2"
          role="tablist"
          aria-label="Consent registry views"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'signed'}
            data-active={activeTab === 'signed'}
            onClick={() => setActiveTab('signed')}
            className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Signed Consents
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'missing'}
            data-active={activeTab === 'missing'}
            onClick={() => setActiveTab('missing')}
            className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Missing Consent
            {meta.patients_missing_consent > 0 && (
              <span
                className="hc-font-mono rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                style={{
                  backgroundColor: 'var(--hc-warning-bg)',
                  color: 'var(--hc-on-warning-bg)',
                }}
              >
                {meta.patients_missing_consent}
              </span>
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          {activeTab === 'signed' && (
            <select
              aria-label="Filter by consent type"
              value={consentTypeFilter}
              onChange={(e) => setConsentTypeFilter(e.target.value as ConsentType | 'all')}
              className="rounded-[10px] border px-3 py-2 text-xs font-bold"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              <option value="all">All Consent Types</option>
              {CONSENT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          )}
          <div className="relative flex-1 sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: 'var(--hc-on-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search consents or patients"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, version..."
              className="w-full rounded-[10px] border pl-9 pr-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>
        </div>
      </div>

      {/* Content */}
      {consentsQuery.isLoading ? (
        <SkeletonBlock
          variant="table"
          count={4}
          label="Loading RA 10173 consent registry..."
        />
      ) : consentsQuery.isError ? (
        <div
          role="alert"
          className="rounded-[16px] border p-6 text-sm"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
            borderColor: 'var(--hc-error)',
          }}
        >
          {formatApiError(consentsQuery.error)}
        </div>
      ) : activeTab === 'signed' ? (
        signedConsents.length === 0 ? (
          <div className="hc-card p-8 text-center space-y-3">
            <p className="hc-font-display text-xl font-bold">No signed consents found</p>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Use Capture Chairside Consent to record an RA 10173 patient authorization and generate
              a sealed PDF.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {(search || consentTypeFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearch('')
                    setConsentTypeFilter('all')
                  }}
                  className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={() => openCaptureForPatient(null, false)}
                className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
              >
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                Capture Chairside Consent
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* Desktop Signed Consents Table */}
            <div className="hidden lg:block hc-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr
                      className="border-b text-[11px] font-bold uppercase tracking-wider"
                      style={{
                        backgroundColor: 'var(--hc-surface-low)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-muted)',
                      }}
                    >
                      <th className="px-4 py-3">Patient &amp; Contact</th>
                      <th className="px-4 py-3">Version</th>
                      <th className="px-4 py-3">Timestamp &amp; IP</th>
                      <th className="px-4 py-3">Allergies</th>
                      <th className="px-4 py-3 text-right">Sealed PDF</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y" style={{ borderColor: 'var(--hc-outline)' }}>
                    {signedConsents.map((consent) => {
                      const patientName = consent.patient
                        ? `${consent.patient.first_name} ${consent.patient.last_name}`
                        : 'Unknown Patient'

                      return (
                        <tr key={consent.id} style={{ borderColor: 'var(--hc-outline)' }}>
                          <td className="px-4 py-3.5 align-top">
                            <p className="font-bold">{patientName}</p>
                            <p className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                              {consent.patient?.phone ?? '—'}
                              {consent.patient?.email ? ` · ${consent.patient.email}` : ''}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top space-y-1">
                            <span
                              className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                              style={{
                                backgroundColor: 'var(--hc-primary-container)',
                                color: 'var(--hc-on-primary-container)',
                              }}
                            >
                              {getConsentTypeLabel(consent.consent_type)}
                            </span>
                            {consent.procedure_title && (
                              <p className="text-xs font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                                {consent.procedure_title}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className="hc-font-mono inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold"
                                style={{
                                  backgroundColor: 'var(--hc-secondary-container)',
                                  color: 'var(--hc-on-secondary-container)',
                                }}
                              >
                                {consent.consent_version}
                              </span>
                              {(consent.signature_file_id || consent.signature_url) && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor: 'var(--hc-success-bg)',
                                    color: 'var(--hc-on-success-bg)',
                                  }}
                                >
                                  <PenTool className="h-2.5 w-2.5" aria-hidden="true" />
                                  E-Signed
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <p className="hc-font-mono text-xs font-bold">
                              {formatConsentTimestamp(consent.consented_at)}
                            </p>
                            <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                              IP: {consent.ip_address ?? '—'}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <AllergyBadges
                              allergies={consent.patient?.life_threatening_allergies ?? []}
                            />
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            {consent.sealed_pdf_url ? (
                              <a
                                href={consent.sealed_pdf_url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                              >
                                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                View Sealed PDF
                              </a>
                            ) : (
                              <span
                                className="text-xs italic"
                                style={{ color: 'var(--hc-on-muted)' }}
                              >
                                PDF unavailable
                              </span>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Mobile Signed Consents Cards */}
            <div className="lg:hidden space-y-3">
              {signedConsents.map((consent) => {
                const patientName = consent.patient
                  ? `${consent.patient.first_name} ${consent.patient.last_name}`
                  : 'Unknown Patient'

                return (
                  <article key={consent.id} className="hc-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm">{patientName}</h3>
                        <p className="hc-font-mono text-[11px] break-all" style={{ color: 'var(--hc-on-muted)' }}>
                          {consent.patient?.phone ?? '—'}
                        </p>
                      </div>
                      <span
                        className="hc-font-mono rounded-full px-2.5 py-0.5 text-[11px] font-bold shrink-0"
                        style={{
                          backgroundColor: 'var(--hc-secondary-container)',
                          color: 'var(--hc-on-secondary-container)',
                        }}
                      >
                        {consent.consent_version}
                      </span>
                    </div>

                    <div
                      className="rounded-[10px] border p-2.5 space-y-1 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-surface-low)',
                        borderColor: 'var(--hc-outline)',
                      }}
                    >
                      <p className="hc-font-mono font-bold">
                        {formatConsentTimestamp(consent.consented_at)}
                      </p>
                      <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                        IP: {consent.ip_address ?? '—'}
                      </p>
                    </div>

                    <AllergyBadges allergies={consent.patient?.life_threatening_allergies ?? []} />

                    <div className="pt-1">
                      {consent.sealed_pdf_url ? (
                        <a
                          href={consent.sealed_pdf_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          View Sealed PDF
                        </a>
                      ) : (
                        <span className="text-xs italic" style={{ color: 'var(--hc-on-muted)' }}>
                          PDF unavailable
                        </span>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          </>
        )
      ) : missingPatients.length === 0 ? (
        <div className="hc-card p-8 text-center space-y-2">
          <UserCheck
            className="mx-auto h-7 w-7"
            style={{ color: 'var(--hc-success)' }}
            aria-hidden="true"
          />
          <p className="hc-font-display text-xl font-bold">All active patients have signed consent</p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Zero patients are currently missing an RA 10173 privacy authorization record.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {missingPatients.map((patient) => (
            <article
              key={patient.id}
              className="hc-card p-4 sm:p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-sm sm:text-base">
                    {patient.first_name} {patient.last_name}
                  </h3>
                  {patient.is_walk_in && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={{
                        backgroundColor: 'var(--hc-warning-bg)',
                        color: 'var(--hc-on-warning-bg)',
                      }}
                    >
                      Walk-In
                    </span>
                  )}
                </div>
                <p className="hc-font-mono text-xs break-all" style={{ color: 'var(--hc-on-muted)' }}>
                  {patient.phone}
                  {patient.email ? ` · ${patient.email}` : ''}
                  {patient.guardian_name ? ` · Guardian: ${patient.guardian_name}` : ''}
                </p>
                <AllergyBadges allergies={patient.life_threatening_allergies} />
              </div>

              <button
                type="button"
                onClick={() => openCaptureForPatient(patient)}
                className="hc-btn-primary inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shrink-0"
              >
                <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
                Capture Consent
              </button>
            </article>
          ))}
        </div>
      )}

      {showCaptureModal && (
        <ChairsideConsentModal
          key={`${preselectedPatient?.id ?? 'generic-capture'}-${isKioskMode ? 'kiosk' : 'modal'}`}
          isOpen={showCaptureModal}
          kioskMode={isKioskMode}
          clinicName={clinicName}
          preselectedPatient={preselectedPatient}
          patients={patientsQuery.data?.data ?? []}
          isLoadingPatients={patientsQuery.isLoading}
          isSubmitting={captureMutation.isPending}
          onClose={() => {
            setShowCaptureModal(false)
            setIsKioskMode(false)
            setPreselectedPatient(null)
          }}
          onSubmit={async (patientId, payload) => {
            const res = await captureMutation.mutateAsync({ patientId, payload })
            return res.consent
          }}
        />
      )}
    </div>
  )
}
