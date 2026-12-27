import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  Check,
  ClipboardList,
  Copy,
  FileText,
  History,
  Link2,
  Plus,
  Search,
  ShieldCheck,
  Smile,
  UserPlus,
  X,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  ApiRequestError,
  archivePatient,
  createPatientPortalInvite,
  createWalkInPatient,
  fetchPatientDuplicates,
  fetchPatients,
  restorePatient,
  updatePatient,
} from '../../lib/api'
import { getClinicDb } from '../../lib/dexie'
import { formatAuditActionLabel, formatPhtDateTime } from '../../lib/formatters'
import { clinicQueryKeys } from '../../lib/queryKeys'
import {
  enqueueWalkInPatient,
  isOfflineNetworkError,
  subscribeOutboxChanges,
} from '../../lib/sync'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import type {
  ClinicRole,
  CreateWalkInPatientPayload,
  PatientPortalInviteResponse,
  PatientRecord,
} from '../../types/api'
import { canAccessClinicalSoapNotes } from '../clinical/clinicalRbac'
import { SoapNotesPanel } from '../clinical/SoapNotesPanel'
import { TreatmentPlansPanel } from '../clinical/TreatmentPlansPanel'
import { PatientMediaGallery } from '../media/PatientMediaGallery'
import { fetchAuditLogs } from '../settings/auditLogsApi'
import { AllergyAlertBanner } from './AllergyAlertBanner'

interface PatientDirectoryViewProps {
  token: string
  clinicId: string
  clinicSlug: string
  role: ClinicRole
  initialSearch?: string
  onSearchChange?: (nextSearch: string) => void
  onOpenOdontogram?: (patientId: string) => void
  onOpenClinical?: (patientId: string) => void
}

type PatientChartTab = 'overview' | 'treatment_plans' | 'soap_notes'

