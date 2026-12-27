import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  ArchiveRestore,
  ClipboardList,
  FileText,
  Plus,
  Search,
  ShieldCheck,
  Smile,
  UserPlus,
  X,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import {
  ApiRequestError,
  archivePatient,
  createWalkInPatient,
  fetchPatients,
  restorePatient,
  updatePatient,
} from '../../lib/api'
import { getClinicDb } from '../../lib/dexie'
import {
  enqueueWalkInPatient,
  isOfflineNetworkError,
  subscribeOutboxChanges,
} from '../../lib/sync'
import type { ClinicRole, CreateWalkInPatientPayload, PatientRecord } from '../../types/api'
import { canAccessClinicalSoapNotes } from '../clinical/clinicalRbac'
import { SoapNotesPanel } from '../clinical/SoapNotesPanel'
import { TreatmentPlansPanel } from '../clinical/TreatmentPlansPanel'
import { PatientMediaGallery } from '../media/PatientMediaGallery'
import { AllergyAlertBanner } from './AllergyAlertBanner'

interface PatientDirectoryViewProps {
  token: string
  clinicId: string
  clinicSlug: string
  role: ClinicRole
  onOpenOdontogram?: (patientId: string) => void
  onOpenClinical?: (patientId: string) => void
}

type PatientChartTab = 'overview' | 'treatment_plans' | 'soap_notes'

