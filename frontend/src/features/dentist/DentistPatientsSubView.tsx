import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ClipboardList,
  FileText,
  Lock,
  Plus,
  Search,
  Smile,
  UserRound,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import type { ClinicRole, PatientRecord } from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import {
  createDentistPatientClinicalNote,
  fetchDentistPatientClinicalNotes,
  fetchDentistPatientTreatmentPlans,
  fetchDentistPatients,
} from './dentistApi'
import {
  formatPhpFromCentavos,
  formatShortDate,
  formatShortDateTime,
  getTreatmentPlanStatusStyle,
} from './dentistFormatters'

interface DentistPatientsSubViewProps {
  token: string
  clinicSlug: string
  role: ClinicRole
  selectedPatientId: string | null
  onSelectPatient: (patientId: string) => void
  onOpenOdontogram: (patientId: string) => void
}

const CLINICAL_SOAP_ROLES: ClinicRole[] = ['owner', 'associate_dentist', 'hygienist']

export function DentistPatientsSubView({
  token,
  clinicSlug,
  role,
  selectedPatientId,
  onSelectPatient,
  onOpenOdontogram,
}: DentistPatientsSubViewProps) {
  const queryClient = useQueryClient()
  const canAccessSoap = CLINICAL_SOAP_ROLES.includes(role)

  const [searchQuery, setSearchQuery] = useState('')
  const [showSoapForm, setShowSoapForm] = useState(false)
  const [subjective, setSubjective] = useState('')
  const [objective, setObjective] = useState('')
  const [assessment, setAssessment] = useState('')
  const [plan, setPlan] = useState('')
  const [soapFeedback, setSoapFeedback] = useState<string | null>(null)
  const [soapError, setSoapError] = useState<string | null>(null)

  const patientsQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'patients', searchQuery.trim()],
    queryFn: () => fetchDentistPatients(token, clinicSlug, searchQuery),
    enabled: Boolean(token && clinicSlug),
  })

  const patients: PatientRecord[] = patientsQuery.data?.data ?? []
  const activePatient: PatientRecord | null =
    patients.find((p) => p.id === selectedPatientId) ?? patients[0] ?? null
  const activePatientId = activePatient?.id ?? null

  const treatmentPlansQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'patient-treatment-plans', activePatientId],
    queryFn: () =>
      fetchDentistPatientTreatmentPlans(token, clinicSlug, activePatientId as string),
    enabled: Boolean(token && clinicSlug && activePatientId),
  })

  const clinicalNotesQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'patient-clinical-notes', activePatientId],
    queryFn: () =>
      fetchDentistPatientClinicalNotes(token, clinicSlug, activePatientId as string),
    enabled: Boolean(token && clinicSlug && activePatientId && canAccessSoap),
  })

  const createNoteMutation = useMutation({
    mutationFn: () =>
      createDentistPatientClinicalNote(token, clinicSlug, activePatientId as string, {
        subjective: subjective.trim(),
        objective: objective.trim(),
        assessment: assessment.trim(),
        plan: plan.trim(),
      }),
    onSuccess: (res) => {
      setSoapError(null)
      setSoapFeedback(res.message || 'Clinical SOAP note recorded.')
      setSubjective('')
      setObjective('')
      setAssessment('')
      setPlan('')
      setShowSoapForm(false)
      void queryClient.invalidateQueries({
        queryKey: ['dentist', clinicSlug, 'patient-clinical-notes', activePatientId],
      })
    },
    onError: (err: Error) => {
      setSoapFeedback(null)
      setSoapError(err.message || 'Unable to save clinical SOAP note.')
    },
  })

  function handleSubmitSoap(e: FormEvent) {
    e.preventDefault()
    if (!activePatientId) return
    if (!subjective.trim() || !objective.trim() || !assessment.trim() || !plan.trim()) {
      setSoapError('Please complete all four SOAP sections (Subjective, Objective, Assessment, Plan).')
      return
    }
    createNoteMutation.mutate()
  }

  const treatmentPlans = treatmentPlansQuery.data?.data ?? []
  const clinicalNotes = clinicalNotesQuery.data?.data ?? []

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Patient Search & List Pane */}
      <section
        aria-label="Clinic Patients Directory"
        className="lg:col-span-4 rounded-[16px] border p-4 sm:p-5 space-y-4 self-start"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="space-y-1">
          <h2
            className="hc-font-display text-2xl font-bold leading-tight"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            My Patients &amp; History
          </h2>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Search active clinic charts for allergies, treatment plans, and private SOAP notes.
          </p>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
            style={{ color: 'var(--hc-on-muted)' }}
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search patients"
            placeholder="Search name, phone, or email…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full rounded-[10px] border py-2 pl-9 pr-3 text-xs sm:text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        {patientsQuery.isError ? (
          <div
            role="alert"
            className="rounded-[10px] border px-3 py-2 text-xs font-bold"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              color: 'var(--hc-on-error-bg)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            {patientsQuery.error instanceof Error
              ? patientsQuery.error.message
              : 'Unable to load clinic patients.'}
          </div>
        ) : patientsQuery.isLoading ? (
          <p className="text-xs py-3" style={{ color: 'var(--hc-on-muted)' }}>
            Loading patients…
          </p>
        ) : patients.length === 0 ? (
          <p className="text-xs py-3" style={{ color: 'var(--hc-on-muted)' }}>
            No matching clinic patients found.
          </p>
        ) : (
          <ul className="space-y-2 max-h-[460px] overflow-y-auto pr-0.5">
            {patients.map((patient) => {
              const isSelected = patient.id === activePatientId
              const fullName = `${patient.first_name} ${patient.last_name}`.trim()
              const hasAllergies = patient.life_threatening_allergies.length > 0

              return (
                <li key={patient.id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectPatient(patient.id)
                      setSoapFeedback(null)
                      setSoapError(null)
                    }}
                    className="w-full rounded-[12px] border p-3 text-left transition-colors space-y-1"
                    style={{
                      backgroundColor: isSelected
                        ? 'var(--hc-primary-container)'
                        : 'var(--hc-surface-low)',
                      borderColor: isSelected ? 'var(--hc-primary)' : 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-sm font-bold truncate"
                        style={{
                          color: isSelected
                            ? 'var(--hc-on-primary-container)'
                            : 'var(--hc-on-surface)',
                        }}
                      >
                        {fullName}
                      </span>
                      {patient.is_walk_in && (
                        <span
                          className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor: 'var(--hc-surface-high)',
                            color: 'var(--hc-on-muted)',
                          }}
                        >
                          Walk-In
                        </span>
                      )}
                    </div>
                    <p
                      className="hc-font-mono text-xs truncate"
                      style={{
                        color: isSelected
                          ? 'var(--hc-on-primary-container)'
                          : 'var(--hc-on-muted)',
                      }}
                    >
                      {patient.phone}
                    </p>
                    {hasAllergies && (
                      <div className="pt-0.5">
                        <AllergyAlertBanner
                          allergies={patient.life_threatening_allergies}
                          compact
                        />
                      </div>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* Patient Clinical Detail Pane */}
      <section aria-label="Selected Patient Chart" className="lg:col-span-8 space-y-5 min-w-0">
        {!activePatient ? (
          <div
            className="rounded-[16px] border p-8 text-center space-y-2"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <UserRound
              className="mx-auto h-7 w-7"
              style={{ color: 'var(--hc-on-muted)' }}
              aria-hidden="true"
            />
            <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              Select a patient to view clinical history
            </p>
          </div>
        ) : (
          <>
            {/* Persistent Red Allergy Alert Banner */}
            <AllergyAlertBanner allergies={activePatient.life_threatening_allergies} />

            {/* Patient Demographics & Quick Odontogram Jump */}
            <div
              className="rounded-[16px] border p-5 space-y-4"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0 space-y-1">
                  <h3
                    className="hc-font-display text-2xl sm:text-3xl font-bold leading-tight"
                    style={{ color: 'var(--hc-on-surface)' }}
                  >
                    {activePatient.first_name} {activePatient.last_name}
                  </h3>
                  <p className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    {activePatient.phone}
                    {activePatient.email ? ` · ${activePatient.email}` : ''}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onOpenOdontogram(activePatient.id)}
                  className="hc-btn-primary inline-flex items-center gap-2 self-start rounded-full px-4 py-2 text-xs font-bold shrink-0"
                >
                  <Smile className="h-4 w-4 shrink-0" aria-hidden="true" />
                  Chairside Odontogram
                </button>
              </div>

              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4 pt-1">
                <div
                  className="rounded-[10px] border p-2.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <dt className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    Birthdate
                  </dt>
                  <dd className="hc-font-mono text-xs font-semibold mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                    {formatShortDate(activePatient.birthdate)}
                  </dd>
                </div>
                <div
                  className="rounded-[10px] border p-2.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <dt className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    Sex
                  </dt>
                  <dd className="text-xs font-semibold capitalize mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                    {activePatient.sex.replace(/_/g, ' ')}
                  </dd>
                </div>
                <div
                  className="rounded-[10px] border p-2.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <dt className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    Guardian
                  </dt>
                  <dd className="text-xs font-semibold truncate mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                    {activePatient.guardian_name || '—'}
                  </dd>
                </div>
                <div
                  className="rounded-[10px] border p-2.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <dt className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    RA 10173 Consent
                  </dt>
                  <dd className="text-xs font-semibold mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                    {activePatient.consents.length > 0 ? 'On File' : 'Missing'}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Treatment Plans */}
            <div
              className="rounded-[16px] border p-5 space-y-4"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClipboardList className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
                  <h4
                    className="hc-font-display text-xl font-bold"
                    style={{ color: 'var(--hc-on-surface)' }}
                  >
                    Treatment Plans
                  </h4>
                </div>
                {treatmentPlansQuery.data?.meta && (
                  <span className="hc-font-mono text-xs tabular-nums" style={{ color: 'var(--hc-on-muted)' }}>
                    Total Est: {formatPhpFromCentavos(treatmentPlansQuery.data.meta.total_estimated_centavos)}
                  </span>
                )}
              </div>

              {treatmentPlansQuery.isLoading ? (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Loading treatment plans…
                </p>
              ) : treatmentPlans.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  No treatment plans recorded for this patient yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {treatmentPlans.map((planRecord) => {
                    const statusStyle = getTreatmentPlanStatusStyle(planRecord.status)
                    return (
                      <div
                        key={planRecord.id}
                        className="rounded-[12px] border p-4 space-y-2.5"
                        style={{
                          backgroundColor: 'var(--hc-surface-low)',
                          borderColor: 'var(--hc-outline)',
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                            {planRecord.title}
                          </p>
                          <div className="flex items-center gap-2">
                            <span
                              className="rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize"
                              style={{ backgroundColor: statusStyle.bg, color: statusStyle.fg }}
                            >
                              {statusStyle.label}
                            </span>
                            <span
                              className="hc-font-mono text-xs font-bold tabular-nums"
                              style={{ color: 'var(--hc-on-surface)' }}
                            >
                              {formatPhpFromCentavos(planRecord.total_estimated_centavos)}
                            </span>
                          </div>
                        </div>

                        {planRecord.items.length > 0 && (
                          <ul className="space-y-1.5 pt-1">
                            {planRecord.items.map((item) => (
                              <li
                                key={item.id}
                                className="flex flex-wrap items-center justify-between gap-2 text-xs border-t pt-1.5"
                                style={{ borderColor: 'var(--hc-outline)' }}
                              >
                                <span style={{ color: 'var(--hc-on-surface)' }}>
                                  <strong className="hc-font-mono">P{item.phase_number}</strong>
                                  {item.tooth_fdi ? ` · #${item.tooth_fdi}` : ''} — {item.description}
                                </span>
                                <span
                                  className="hc-font-mono tabular-nums"
                                  style={{ color: 'var(--hc-on-muted)' }}
                                >
                                  {formatPhpFromCentavos(item.estimated_cost_centavos)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Private Clinical SOAP Notes */}
            <div
              className="rounded-[16px] border p-5 space-y-4"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
                  <h4
                    className="hc-font-display text-xl font-bold"
                    style={{ color: 'var(--hc-on-surface)' }}
                  >
                    Private Clinical SOAP Notes
                  </h4>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                    style={{
                      backgroundColor: 'var(--hc-secondary-container)',
                      color: 'var(--hc-on-secondary-container)',
                    }}
                  >
                    <Lock className="h-3 w-3" aria-hidden="true" />
                    Clinical Only
                  </span>
                </div>

                {canAccessSoap && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowSoapForm((prev) => !prev)
                      setSoapError(null)
                    }}
                    className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {showSoapForm ? 'Close Form' : 'New SOAP Note'}
                  </button>
                )}
              </div>

              {soapFeedback && (
                <div
                  role="status"
                  className="rounded-[10px] border px-3.5 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--hc-success-bg)',
                    color: 'var(--hc-on-success-bg)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  {soapFeedback}
                </div>
              )}

              {soapError && (
                <div
                  role="alert"
                  className="rounded-[10px] border px-3.5 py-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--hc-error-bg)',
                    color: 'var(--hc-on-error-bg)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  {soapError}
                </div>
              )}

              {canAccessSoap && showSoapForm && (
                <form
                  onSubmit={handleSubmitSoap}
                  className="rounded-[14px] border p-4 space-y-3"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        Subjective (Chief Complaint)
                      </span>
                      <textarea
                        rows={2}
                        required
                        value={subjective}
                        onChange={(e) => setSubjective(e.target.value)}
                        placeholder="Patient reports cold sensitivity on upper right molar…"
                        className="w-full rounded-[10px] border p-2.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        Objective (Clinical Findings)
                      </span>
                      <textarea
                        rows={2}
                        required
                        value={objective}
                        onChange={(e) => setObjective(e.target.value)}
                        placeholder="Occlusal caries noted on #16, percussion negative…"
                        className="w-full rounded-[10px] border p-2.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        Assessment (Diagnosis)
                      </span>
                      <textarea
                        rows={2}
                        required
                        value={assessment}
                        onChange={(e) => setAssessment(e.target.value)}
                        placeholder="Reversible pulpitis secondary to dentinal caries #16…"
                        className="w-full rounded-[10px] border p-2.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </label>
                    <label className="space-y-1 block">
                      <span className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        Plan (Treatment &amp; Follow-up)
                      </span>
                      <textarea
                        rows={2}
                        required
                        value={plan}
                        onChange={(e) => setPlan(e.target.value)}
                        placeholder="Composite restoration #16 occlusal; review in 2 weeks…"
                        className="w-full rounded-[10px] border p-2.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowSoapForm(false)}
                      className="hc-btn-secondary rounded-full px-4 py-1.5 text-xs font-bold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={createNoteMutation.isPending}
                      className="hc-btn-primary rounded-full px-4 py-1.5 text-xs font-bold disabled:opacity-50"
                    >
                      {createNoteMutation.isPending ? 'Saving…' : 'Save SOAP Note'}
                    </button>
                  </div>
                </form>
              )}

              {!canAccessSoap ? (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Private clinical SOAP notes are restricted to clinical providers.
                </p>
              ) : clinicalNotesQuery.isLoading ? (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Loading clinical SOAP notes…
                </p>
              ) : clinicalNotes.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  No SOAP notes recorded for this patient yet.
                </p>
              ) : (
                <div className="space-y-3">
                  {clinicalNotes.map((note) => (
                    <article
                      key={note.id}
                      className="rounded-[12px] border p-4 space-y-2.5"
                      style={{
                        backgroundColor: 'var(--hc-surface-low)',
                        borderColor: 'var(--hc-outline)',
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                          {note.author_name || 'Clinician'}
                        </span>
                        <span className="hc-font-mono tabular-nums" style={{ color: 'var(--hc-on-muted)' }}>
                          {formatShortDateTime(note.recorded_at ?? note.created_at)}
                        </span>
                      </div>

                      <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                        <div>
                          <dt className="font-bold uppercase text-[10px]" style={{ color: 'var(--hc-primary)' }}>
                            Subjective
                          </dt>
                          <dd className="mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                            {note.subjective}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold uppercase text-[10px]" style={{ color: 'var(--hc-primary)' }}>
                            Objective
                          </dt>
                          <dd className="mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                            {note.objective}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold uppercase text-[10px]" style={{ color: 'var(--hc-primary)' }}>
                            Assessment
                          </dt>
                          <dd className="mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                            {note.assessment}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-bold uppercase text-[10px]" style={{ color: 'var(--hc-primary)' }}>
                            Plan
                          </dt>
                          <dd className="mt-0.5" style={{ color: 'var(--hc-on-surface)' }}>
                            {note.plan}
                          </dd>
                        </div>
                      </dl>
                    </article>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
