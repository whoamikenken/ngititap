import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CalendarClock,
  FileText,
  Lock,
  Pencil,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import {
  ApiRequestError,
  archiveClinicalNote,
  createClinicalNote,
  fetchAppointments,
  fetchClinicalNotes,
  updateClinicalNote,
} from '../../lib/api'
import type { ClinicalNoteRecord, ClinicRole } from '../../types/api'
import { canAccessClinicalSoapNotes } from './clinicalRbac'

interface SoapNotesPanelProps {
  token: string
  clinicSlug: string
  patientId: string
  role: ClinicRole
}

export function SoapNotesPanel({
  token,
  clinicSlug,
  patientId,
  role,
}: SoapNotesPanelProps) {
  const queryClient = useQueryClient()
  const hasClinicalAccess = canAccessClinicalSoapNotes(role)

  const [showComposer, setShowComposer] = useState(false)
  const [subjective, setSubjective] = useState('')
  const [objective, setObjective] = useState('')
  const [assessment, setAssessment] = useState('')
  const [plan, setPlan] = useState('')
  const [appointmentId, setAppointmentId] = useState('')

  const [editingNoteId, setEditingNoteId] = useState<string | null>(null)
  const [editSubjective, setEditSubjective] = useState('')
  const [editObjective, setEditObjective] = useState('')
  const [editAssessment, setEditAssessment] = useState('')
  const [editPlan, setEditPlan] = useState('')

  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const notesQueryKey = ['clinic', clinicSlug, 'patients', patientId, 'clinical-notes'] as const

  const { data, isLoading, isError, error } = useQuery({
    queryKey: notesQueryKey,
    queryFn: () => fetchClinicalNotes(token, clinicSlug, patientId),
    enabled: Boolean(patientId) && hasClinicalAccess,
  })

  const { data: appointmentsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'appointments', 'patient', patientId],
    queryFn: () => fetchAppointments(token, clinicSlug, { patient_id: patientId }),
    enabled: Boolean(patientId) && hasClinicalAccess && showComposer,
  })

  const createMutation = useMutation({
    mutationFn: () =>
      createClinicalNote(token, clinicSlug, patientId, {
        appointment_id: appointmentId || null,
        subjective: subjective.trim(),
        objective: objective.trim(),
        assessment: assessment.trim(),
        plan: plan.trim(),
      }),
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Private SOAP note recorded.')
      setSubjective('')
      setObjective('')
      setAssessment('')
      setPlan('')
      setAppointmentId('')
      setShowComposer(false)
      queryClient.invalidateQueries({ queryKey: notesQueryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to save SOAP note.')
    },
  })

  const updateMutation = useMutation({
    mutationFn: (noteId: string) =>
      updateClinicalNote(token, clinicSlug, patientId, noteId, {
        subjective: editSubjective.trim(),
        objective: editObjective.trim(),
        assessment: editAssessment.trim(),
        plan: editPlan.trim(),
      }),
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Private SOAP note updated.')
      setEditingNoteId(null)
      queryClient.invalidateQueries({ queryKey: notesQueryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to update SOAP note.')
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (noteId: string) => archiveClinicalNote(token, clinicSlug, patientId, noteId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      queryClient.invalidateQueries({ queryKey: notesQueryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to archive SOAP note.')
    },
  })

  // Clean RBAC presentation for receptionist / patient (server also strictly enforces 403)
  if (!hasClinicalAccess) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 space-y-1.5">
        <div className="flex items-center gap-2 font-bold">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          Private Clinical SOAP Notes Restricted
        </div>
        <p className="text-amber-800">
          Clinical SOAP notes are private medical records restricted to{' '}
          <strong>clinic owners, associate dentists, and hygienists</strong> under clinic RBAC and
          RA 10173 data-minimization rules. Server-side access control rejects unauthorized requests.
        </p>
      </div>
    )
  }

  function handleCreateSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMsg(null)
    createMutation.mutate()
  }

  function beginEdit(note: ClinicalNoteRecord) {
    setEditingNoteId(note.id)
    setEditSubjective(note.subjective)
    setEditObjective(note.objective)
    setEditAssessment(note.assessment)
    setEditPlan(note.plan)
    setErrorMsg(null)
  }

  const notes = data?.data ?? []
  const appointments = appointmentsData?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <FileText className="h-4 w-4 text-indigo-700" aria-hidden="true" />
            Private Clinical SOAP Notes
          </h3>
          <p className="text-xs text-slate-500">
            Clinical roles only (Owner · Associate Dentist · Hygienist) — hidden from receptionists
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowComposer((v) => !v)
            setErrorMsg(null)
          }}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
        >
          {showComposer ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Cancel
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New SOAP Note
            </>
          )}
        </button>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {/* SOAP Note Composer */}
      {showComposer && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 space-y-3"
        >
          {appointments.length > 0 && (
            <div>
              <label htmlFor="soap_appointment" className="block text-xs font-medium text-slate-700">
                Link to Appointment (optional)
              </label>
              <select
                id="soap_appointment"
                value={appointmentId}
                onChange={(e) => setAppointmentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">No linked appointment</option>
                {appointments.map((appt) => (
                  <option key={appt.id} value={appt.id}>
                    {new Date(appt.scheduled_start).toLocaleString('en-PH')} ·{' '}
                    {appt.chair_label ?? 'Chair TBD'} ({appt.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="soap_subjective" className="block text-xs font-bold text-slate-800">
                S — Subjective *
              </label>
              <textarea
                id="soap_subjective"
                required
                rows={3}
                placeholder="Chief complaint, pain duration, sensitivity triggers, patient-reported history…"
                value={subjective}
                onChange={(e) => setSubjective(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label htmlFor="soap_objective" className="block text-xs font-bold text-slate-800">
                O — Objective *
              </label>
              <textarea
                id="soap_objective"
                required
                rows={3}
                placeholder="Clinical exam findings, vitals, radiograph notes, percussion/vitality tests…"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label htmlFor="soap_assessment" className="block text-xs font-bold text-slate-800">
                A — Assessment *
              </label>
              <textarea
                id="soap_assessment"
                required
                rows={3}
                placeholder="Working diagnosis, differential diagnoses, caries/periodontal classification…"
                value={assessment}
                onChange={(e) => setAssessment(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label htmlFor="soap_plan" className="block text-xs font-bold text-slate-800">
                P — Plan *
              </label>
              <textarea
                id="soap_plan"
                required
                rows={3}
                placeholder="Procedures performed today, prescriptions, post-op instructions, next visit plan…"
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={createMutation.isPending}
            className="rounded-lg bg-indigo-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800 disabled:opacity-60"
          >
            {createMutation.isPending ? 'Recording…' : 'Record SOAP Note'}
          </button>
        </form>
      )}

      {/* Existing SOAP Notes */}
      {isLoading ? (
        <p className="text-xs text-slate-500">Loading private SOAP notes…</p>
      ) : isError ? (
        <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error instanceof Error ? error.message : 'Unable to load clinical SOAP notes.'}</span>
        </div>
      ) : notes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
          No clinical SOAP notes recorded for this patient yet.
        </div>
      ) : (
        <div className="space-y-3">
          {notes.map((note) => {
            const isEditing = editingNoteId === note.id
            return (
              <article
                key={note.id}
                className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                  <div className="space-y-0.5">
                    <p className="text-xs font-bold text-slate-900">
                      {note.author_name ?? 'Clinician'}
                    </p>
                    <p className="hc-font-mono tabular-nums text-[11px] text-slate-500">
                      Recorded{' '}
                      {note.recorded_at
                        ? new Date(note.recorded_at).toLocaleString('en-PH')
                        : '—'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {note.appointment && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-800">
                        <CalendarClock className="h-3 w-3" aria-hidden="true" />
                        {note.appointment.chair_label ?? 'Visit'}
                      </span>
                    )}

                    {!isEditing && (
                      <button
                        type="button"
                        aria-label="Edit SOAP note"
                        onClick={() => beginEdit(note)}
                        className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}

                    <button
                      type="button"
                      title="Archive SOAP note (RA 9484 soft-delete)"
                      aria-label="Archive SOAP note"
                      onClick={() => archiveMutation.mutate(note.id)}
                      className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
                    >
                      <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {isEditing ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      updateMutation.mutate(note.id)
                    }}
                    className="space-y-2.5"
                  >
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          S — Subjective
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={editSubjective}
                          onChange={(e) => setEditSubjective(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          O — Objective
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={editObjective}
                          onChange={(e) => setEditObjective(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          A — Assessment
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={editAssessment}
                          onChange={(e) => setEditAssessment(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700">
                          P — Plan
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={editPlan}
                          onChange={(e) => setEditPlan(e.target.value)}
                          className="mt-1 w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="submit"
                        disabled={updateMutation.isPending}
                        className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {updateMutation.isPending ? 'Saving…' : 'Save Changes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingNoteId(null)}
                        className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                ) : (
                  <dl className="grid gap-2.5 sm:grid-cols-2 text-xs">
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <dt className="font-bold text-slate-700">S · Subjective</dt>
                      <dd className="mt-1 whitespace-pre-wrap text-slate-800">{note.subjective}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <dt className="font-bold text-slate-700">O · Objective</dt>
                      <dd className="mt-1 whitespace-pre-wrap text-slate-800">{note.objective}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <dt className="font-bold text-slate-700">A · Assessment</dt>
                      <dd className="mt-1 whitespace-pre-wrap text-slate-800">{note.assessment}</dd>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-2.5">
                      <dt className="font-bold text-slate-700">P · Plan</dt>
                      <dd className="mt-1 whitespace-pre-wrap text-slate-800">{note.plan}</dd>
                    </div>
                  </dl>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