export function PatientDirectoryView({
  token,
  clinicId,
  clinicSlug,
  role,
  initialSearch = '',
  onSearchChange,
  onOpenOdontogram,
  onOpenClinical,
}: PatientDirectoryViewProps) {
  const queryClient = useQueryClient()
  const [prevInitialSearch, setPrevInitialSearch] = useState(initialSearch)
  const [localSearch, setLocalSearch] = useState(initialSearch)
  if (initialSearch !== prevInitialSearch) {
    setPrevInitialSearch(initialSearch)
    setLocalSearch(initialSearch)
  }
  const search = localSearch
  const debouncedSearch = useDebouncedValue(search, 250)
  const [archiveFilter, setArchiveFilter] = useState<'exclude' | 'only' | 'with'>('exclude')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [chartTab, setChartTab] = useState<PatientChartTab>('overview')
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [inviteModalPatient, setInviteModalPatient] = useState<PatientRecord | null>(null)
  const [generatedInvite, setGeneratedInvite] = useState<
    PatientPortalInviteResponse['invite'] | null
  >(null)
  const [copiedInvite, setCopiedInvite] = useState(false)
  const [timelineDrawerPatient, setTimelineDrawerPatient] = useState<PatientRecord | null>(null)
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
  const canViewActivityTimeline = canViewSoapNotes
  const effectiveChartTab: PatientChartTab =
    chartTab === 'soap_notes' && !canViewSoapNotes ? 'overview' : chartTab

  const debouncedWalkInPhone = useDebouncedValue(phone.trim(), 300)
  const debouncedWalkInFirst = useDebouncedValue(firstName.trim(), 300)
  const debouncedWalkInLast = useDebouncedValue(lastName.trim(), 300)
  const debouncedWalkInDob = useDebouncedValue(birthdate.trim(), 300)

  const shouldCheckDuplicates =
    showCreateForm &&
    (debouncedWalkInPhone.replace(/\D/g, '').length >= 7 ||
      (debouncedWalkInFirst.length >= 2 &&
        debouncedWalkInLast.length >= 2 &&
        debouncedWalkInDob.length === 10))

  const duplicateCheckParams = useMemo(
    () => ({
      phone: debouncedWalkInPhone.replace(/\D/g, '').length >= 7 ? debouncedWalkInPhone : undefined,
      first_name: debouncedWalkInFirst || undefined,
      last_name: debouncedWalkInLast || undefined,
      birthdate: debouncedWalkInDob || undefined,
    }),
    [debouncedWalkInPhone, debouncedWalkInFirst, debouncedWalkInLast, debouncedWalkInDob],
  )

  const { data: duplicateMatchesData } = useQuery({
    queryKey: clinicQueryKeys(clinicSlug).patientDuplicates(duplicateCheckParams),
    queryFn: () => fetchPatientDuplicates(token, clinicSlug, duplicateCheckParams),
    enabled: shouldCheckDuplicates,
    staleTime: 10_000,
  })
  const duplicateMatches = duplicateMatchesData?.data ?? []

  const {
    data: patientTimelineData,
    isLoading: timelineLoading,
    isError: timelineIsError,
    error: timelineError,
  } = useQuery({
    queryKey: clinicQueryKeys(clinicSlug).patientAuditTimeline(timelineDrawerPatient?.id ?? ''),
    queryFn: () =>
      fetchAuditLogs(token, clinicSlug, {
        auditable_type: 'patient',
        auditable_id: timelineDrawerPatient!.id,
        per_page: 50,
      }),
    enabled: Boolean(timelineDrawerPatient && canViewActivityTimeline),
  })

  const portalInviteMutation = useMutation({
    mutationFn: (patientId: string) => createPatientPortalInvite(token, clinicSlug, patientId),
    onSuccess: (res) => {
      setGeneratedInvite(res.invite)
      setCopiedInvite(false)
    },
  })

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', debouncedSearch, archiveFilter],
    queryFn: () =>
      fetchPatients(token, clinicSlug, { q: debouncedSearch, archived: archiveFilter }),
    placeholderData: keepPreviousData,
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
      phone: record.phone ?? '',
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
            (p.phone ?? '').toLowerCase().includes(query) ||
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
        phone: phone.trim() || null,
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
        phone: (editPhone ?? patient.phone ?? '').trim() || undefined,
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
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: 'var(--hc-on-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              placeholder="Search name, chart #, +63 mobile, or email…"
              value={search}
              onChange={(e) => {
                setLocalSearch(e.target.value)
              }}
              aria-label="Search patients"
              className="w-full rounded-lg border py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--hc-primary)]"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>

          <select
            aria-label="Archive filter"
            value={archiveFilter}
            onChange={(e) => {
              setArchiveFilter(e.target.value as 'exclude' | 'only' | 'with')
              setSelectedId(null)
            }}
            className="rounded-lg border px-3 py-2 text-sm"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <option value="exclude">Active Charts</option>
            <option value="only">Archived (RA 9484)</option>
            <option value="with">All Charts</option>
          </select>
        </div>

        <div className="flex items-center gap-3">
          {data?.meta && (
            <span
              className="hc-font-mono tabular-nums rounded-full px-3 py-1 text-xs font-medium"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                color: 'var(--hc-on-muted)',
                border: '1px solid var(--hc-outline)',
              }}
            >
              {data.meta.active_count} / {data.meta.patient_cap} active ({data.meta.plan_tier.replace('_', ' ')})
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setShowCreateForm((v) => !v)
              setActionError(null)
            }}
            className="hc-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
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
          className="rounded-xl border p-5 space-y-4"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div
            className="flex items-center gap-2 text-sm font-bold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <UserPlus className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
            New Walk-In Patient Chart
          </div>

          {duplicateMatches.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950 space-y-2"
            >
              <div className="flex items-center gap-2 font-bold">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>
                  Possible duplicate chart{duplicateMatches.length > 1 ? 's' : ''} detected in this
                  clinic
                </span>
              </div>
              <ul className="space-y-1.5">
                {duplicateMatches.map((match) => (
                  <li
                    key={match.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-3 py-2 border border-amber-200"
                  >
                    <div>
                      <span className="font-semibold">
                        {match.first_name} {match.last_name}
                      </span>{' '}
                      <span className="hc-font-mono text-[11px] text-amber-900">
                        {match.phone ?? 'No phone'}
                        {match.birthdate ? ` · DOB ${match.birthdate}` : ''}
                      </span>{' '}
                      <span className="rounded bg-amber-200/70 px-1.5 py-0.5 text-[10px] font-semibold">
                        {match.match_reasons
                          .map((r) => (r === 'phone' ? 'Same phone' : 'Same name & DOB'))
                          .join(' + ')}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowCreateForm(false)
                        setSelectedId(match.id)
                      }}
                      className="rounded-md bg-amber-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-900"
                    >
                      Open Existing Chart
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="walkin_first_name"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                First Name *
              </label>
              <input
                id="walkin_first_name"
                type="text"
                required
                placeholder="First Name *"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="walkin_last_name"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Last Name *
              </label>
              <input
                id="walkin_last_name"
                type="text"
                required
                placeholder="Last Name *"
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="walkin_phone"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Mobile (optional)
              </label>
              <input
                id="walkin_phone"
                type="tel"
                placeholder="Mobile (+639… or 09…) *"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="walkin_birthdate"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Birthdate *
              </label>
              <input
                id="walkin_birthdate"
                type="date"
                required
                aria-label="Birthdate"
                value={birthdate}
                onChange={(e) => setBirthdate(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="walkin_sex"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Sex
              </label>
              <select
                id="walkin_sex"
                aria-label="Sex"
                value={sex}
                onChange={(e) =>
                  setSex(e.target.value as 'female' | 'male' | 'other' | 'prefer_not_to_say')
                }
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="walkin_email"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Email (optional)
              </label>
              <input
                id="walkin_email"
                type="email"
                placeholder="Email (optional)"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="walkin_guardian"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Guardian Name (pediatric optional)
              </label>
              <input
                id="walkin_guardian"
                type="text"
                placeholder="Guardian Name (pediatric optional)"
                value={guardianName}
                onChange={(e) => setGuardianName(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="walkin_allergies"
                className="mb-1 block text-xs font-semibold"
                style={{ color: 'var(--hc-error)' }}
              >
                Life-Threatening Allergies (comma-separated)
              </label>
              <input
                id="walkin_allergies"
                type="text"
                placeholder="Life-Threatening Allergies (comma-separated, e.g. Penicillin, Latex)"
                value={allergiesCsv}
                onChange={(e) => setAllergiesCsv(e.target.value)}
                className="w-full rounded-lg border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-error)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="walkin_medical_notes"
              className="mb-1 block text-xs font-semibold"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Medical History Notes (optional)
            </label>
            <textarea
              id="walkin_medical_notes"
              rows={2}
              placeholder="Medical history notes (optional)"
              value={medicalNotes}
              onChange={(e) => setMedicalNotes(e.target.value)}
              className="w-full rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>

          <button
            type="submit"
            disabled={createMutation.isPending}
            className="hc-btn-primary rounded-lg px-4 py-2 text-xs font-semibold disabled:opacity-60"
          >
            {createMutation.isPending ? 'Saving…' : 'Create Walk-In Chart'}
          </button>
        </form>
      )}

      {/* Split Directory + Clinical Chart Detail */}
      {isLoading ? (
        <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
          <SkeletonBlock variant="rows" count={5} label="Loading patient directory…" />
          <SkeletonBlock
            variant="block"
            itemHeightClassName="h-64"
            label="Loading patient chart detail…"
          />
        </div>
      ) : isError && !usingOfflineCache ? (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          {error instanceof Error ? error.message : 'Unable to load patients.'}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.1fr_1fr]">
          {/* Patient List */}
          <div
            className="divide-y rounded-xl border overflow-hidden"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            {patients.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-medium" style={{ color: 'var(--hc-on-muted)' }}>
                  No patient charts match your current filter.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(search.trim() !== '' || archiveFilter !== 'exclude') && (
                    <button
                      type="button"
                      onClick={() => {
                        setLocalSearch('')
                        onSearchChange?.('')
                        setArchiveFilter('exclude')
                      }}
                      className="hc-btn-secondary rounded-lg px-3.5 py-2 text-xs font-semibold"
                    >
                      Clear Search
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateForm(true)
                      setActionError(null)
                    }}
                    className="hc-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add Walk-In Chart
                  </button>
                </div>
              </div>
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
                    className="w-full px-4 py-3.5 text-left transition flex flex-col gap-1.5"
                    style={{
                      backgroundColor: isSelected ? 'var(--hc-primary)' : 'transparent',
                      color: isSelected ? 'var(--hc-on-primary)' : 'var(--hc-on-surface)',
                      borderColor: 'var(--hc-outline)',
                    }}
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
                          className="rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase"
                          style={{
                            backgroundColor: isSelected
                              ? 'rgba(255, 255, 255, 0.18)'
                              : 'var(--hc-surface-low)',
                            color: isSelected ? 'var(--hc-on-primary)' : 'var(--hc-on-muted)',
                          }}
                        >
                          {patient.is_walk_in ? 'Walk-In' : 'Portal'}
                        </span>
                      </div>
                    </div>

                    <div
                      className="hc-font-mono tabular-nums text-xs flex flex-wrap items-center gap-x-3 gap-y-1"
                      style={{
                        color: isSelected ? 'rgba(255, 255, 255, 0.85)' : 'var(--hc-on-muted)',
                      }}
                    >
                      <span>{patient.phone || 'No mobile'}</span>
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
            <div
              className="rounded-xl border p-5 space-y-4"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                    {selectedPatient.first_name} {selectedPatient.last_name}
                  </h2>
                  <p
                    className="hc-font-mono tabular-nums text-xs"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    {selectedPatient.phone || 'No mobile'}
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

                  {selectedPatient.is_walk_in &&
                    !selectedPatient.deleted_at &&
                    !selectedPatient.pending_sync && (
                      <button
                        type="button"
                        onClick={() => {
                          setInviteModalPatient(selectedPatient)
                          setGeneratedInvite(null)
                          setCopiedInvite(false)
                          portalInviteMutation.reset()
                          portalInviteMutation.mutate(selectedPatient.id)
                        }}
                        className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                      >
                        <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Invite to Portal
                      </button>
                    )}

                  {canViewActivityTimeline && !selectedPatient.pending_sync && (
                    <button
                      type="button"
                      onClick={() => setTimelineDrawerPatient(selectedPatient)}
                      className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      <History className="h-3.5 w-3.5" aria-hidden="true" />
                      Activity Timeline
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
                        className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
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
                className="flex flex-wrap gap-1 rounded-lg border p-1"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveChartTab === 'overview'}
                  onClick={() => setChartTab('overview')}
                  className="rounded-md px-2.5 py-1 text-xs font-semibold transition"
                  style={{
                    backgroundColor:
                      effectiveChartTab === 'overview' ? 'var(--hc-primary)' : 'transparent',
                    color:
                      effectiveChartTab === 'overview'
                        ? 'var(--hc-on-primary)'
                        : 'var(--hc-on-muted)',
                  }}
                >
                  Overview
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveChartTab === 'treatment_plans'}
                  onClick={() => setChartTab('treatment_plans')}
                  className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition"
                  style={{
                    backgroundColor:
                      effectiveChartTab === 'treatment_plans'
                        ? 'var(--hc-primary)'
                        : 'transparent',
                    color:
                      effectiveChartTab === 'treatment_plans'
                        ? 'var(--hc-on-primary)'
                        : 'var(--hc-on-muted)',
                  }}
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
                    className="inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition"
                    style={{
                      backgroundColor:
                        effectiveChartTab === 'soap_notes' ? 'var(--hc-primary)' : 'transparent',
                      color:
                        effectiveChartTab === 'soap_notes'
                          ? 'var(--hc-on-primary)'
                          : 'var(--hc-on-muted)',
                    }}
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
                  <dl
                    className="grid grid-cols-2 gap-3 rounded-lg border p-3.5 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-card)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div>
                      <dt style={{ color: 'var(--hc-on-muted)' }}>Birthdate</dt>
                      <dd
                        className="hc-font-mono tabular-nums font-semibold"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {selectedPatient.birthdate ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt style={{ color: 'var(--hc-on-muted)' }}>Sex</dt>
                      <dd
                        className="font-semibold capitalize"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {selectedPatient.sex.replaceAll('_', ' ')}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt style={{ color: 'var(--hc-on-muted)' }}>Guardian</dt>
                      <dd className="font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                        {selectedPatient.guardian_name ?? 'None'}
                      </dd>
                    </div>
                    {typeof selectedPatient.medical_history_json?.notes === 'string' && (
                      <div className="col-span-2">
                        <dt style={{ color: 'var(--hc-on-muted)' }}>Medical History Notes</dt>
                        <dd style={{ color: 'var(--hc-on-surface)' }}>
                          {selectedPatient.medical_history_json.notes}
                        </dd>
                      </div>
                    )}
                  </dl>

                  {selectedPatient.consents.length > 0 && (
                    <div
                      className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-success-bg)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-success-bg)',
                      }}
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        RA 10173 Privacy Consent ({selectedPatient.consents[0].consent_version}) signed
                      </span>
                    </div>
                  )}

                  {/* Quick Demographics, Allergy & Guardian Update (active charts only) */}
                  {!selectedPatient.deleted_at && (
                    <div
                      className="space-y-3 border-t pt-4"
                      style={{ borderColor: 'var(--hc-outline)' }}
                    >
                      <p
                        className="text-xs font-bold uppercase tracking-wide"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Quick Chart Update
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label
                            htmlFor="edit_first_name"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--hc-on-muted)' }}
                          >
                            First Name
                          </label>
                          <input
                            id="edit_first_name"
                            type="text"
                            value={editFirstName ?? selectedPatient.first_name}
                            onChange={(e) => setEditFirstName(e.target.value)}
                            className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                            style={{
                              backgroundColor: 'var(--hc-card)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit_last_name"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--hc-on-muted)' }}
                          >
                            Last Name
                          </label>
                          <input
                            id="edit_last_name"
                            type="text"
                            value={editLastName ?? selectedPatient.last_name}
                            onChange={(e) => setEditLastName(e.target.value)}
                            className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                            style={{
                              backgroundColor: 'var(--hc-card)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit_phone"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--hc-on-muted)' }}
                          >
                            Phone
                          </label>
                          <input
                            id="edit_phone"
                            type="tel"
                            value={editPhone ?? selectedPatient.phone ?? ''}
                            onChange={(e) => setEditPhone(e.target.value)}
                            className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                            style={{
                              backgroundColor: 'var(--hc-card)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="edit_birthdate"
                            className="block text-xs font-medium"
                            style={{ color: 'var(--hc-on-muted)' }}
                          >
                            Birthdate
                          </label>
                          <input
                            id="edit_birthdate"
                            type="date"
                            value={editBirthdate ?? selectedPatient.birthdate ?? ''}
                            onChange={(e) => setEditBirthdate(e.target.value)}
                            className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                            style={{
                              backgroundColor: 'var(--hc-card)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="edit_email"
                          className="block text-xs font-medium"
                          style={{ color: 'var(--hc-on-muted)' }}
                        >
                          Email
                        </label>
                        <input
                          id="edit_email"
                          type="email"
                          value={editEmail ?? selectedPatient.email ?? ''}
                          onChange={(e) => setEditEmail(e.target.value)}
                          className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                          style={{
                            backgroundColor: 'var(--hc-card)',
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-on-surface)',
                          }}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit_allergies"
                          className="block text-xs font-medium"
                          style={{ color: 'var(--hc-on-muted)' }}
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
                          className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                          style={{
                            backgroundColor: 'var(--hc-card)',
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-on-surface)',
                          }}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit_guardian"
                          className="block text-xs font-medium"
                          style={{ color: 'var(--hc-on-muted)' }}
                        >
                          Guardian Name
                        </label>
                        <input
                          id="edit_guardian"
                          type="text"
                          value={editGuardian ?? selectedPatient.guardian_name ?? ''}
                          onChange={(e) => setEditGuardian(e.target.value)}
                          className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                          style={{
                            backgroundColor: 'var(--hc-card)',
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-on-surface)',
                          }}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="edit_medical_notes"
                          className="block text-xs font-medium"
                          style={{ color: 'var(--hc-on-muted)' }}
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
                          className="mt-1 w-full rounded-lg border px-3 py-1.5 text-xs"
                          style={{
                            backgroundColor: 'var(--hc-card)',
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-on-surface)',
                          }}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={updateMutation.isPending}
                        onClick={() => updateMutation.mutate(selectedPatient)}
                        className="hc-btn-primary rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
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
            <div
              className="rounded-xl border border-dashed p-8 text-center text-sm"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-muted)',
              }}
            >
              Select a patient to view their clinical chart.
            </div>
          )}
        </div>
      )}

      {/* Walk-In Patient Portal Invite Modal */}
      <AccessibleModal
        isOpen={Boolean(inviteModalPatient)}
        onClose={() => setInviteModalPatient(null)}
        titleId="portal-invite-modal-title"
      >
        <div
          className="w-full max-w-md rounded-2xl border p-5 shadow-2xl space-y-4"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 id="portal-invite-modal-title" className="text-base font-bold">
                Invite Walk-In Patient to Portal
              </h2>
              {inviteModalPatient && (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {inviteModalPatient.first_name} {inviteModalPatient.last_name} · Single-use 7-day
                  chart claim link
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setInviteModalPatient(null)}
              aria-label="Close invite modal"
              className="rounded-lg p-1"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          {portalInviteMutation.isPending ? (
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Generating single-use claim token…
            </p>
          ) : portalInviteMutation.isError ? (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
            >
              {portalInviteMutation.error instanceof ApiRequestError
                ? portalInviteMutation.error.message
                : 'Unable to generate portal invite link.'}
            </div>
          ) : generatedInvite ? (
            <div className="space-y-3">
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Share this link with the patient. When they register via Zone 2 and accept RA 10173
                privacy consent, their existing dental chart and allergies will link automatically.
              </p>

              <div className="space-y-1">
                <label
                  htmlFor="portal_invite_url_input"
                  className="block text-[11px] font-semibold uppercase tracking-wide"
                  style={{ color: 'var(--hc-on-muted)' }}
                >
                  Single-Use Invite Link
                </label>
                <div className="flex items-center gap-2">
                  <input
                    id="portal_invite_url_input"
                    type="text"
                    readOnly
                    value={generatedInvite.invite_url}
                    className="w-full rounded-lg border px-3 py-2 text-xs hc-font-mono"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(generatedInvite.invite_url)
                      setCopiedInvite(true)
                    }}
                    className="hc-btn-primary inline-flex shrink-0 items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold"
                  >
                    {copiedInvite ? (
                      <>
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
              </div>

              <p className="text-[11px] hc-font-mono" style={{ color: 'var(--hc-on-muted)' }}>
                Expires: {formatPhtDateTime(generatedInvite.expires_at)}
              </p>
            </div>
          ) : null}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setInviteModalPatient(null)}
              className="hc-btn-secondary rounded-lg px-3.5 py-1.5 text-xs font-semibold"
            >
              Done
            </button>
          </div>
        </div>
      </AccessibleModal>

      {/* Patient Chart Activity Timeline Drawer (RA 10173 Audit Trail) */}
      <AccessibleModal
        isOpen={Boolean(timelineDrawerPatient)}
        onClose={() => setTimelineDrawerPatient(null)}
        titleId="patient-timeline-drawer-title"
        overlayClassName="fixed inset-0 z-50 flex justify-end"
        overlayStyle={{ backgroundColor: 'rgba(23, 19, 15, 0.56)' }}
      >
        <div
          className="flex h-full w-full max-w-md flex-col border-l shadow-2xl"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        >
          <div
            className="flex items-start justify-between gap-2 border-b px-5 py-4"
            style={{ borderColor: 'var(--hc-outline)' }}
          >
            <div>
              <h2
                id="patient-timeline-drawer-title"
                className="text-base font-bold flex items-center gap-2"
              >
                <History className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
                Chart Activity Timeline
              </h2>
              {timelineDrawerPatient && (
                <p className="mt-0.5 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {timelineDrawerPatient.first_name} {timelineDrawerPatient.last_name} · RA 10173
                  immutable audit history
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => setTimelineDrawerPatient(null)}
              aria-label="Close chart activity timeline"
              className="rounded-lg p-1.5"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-5 space-y-3">
            {timelineLoading ? (
              <SkeletonBlock variant="rows" count={4} label="Loading chart activity timeline…" />
            ) : timelineIsError ? (
              <div
                role="alert"
                className="rounded-lg border p-3 text-xs"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  borderColor: 'var(--hc-error)',
                  color: 'var(--hc-on-error-bg)',
                }}
              >
                {timelineError instanceof Error
                  ? timelineError.message
                  : 'Unable to load chart activity timeline.'}
              </div>
            ) : (patientTimelineData?.data.length ?? 0) === 0 ? (
              <p className="text-xs text-center py-6" style={{ color: 'var(--hc-on-muted)' }}>
                No recorded audit events for this patient chart yet.
              </p>
            ) : (
              <ol className="space-y-3">
                {patientTimelineData!.data.map((event) => (
                  <li
                    key={event.id}
                    className="rounded-xl border p-3 space-y-1.5"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">
                        {formatAuditActionLabel(event.action)}
                      </span>
                      <span
                        className="hc-font-mono text-[10px]"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        {formatPhtDateTime(event.created_at)}
                      </span>
                    </div>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      Actor: <strong style={{ color: 'var(--hc-on-surface)' }}>{event.actor_name}</strong>
                    </p>
                    {Object.keys(event.metadata_json ?? {}).length > 0 && (
                      <pre
                        className="overflow-x-auto rounded-lg border p-2 text-[10px] hc-font-mono"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                        }}
                      >
                        {JSON.stringify(event.metadata_json, null, 2)}
                      </pre>
                    )}
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </AccessibleModal>
    </div>
  )
}