export function PatientDirectoryView({
  token,
  clinicId,
  clinicSlug,
  role,
  onOpenOdontogram,
  onOpenClinical,
}: PatientDirectoryViewProps) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [archiveFilter, setArchiveFilter] = useState<'exclude' | 'only' | 'with'>('exclude')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [chartTab, setChartTab] = useState<PatientChartTab>('overview')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [cachedPatients, setCachedPatients] = useState<PatientRecord[]>([])
  const [pendingWalkIns, setPendingWalkIns] = useState<PatientRecord[]>([])

  // Walk-in create form state
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [birthdate, setBirthdate] = useState('')
  const [sex, setSex] = useState<'female' | 'male' | 'other' | 'prefer_not_to_say'>('female')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [guardianName, setGuardianName] = useState('')
  const [allergiesCsv, setAllergiesCsv] = useState('')
  const [medicalNotes, setMedicalNotes] = useState('')

  // Inline demographics, allergy & notes editor for selected patient
  const [editFirstName, setEditFirstName] = useState<string | null>(null)
  const [editLastName, setEditLastName] = useState<string | null>(null)
  const [editPhone, setEditPhone] = useState<string | null>(null)
  const [editEmail, setEditEmail] = useState<string | null>(null)
  const [editBirthdate, setEditBirthdate] = useState<string | null>(null)
  const [editMedicalNotes, setEditMedicalNotes] = useState<string | null>(null)
  const [editAllergiesCsv, setEditAllergiesCsv] = useState<string | null>(null)
  const [editGuardian, setEditGuardian] = useState<string | null>(null)

  function clearEditDrafts() {
    setEditFirstName(null)
    setEditLastName(null)
    setEditPhone(null)
    setEditEmail(null)
    setEditBirthdate(null)
    setEditMedicalNotes(null)
    setEditAllergiesCsv(null)
    setEditGuardian(null)
  }

  const canArchive = role === 'owner' || role === 'associate_dentist'
  const canViewSoapNotes = canAccessClinicalSoapNotes(role)
  const effectiveChartTab: PatientChartTab =
    chartTab === 'soap_notes' && !canViewSoapNotes ? 'overview' : chartTab

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', search, archiveFilter],
    queryFn: () => fetchPatients(token, clinicSlug, { q: search, archived: archiveFilter }),
  })

  const loadDexiePatients = useCallback(async () => {
    try {
      const db = getClinicDb(clinicId)
      const rows = await db.patientsCache.toArray()
      const synced: PatientRecord[] = []
      const pending: PatientRecord[] = []
      for (const row of rows) {
        if (row.pendingSync) {
          pending.push({ ...row.record, pending_sync: true })
        } else {
          synced.push(row.record)
        }
      }
      setCachedPatients(synced)
      setPendingWalkIns(pending)
    } catch {
      // Ignore IndexedDB errors
    }
  }, [clinicId])

  useEffect(() => {
    let cancelled = false
    const readCache = () => {
      const db = getClinicDb(clinicId)
      db.patientsCache
        .toArray()
        .then((rows) => {
          if (cancelled) return
          const synced: PatientRecord[] = []
          const pending: PatientRecord[] = []
          for (const row of rows) {
            if (row.pendingSync) {
              pending.push({ ...row.record, pending_sync: true })
            } else {
              synced.push(row.record)
            }
          }
          setCachedPatients(synced)
          setPendingWalkIns(pending)
        })
        .catch(() => {
          // Ignore IndexedDB errors
        })
    }

    readCache()
    const unsubscribe = subscribeOutboxChanges(clinicId, readCache)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [clinicId])

  // Mirror active patient list into tenant-scoped Dexie cache (`ngititap_${clinicId}`)
  useEffect(() => {
    if (!data?.data || archiveFilter !== 'exclude') return
    const db = getClinicDb(clinicId)
    const rows = data.data.map((record) => ({
      id: record.id,
      lastName: record.last_name,
      phone: record.phone,
      updatedAt: record.updated_at ?? new Date().toISOString(),
      pendingSync: false,
      record,
    }))
    db.patientsCache
      .bulkPut(rows)
      .then(() => loadDexiePatients())
      .catch(() => {
        // Ignore IndexedDB quota/privacy errors
      })
  }, [clinicId, data, archiveFilter, loadDexiePatients])

  const usingOfflineCache = isError && (cachedPatients.length > 0 || pendingWalkIns.length > 0)
  const patients = useMemo(() => {
    const base = data?.data ?? (usingOfflineCache ? cachedPatients : [])
    if (archiveFilter === 'only') return base
    const query = search.trim().toLowerCase()
    const visiblePending = query
      ? pendingWalkIns.filter(
          (p) =>
            p.first_name.toLowerCase().includes(query) ||
            p.last_name.toLowerCase().includes(query) ||
            p.phone.toLowerCase().includes(query) ||
            (p.email ?? '').toLowerCase().includes(query),
        )
      : pendingWalkIns
    return [...visiblePending, ...base]
  }, [archiveFilter, cachedPatients, data?.data, pendingWalkIns, search, usingOfflineCache])

  const selectedPatient: PatientRecord | null =
    patients.find((p) => p.id === selectedId) ?? patients[0] ?? null

  const createMutation = useMutation({
    mutationFn: async () => {
      const payload: CreateWalkInPatientPayload = {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        birthdate,
        sex,
        phone: phone.trim(),
        email: email.trim() || null,
        guardian_name: guardianName.trim() || null,
        life_threatening_allergies: allergiesCsv
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        medical_history_json: medicalNotes.trim() ? { notes: medicalNotes.trim() } : {},
      }

      const idempotencyKey = crypto.randomUUID()

      if (!navigator.onLine) {
        const queued = await enqueueWalkInPatient(clinicId, payload, idempotencyKey)
        return { queuedOffline: true as const, localPatientId: queued.localPatientId, payload }
      }

      try {
        const res = await createWalkInPatient(token, clinicSlug, payload, idempotencyKey)
        return { queuedOffline: false as const, res }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          const queued = await enqueueWalkInPatient(clinicId, payload, idempotencyKey)
          return { queuedOffline: true as const, localPatientId: queued.localPatientId, payload }
        }
        throw err
      }
    },
    onSuccess: (result) => {
      setActionError(null)
      setShowCreateForm(false)
      setFirstName('')
      setLastName('')
      setBirthdate('')
      setPhone('')
      setEmail('')
      setGuardianName('')
      setAllergiesCsv('')
      setMedicalNotes('')

      if (result.queuedOffline) {
        setActionNotice(
          `Offline mode: queued walk-in chart for ${result.payload.first_name} ${result.payload.last_name} in local Dexie outbox. It will sync automatically when online.`,
        )
        setSelectedId(result.localPatientId)
        void loadDexiePatients()
        return
      }

      setActionNotice(
        `Created walk-in chart for ${result.res.patient.first_name} ${result.res.patient.last_name}.`,
      )
      setSelectedId(result.res.patient.id)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'patients'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(err instanceof ApiRequestError ? err.message : 'Failed to create patient.')
    },
  })

  const updateMutation = useMutation({
    mutationFn: (patient: PatientRecord) => {
      const allergies = (editAllergiesCsv ?? patient.life_threatening_allergies.join(', '))
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      const guardian = (editGuardian ?? patient.guardian_name ?? '').trim() || null
      const existingNotes =
        typeof patient.medical_history_json?.notes === 'string'
          ? patient.medical_history_json.notes
          : ''
      const nextNotes = (editMedicalNotes ?? existingNotes).trim()
      const nextMedicalHistory: Record<string, unknown> = {
        ...(patient.medical_history_json ?? {}),
        ...(nextNotes ? { notes: nextNotes } : { notes: null }),
      }

      return updatePatient(token, clinicSlug, patient.id, {
        first_name: (editFirstName ?? patient.first_name).trim(),
        last_name: (editLastName ?? patient.last_name).trim(),
        phone: (editPhone ?? patient.phone).trim(),
        email: (editEmail ?? patient.email ?? '').trim() || null,
        birthdate: (editBirthdate ?? patient.birthdate ?? '').trim() || undefined,
        life_threatening_allergies: allergies,
        guardian_name: guardian,
        medical_history_json: nextMedicalHistory,
      })
    },
    onSuccess: (res) => {
      setActionError(null)
      setActionNotice(`Updated chart for ${res.patient.first_name} ${res.patient.last_name}.`)
      clearEditDrafts()
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'patients'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(err instanceof ApiRequestError ? err.message : 'Failed to update patient.')
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (patientId: string) => archivePatient(token, clinicSlug, patientId),
    onSuccess: (res) => {
      setActionError(null)
      setActionNotice(res.message)
      setSelectedId(null)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'patients'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(err instanceof ApiRequestError ? err.message : 'Failed to archive patient.')
    },
  })

  const restoreMutation = useMutation({
    mutationFn: (patientId: string) => restorePatient(token, clinicSlug, patientId),
    onSuccess: (res) => {
      setActionError(null)
      setActionNotice(res.message)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'patients'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(err instanceof ApiRequestError ? err.message : 'Failed to restore patient.')
    },
  })

  function handleCreateSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setActionError(null)
    createMutation.mutate()
  }

  return (
    <div className="mt-5 space-y-5">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              placeholder="Search name, +63 mobile, or email…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search patients"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <select
            aria-label="Archive filter"
            value={archiveFilter}
            onChange={(e) => {
              setArchiveFilter(e.target.value as 'exclude' | 'only' | 'with')
              setSelectedId(null)
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="exclude">Active Charts</option>
            <option value="only">Archived (RA 9484)</option>
            <option value="with">All Charts</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          {data?.meta && (
            <span className="hc-font-mono tabular-nums rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700">
              {data.meta.active_count} / {data.meta.patient_cap} active ({data.meta.plan_tier.replace('_', ' ')})
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setShowCreateForm((v) => !v)
              setActionError(null)
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {showCreateForm ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Walk-In Patient
              </>
            )}
          </button>
        </div>
      </div>

      {actionNotice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {actionNotice}
        </div>
      )}
      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}

      {/* Walk-In Creation Panel */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            New Walk-In Patient Chart
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <input
              type="text"
              required
              placeholder="First Name *"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="text"
              required
              placeholder="Last Name *"
              value={lastName}
              onChange={(e) => setLastName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="tel"
              required
              placeholder="Mobile (+639… or 09…) *"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="date"
              required
              aria-label="Birthdate"
              value={birthdate}
              onChange={(e) => setBirthdate(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <select
              aria-label="Sex"
              value={sex}
              onChange={(e) =>
                setSex(e.target.value as 'female' | 'male' | 'other' | 'prefer_not_to_say')
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="female">Female</option>
              <option value="male">Male</option>
              <option value="other">Other</option>
              <option value="prefer_not_to_say">Prefer not to say</option>
            </select>
            <input
              type="email"
              placeholder="Email (optional)"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <input
              type="text"
              placeholder="Guardian Name (pediatric optional)"
              value={guardianName}
              onChange={(e) => setGuardianName(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
            <input
              type="text"
              placeholder="Life-Threatening Allergies (comma-separated, e.g. Penicillin, Latex)"
              value={allergiesCsv}
              onChange={(e) => setAllergiesCsv(e.target.value)}
              className="rounded-lg border border-red-200 bg-white px-3 py-2 text-sm"
            />
          </div>

          <textarea
            rows={2}
            placeholder="Medical history notes (optional)"
            value={medicalNotes}
            onChange={(e) => setMedicalNotes(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />

          <button
            type="submit"
            disabled={createMutation.isPending}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {createMutation.isPending ? 'Saving…' : 'Create Walk-In Chart'}
          </button>
        </form>
      )}

      {/* Split Directory + Clinical Chart Detail */}
      {isLoading ? (
        <p className="text-sm text-slate-500">Loading patient directory…</p>
      ) : isError && !usingOfflineCache ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error instanceof Error ? error.message : 'Unable to load patients.'}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
          {/* Patient List */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
            {patients.length === 0 ? (
              <p className="p-6 text-center text-sm text-slate-500">
                No patient charts match your current filter.
              </p>
            ) : (
              patients.map((patient) => {
                const isSelected = selectedPatient?.id === patient.id
                return (
                  <button
                    key={patient.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(patient.id)
                      clearEditDrafts()
                    }}
                    className={`w-full px-4 py-3.5 text-left transition flex flex-col gap-1.5 ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-sm">
                        {patient.last_name}, {patient.first_name}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {patient.pending_sync && (
                          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-800">
                            Pending Sync
                          </span>
                        )}
                        {patient.deleted_at && (
                          <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-700">
                            Archived
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                            isSelected
                              ? 'bg-white/15 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {patient.is_walk_in ? 'Walk-In' : 'Portal'}
                        </span>
                      </div>
                    </div>

                    <div
                      className={`hc-font-mono tabular-nums text-xs flex flex-wrap items-center gap-x-3 gap-y-1 ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      <span>{patient.phone}</span>
                      {patient.birthdate && <span>DOB: {patient.birthdate}</span>}
                    </div>

                    {patient.life_threatening_allergies.length > 0 && (
                      <div className="pt-0.5">
                        <AllergyAlertBanner
                          allergies={patient.life_threatening_allergies}
                          compact
                        />
                      </div>
                    )}
                  </button>
                )
              })
            )}
          </div>

          {/* Clinical Chart Detail Panel */}
          {selectedPatient ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">
                    {selectedPatient.first_name} {selectedPatient.last_name}
                  </h2>
                  <p className="hc-font-mono tabular-nums text-xs text-slate-500">
                    {selectedPatient.phone}
                    {selectedPatient.email ? ` · ${selectedPatient.email}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {onOpenOdontogram && !selectedPatient.deleted_at && (
                    <button
                      type="button"
                      onClick={() => onOpenOdontogram(selectedPatient.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-teal-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                      Odontogram
                    </button>
                  )}

                  {onOpenClinical && !selectedPatient.deleted_at && (
                    <button
                      type="button"
                      onClick={() => onOpenClinical(selectedPatient.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-800"
                    >
                      <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                      Plans{canViewSoapNotes ? ' & SOAP' : ''}
                    </button>
                  )}

                  {canArchive &&
                    (selectedPatient.deleted_at ? (
                      <button
                        type="button"
                        disabled={restoreMutation.isPending}
                        onClick={() => restoreMutation.mutate(selectedPatient.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                      >
                        <ArchiveRestore className="h-3.5 w-3.5" aria-hidden="true" />
                        Restore
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={archiveMutation.isPending}
                        onClick={() => archiveMutation.mutate(selectedPatient.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive (RA 9484)
                      </button>
                    ))}
                </div>
              </div>

              {/* Persistent Red Allergy Alert Banner */}
              <AllergyAlertBanner allergies={selectedPatient.life_threatening_allergies} />

              {/* Patient Chart Sub-Tabs (SOAP Notes cleanly hidden from receptionists; server also enforces 403) */}
              <div
                role="tablist"
                aria-label="Patient chart sections"
                className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-white p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveChartTab === 'overview'}
                  onClick={() => setChartTab('overview')}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveChartTab === 'overview'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  Overview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveChartTab === 'treatment_plans'}
                  onClick={() => setChartTab('treatment_plans')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveChartTab === 'treatment_plans'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <ClipboardList className="h-3 w-3" aria-hidden="true" />
                  Treatment Plans
                </button>
                {canViewSoapNotes && (
                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveChartTab === 'soap_notes'}
                    onClick={() => setChartTab('soap_notes')}
                    className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                      effectiveChartTab === 'soap_notes'
                        ? 'bg-indigo-700 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <FileText className="h-3 w-3" aria-hidden="true" />
                    SOAP Notes
                  </button>
                )}
              </div>

              {effectiveChartTab === 'treatment_plans' ? (
                <TreatmentPlansPanel
                  token={token}
                  clinicSlug={clinicSlug}
                  patientId={selectedPatient.id}
                  role={role}
                  compact
                />
              ) : effectiveChartTab === 'soap_notes' && canViewSoapNotes ? (
                <SoapNotesPanel
                  token={token}
                  clinicSlug={clinicSlug}
                  patientId={selectedPatient.id}
                  role={role}
                />
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-white p-3.5 text-xs">
                    <div>
                      <dt className="text-slate-500">Birthdate</dt>
                      <dd className="hc-font-mono tabular-nums font-semibold text-slate-900">
                        {selectedPatient.birthdate ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500">Sex</dt>
                      <dd className="font-semibold capitalize text-slate-900">
                        {selectedPatient.sex.replaceAll('_', ' ')}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-500">Guardian</dt>
                      <dd className="font-semibold text-slate-900">
                        {selectedPatient.guardian_name ?? 'None'}
                      </dd>
                    </div>
                    {typeof selectedPatient.medical_history_json?.notes === 'string' && (
                      <div className="col-span-2">
                        <dt className="text-slate-500">Medical History Notes</dt>
                        <dd className="text-slate-800">{selectedPatient.medical_history_json.notes}</dd>
                      </div>
                    )}
                  </dl>

                  {selectedPatient.consents.length > 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
                      <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        RA 10173 Privacy Consent ({selectedPatient.consents[0].consent_version}) signed
                      </span>
                    </div>
                  )}

                  {/* Quick Demographics, Allergy & Guardian Update (active charts only) */}
                  {!selectedPatient.deleted_at && (
                    <div className="space-y-3 border-t border-slate-200 pt-4">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-600">
                        Quick Chart Update
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="edit_first_name"
                            className="block text-xs font-medium text-slate-700"
                          >
                            First Name
                          </label>
                          <input
                            id="edit_first_name"
                            type="text"
                            value={editFirstName ?? selectedPatient.first_name}
                            onChange={(e) => setEditFirstName(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit_last_name"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Last Name
                          </label>
                          <input
                            id="edit_last_name"
                            type="text"
                            value={editLastName ?? selectedPatient.last_name}
                            onChange={(e) => setEditLastName(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit_phone"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Phone
                          </label>
                          <input
                            id="edit_phone"
                            type="tel"
                            value={editPhone ?? selectedPatient.phone}
                            onChange={(e) => setEditPhone(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit_birthdate"
                            className="block text-xs font-medium text-slate-700"
                          >
                            Birthdate
                          </label>
                          <input
                            id="edit_birthdate"
                            type="date"
                            value={editBirthdate ?? selectedPatient.birthdate ?? ''}
                            onChange={(e) => setEditBirthdate(e.target.value)}
                            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                          />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="edit_email"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Email
                        </label>
                        <input
                          id="edit_email"
                          type="email"
                          value={editEmail ?? selectedPatient.email ?? ''}
                          onChange={(e) => setEditEmail(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit_allergies"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Life-Threatening Allergies (comma-separated)
                        </label>
                        <input
                          id="edit_allergies"
                          type="text"
                          value={
                            editAllergiesCsv ?? selectedPatient.life_threatening_allergies.join(', ')
                          }
                          onChange={(e) => setEditAllergiesCsv(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit_guardian"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Guardian Name
                        </label>
                        <input
                          id="edit_guardian"
                          type="text"
                          value={editGuardian ?? selectedPatient.guardian_name ?? ''}
                          onChange={(e) => setEditGuardian(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit_medical_notes"
                          className="block text-xs font-medium text-slate-700"
                        >
                          Medical History Notes
                        </label>
                        <textarea
                          id="edit_medical_notes"
                          rows={2}
                          value={
                            editMedicalNotes ??
                            (typeof selectedPatient.medical_history_json?.notes === 'string'
                              ? selectedPatient.medical_history_json.notes
                              : '')
                          }
                          onChange={(e) => setEditMedicalNotes(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={updateMutation.isPending}
                        onClick={() => updateMutation.mutate(selectedPatient)}
                        className="rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                      >
                        {updateMutation.isPending ? 'Updating…' : 'Save Chart Updates'}
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Private Clinical Media & Sealed RA 10173 Consent PDFs */}
              <PatientMediaGallery
                token={token}
                clinicSlug={clinicSlug}
                patientId={selectedPatient.id}
                role={role}
                isPatientArchived={Boolean(selectedPatient.deleted_at)}
              />
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
              Select a patient to view their clinical chart.
            </div>
          )}
        </div>
      )}
    </div>
  )
}
