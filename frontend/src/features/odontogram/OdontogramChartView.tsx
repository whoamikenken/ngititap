import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Camera,
  ClipboardPlus,
  CloudOff,
  History,
  Lock,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  ApiRequestError,
  apiRequest,
  archiveOdontogramEntry,
  createOdontogramEntry,
  createTreatmentPlan,
  fetchPatientOdontogram,
  fetchPatients,
} from '../../lib/api'
import { parsePesoInputToCentavos } from '../billing/billingMath'
import { type CachedOdontogramRow, getClinicDb } from '../../lib/dexie'
import {
  enqueueOdontogramEntry,
  flushOutbox,
  isOfflineNetworkError,
  removeQueuedOutboxItem,
  subscribeOutboxChanges,
} from '../../lib/sync'
import type {
  ClinicRole,
  CreateOdontogramEntryPayload,
  OdontogramConditionCode,
  OdontogramEntryRecord,
  OdontogramSurface,
  PatientRecord,
  ToothNotationSystem,
} from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import { ToothSurfaceDiagram, type ToothSurfaceState } from './ToothSurfaceDiagram'
import {
  CONDITION_BY_CODE,
  ODONTOGRAM_CONDITIONS,
  ORDERED_SURFACES,
  PERMANENT_LOWER_LEFT,
  PERMANENT_LOWER_RIGHT,
  PERMANENT_UPPER_LEFT,
  PERMANENT_UPPER_RIGHT,
  PRIMARY_LOWER_LEFT,
  PRIMARY_LOWER_RIGHT,
  PRIMARY_UPPER_LEFT,
  PRIMARY_UPPER_RIGHT,
  SURFACE_LABELS,
  formatToothLabel,
  getToothNotationLabels,
} from './toothNotation'

interface OdontogramChartViewProps {
  token: string
  clinicId: string
  clinicSlug: string
  role: ClinicRole
  currentUserId: string
  currentUserName: string
  defaultToothNotation: ToothNotationSystem
  initialPatientId?: string | null
  onSelectPatient?: (patientId: string) => void
}

type DentitionView = 'permanent' | 'primary' | 'mixed'

interface OdontogramSnapshotRecord {
  id: string
  clinic_id?: string
  patient_id?: string
  label: string
  snapshot_json?: Record<string, unknown> | null
  entry_count?: number
  notes?: string | null
  recorded_by_name?: string | null
  created_at?: string | null
}

interface OdontogramSnapshotsResponse {
  data: OdontogramSnapshotRecord[]
}

const FIVE_SURFACES: OdontogramSurface[] = [
  'occlusal',
  'mesial',
  'distal',
  'buccal',
  'lingual',
]

const CLINICAL_MUTATION_ROLES: ClinicRole[] = [
  'owner',
  'associate_dentist',
  'hygienist',
]

export function OdontogramChartView({
  token,
  clinicId,
  clinicSlug,
  role,
  currentUserId,
  currentUserName,
  defaultToothNotation,
  initialPatientId = null,
  onSelectPatient,
}: OdontogramChartViewProps) {
  const queryClient = useQueryClient()
  const canMutate = CLINICAL_MUTATION_ROLES.includes(role)

  const [localSelectedPatientId, setLocalSelectedPatientId] = useState<string | null>(null)
  const [notationOverride, setNotationOverride] = useState<ToothNotationSystem | null>(null)
  const [dentitionView, setDentitionView] = useState<DentitionView>('permanent')
  const [selectedToothFdi, setSelectedToothFdi] = useState<number>(16)
  const [selectedSurface, setSelectedSurface] = useState<OdontogramSurface>('occlusal')
  const [selectedCondition, setSelectedCondition] = useState<OdontogramConditionCode>('caries')
  const [notes, setNotes] = useState('')
  const [filterBySelectedTooth, setFilterBySelectedTooth] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const [cachedPatients, setCachedPatients] = useState<PatientRecord[]>([])
  const [cachedEntries, setCachedEntries] = useState<OdontogramEntryRecord[]>([])
  const [pendingEntries, setPendingEntries] = useState<OdontogramEntryRecord[]>([])
  const [isSyncingOutbox, setIsSyncingOutbox] = useState(false)

  // Add to Treatment Plan modal state
  const [showAddToPlanModal, setShowAddToPlanModal] = useState(false)
  const [planTitleDraft, setPlanTitleDraft] = useState('')
  const [planProcedureDraft, setPlanProcedureDraft] = useState('')
  const [planPhaseDraft, setPlanPhaseDraft] = useState(1)
  const [planFeeDraft, setPlanFeeDraft] = useState('2500.00')
  const [planNotesDraft, setPlanNotesDraft] = useState('')

  // Save Chart Snapshot modal state
  const [showSnapshotModal, setShowSnapshotModal] = useState(false)
  const [snapshotLabelDraft, setSnapshotLabelDraft] = useState('')
  const [snapshotNotesDraft, setSnapshotNotesDraft] = useState('')

  const notation: ToothNotationSystem = notationOverride ?? defaultToothNotation
  const selectedPatientId = initialPatientId ?? localSelectedPatientId

  // Load tenant-scoped Dexie patient cache as offline fallback
  useEffect(() => {
    let cancelled = false
    const db = getClinicDb(clinicId)
    db.patientsCache
      .toArray()
      .then((rows) => {
        if (!cancelled) {
          setCachedPatients(rows.map((r) => r.record))
        }
      })
      .catch(() => {
        // Ignore IndexedDB errors
      })
    return () => {
      cancelled = true
    }
  }, [clinicId])

  const { data: patientsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', 'odontogram-picker'],
    queryFn: () => fetchPatients(token, clinicSlug, { archived: 'exclude' }),
  })

  const patients = patientsData?.data ?? cachedPatients
  const activePatient: PatientRecord | null =
    patients.find((p) => p.id === selectedPatientId) ?? patients[0] ?? null
  const activePatientId = activePatient?.id ?? null

  const {
    data: odontogramData,
    isLoading: isLoadingChart,
    isError: isChartError,
  } = useQuery({
    queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId],
    queryFn: () => {
      if (!activePatientId) throw new Error('No patient selected')
      return fetchPatientOdontogram(token, clinicSlug, activePatientId)
    },
    enabled: Boolean(activePatientId),
  })

  const snapshotsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId, 'snapshots'],
    queryFn: () => {
      if (!activePatientId) throw new Error('No patient selected')
      return apiRequest<OdontogramSnapshotsResponse>(
        `/api/v1/patients/${encodeURIComponent(activePatientId)}/odontogram/snapshots`,
        { token, clinicSlug },
      )
    },
    enabled: Boolean(activePatientId),
  })

  const snapshots = snapshotsQuery.data?.data ?? []

  // Load cached + pending offline entries for active patient from tenant-scoped Dexie DB
  const refreshDexieEntries = useCallback(async () => {
    if (!activePatientId) {
      setCachedEntries([])
      setPendingEntries([])
      return
    }
    try {
      const db = getClinicDb(clinicId)
      const rows = await db.odontogramCache
        .where('patientId')
        .equals(activePatientId)
        .toArray()
      const synced: OdontogramEntryRecord[] = []
      const pending: OdontogramEntryRecord[] = []
      for (const row of rows) {
        if (row.pendingSync) {
          pending.push({
            ...row.record,
            pending_sync: true,
            outbox_id: row.outboxId,
          })
        } else {
          synced.push(row.record)
        }
      }
      setCachedEntries(synced)
      setPendingEntries(pending)
    } catch {
      // Ignore IndexedDB quota/privacy errors
    }
  }, [activePatientId, clinicId])

  useEffect(() => {
    if (!activePatientId) return
    let cancelled = false
    const db = getClinicDb(clinicId)
    db.odontogramCache
      .where('patientId')
      .equals(activePatientId)
      .toArray()
      .then((rows) => {
        if (cancelled) return
        const synced: OdontogramEntryRecord[] = []
        const pending: OdontogramEntryRecord[] = []
        for (const row of rows) {
          if (row.pendingSync) {
            pending.push({
              ...row.record,
              pending_sync: true,
              outbox_id: row.outboxId,
            })
          } else {
            synced.push(row.record)
          }
        }
        setCachedEntries(synced)
        setPendingEntries(pending)
      })
      .catch(() => {
        // Ignore IndexedDB quota/privacy errors
      })

    return () => {
      cancelled = true
    }
  }, [activePatientId, clinicId])

  // Mirror server entries into tenant-scoped Dexie odontogramCache (`ngititap_${clinicId}`)
  useEffect(() => {
    if (!activePatientId || !odontogramData?.data) return
    const db = getClinicDb(clinicId)
    const serverRows: CachedOdontogramRow[] = odontogramData.data.map((entry) => ({
      id: entry.id,
      patientId: entry.patient_id,
      toothFdi: entry.tooth_fdi,
      surface: entry.surface,
      recordedAt: entry.recorded_at ?? entry.created_at ?? new Date().toISOString(),
      pendingSync: false,
      record: entry,
    }))

    void (async () => {
      try {
        const existing = await db.odontogramCache
          .where('patientId')
          .equals(activePatientId)
          .toArray()
        const staleSyncedIds = existing
          .filter((r) => !r.pendingSync)
          .map((r) => r.id)
        if (staleSyncedIds.length > 0) {
          await db.odontogramCache.bulkDelete(staleSyncedIds)
        }
        if (serverRows.length > 0) {
          await db.odontogramCache.bulkPut(serverRows)
        }
        await refreshDexieEntries()
      } catch {
        // Ignore IndexedDB errors
      }
    })()
  }, [activePatientId, clinicId, odontogramData, refreshDexieEntries])

  // Refresh local pending/cached odontogram entries whenever the clinic outbox changes
  useEffect(() => {
    return subscribeOutboxChanges(clinicId, () => {
      void refreshDexieEntries()
    })
  }, [clinicId, refreshDexieEntries])

  // Flush queued offline mutations via unified sync engine (`frontend/src/lib/sync.ts`)
  const flushOfflineOutbox = useCallback(async () => {
    if (!navigator.onLine || !canMutate) return
    setIsSyncingOutbox(true)
    try {
      const result = await flushOutbox({
        clinicId,
        clinicSlug,
        token,
        queryClient,
        ignoreBackoff: true,
        retryFailed: true,
      })
      if (result.syncedCount > 0) {
        setNotice(
          `Synced ${result.syncedCount} queued offline change${result.syncedCount === 1 ? '' : 's'} to server.`,
        )
        setErrorMsg(null)
      } else if (result.lastError) {
        setErrorMsg(`Offline sync error: ${result.lastError}`)
      }
      await refreshDexieEntries()
    } finally {
      setIsSyncingOutbox(false)
    }
  }, [canMutate, clinicId, clinicSlug, queryClient, refreshDexieEntries, token])

  // Queue an odontogram entry offline in Dexie outbox + optimistic odontogramCache via sync.ts
  const queueOfflineEntry = useCallback(
    async (
      patientId: string,
      payload: CreateOdontogramEntryPayload,
      idempotencyKey?: string,
    ) => {
      await enqueueOdontogramEntry(clinicId, {
        patientId,
        entry: payload,
        currentUserId,
        currentUserName,
        notation,
        idempotencyKey,
      })

      await refreshDexieEntries()
      setErrorMsg(null)
      setNotes('')
      setNotice(
        `Offline mode: queued tooth ${formatToothLabel(payload.tooth_fdi, notation)} (${payload.surface}) in local Dexie outbox. It will sync automatically when online.`,
      )
    },
    [clinicId, currentUserId, currentUserName, notation, refreshDexieEntries],
  )

  const recordMutation = useMutation({
    mutationFn: async (payload: CreateOdontogramEntryPayload) => {
      if (!activePatientId) throw new Error('Select a patient first.')
      const idempotencyKey = crypto.randomUUID()

      if (!navigator.onLine) {
        await queueOfflineEntry(activePatientId, payload, idempotencyKey)
        return { queuedOffline: true as const }
      }

      try {
        const res = await createOdontogramEntry(
          token,
          clinicSlug,
          activePatientId,
          payload,
          idempotencyKey,
        )
        return { queuedOffline: false as const, res }
      } catch (err) {
        // Network failure: fall back cleanly to Dexie outbox reusing the exact same X-Idempotency-Key
        if (isOfflineNetworkError(err)) {
          await queueOfflineEntry(activePatientId, payload, idempotencyKey)
          return { queuedOffline: true as const }
        }
        throw err
      }
    },
    onSuccess: (result) => {
      if (result.queuedOffline) return
      setErrorMsg(null)
      setNotes('')
      setNotice(
        `Recorded ${CONDITION_BY_CODE[result.res.entry.condition_code]?.label ?? result.res.entry.condition_code} on tooth ${formatToothLabel(result.res.entry.tooth_fdi, notation)} (${result.res.entry.surface}).`,
      )
      queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError ? err.message : 'Failed to record odontogram finding.',
      )
    },
  })

  const archiveMutation = useMutation({
    mutationFn: async (entry: OdontogramEntryRecord) => {
      if (!activePatientId) throw new Error('No patient selected.')
      if (entry.pending_sync) {
        await removeQueuedOutboxItem(clinicId, entry.outbox_id, entry.id)
        await refreshDexieEntries()
        return { message: 'Removed unsynced offline draft from local outbox.' }
      }
      return archiveOdontogramEntry(token, clinicSlug, activePatientId, entry.id)
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError ? err.message : 'Failed to archive odontogram finding.',
      )
    },
  })

  // Merge server (or Dexie cached when offline) + pending offline entries, newest first
  const allEntries = useMemo(() => {
    const base = odontogramData?.data ?? cachedEntries
    const combined = [...pendingEntries, ...base]
    return combined.sort((a, b) => {
      const timeA = Date.parse(a.recorded_at ?? a.created_at ?? '1970-01-01T00:00:00Z')
      const timeB = Date.parse(b.recorded_at ?? b.created_at ?? '1970-01-01T00:00:00Z')
      return timeB - timeA
    })
  }, [cachedEntries, odontogramData, pendingEntries])

  // Compute current surface condition state per tooth (latest entry wins per surface)
  const toothStateMap = useMemo(() => {
    const map = new Map<number, ToothSurfaceState>()
    for (const entry of allEntries) {
      const existing = map.get(entry.tooth_fdi) ?? {}
      if (existing[entry.surface] === undefined) {
        existing[entry.surface] = entry.condition_code
        map.set(entry.tooth_fdi, existing)
      }
    }
    return map
  }, [allEntries])

  const addToPlanMutation = useMutation({
    mutationFn: async () => {
      if (!activePatientId) throw new Error('Select a patient first.')
      const title =
        planTitleDraft.trim() ||
        `Tooth #${selectedToothFdi} — ${CONDITION_BY_CODE[selectedCondition]?.label ?? selectedCondition}`
      const description =
        planProcedureDraft.trim() ||
        `${CONDITION_BY_CODE[selectedCondition]?.label ?? selectedCondition} (#${selectedToothFdi})`
      return createTreatmentPlan(token, clinicSlug, activePatientId, {
        title,
        status: 'proposed',
        notes: planNotesDraft.trim() || null,
        items: [
          {
            phase_number: Math.max(1, planPhaseDraft),
            tooth_fdi: selectedToothFdi,
            procedure_code: null,
            description,
            estimated_cost_centavos: parsePesoInputToCentavos(planFeeDraft),
            status: 'planned',
            sort_order: 0,
          },
        ],
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setShowAddToPlanModal(false)
      setNotice(
        `Added Tooth #${selectedToothFdi} to treatment plan "${res.treatment_plan.title}".`,
      )
      queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patients', activePatientId, 'treatment-plans'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to add tooth to treatment plan.',
      )
    },
  })

  const saveSnapshotMutation = useMutation({
    mutationFn: async () => {
      if (!activePatientId) throw new Error('Select a patient first.')
      const defaultLabel = `Chart Snapshot — ${new Date().toLocaleDateString('en-PH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })}`
      return apiRequest<{ message?: string; snapshot?: OdontogramSnapshotRecord }>(
        `/api/v1/patients/${encodeURIComponent(activePatientId)}/odontogram/snapshots`,
        {
          method: 'POST',
          token,
          clinicSlug,
          body: {
            label: snapshotLabelDraft.trim() || defaultLabel,
            notes: snapshotNotesDraft.trim() || null,
          },
        },
      )
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setShowSnapshotModal(false)
      setSnapshotLabelDraft('')
      setSnapshotNotesDraft('')
      setNotice(res.message ?? 'Odontogram chart snapshot saved.')
      queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId, 'snapshots'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError ? err.message : 'Failed to save chart snapshot.',
      )
    },
  })

  const pendingToothSet = useMemo(() => {
    return new Set(pendingEntries.map((e) => e.tooth_fdi))
  }, [pendingEntries])

  const visibleHistory = useMemo(() => {
    if (!filterBySelectedTooth) return allEntries
    return allEntries.filter((e) => e.tooth_fdi === selectedToothFdi)
  }, [allEntries, filterBySelectedTooth, selectedToothFdi])

  function handleSelectToothSurface(toothFdi: number, surface: OdontogramSurface) {
    setSelectedToothFdi(toothFdi)
    setSelectedSurface(surface)
    setErrorMsg(null)
  }

  function handleConditionPick(code: OdontogramConditionCode) {
    setSelectedCondition(code)
    if (CONDITION_BY_CODE[code]?.defaultWholeTooth) {
      setSelectedSurface('whole')
    }
  }

  function handleRecordSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!canMutate || !activePatientId) return
    setErrorMsg(null)
    recordMutation.mutate({
      tooth_fdi: selectedToothFdi,
      surface: selectedSurface,
      condition_code: selectedCondition,
      notes: notes.trim() || null,
      recorded_at: new Date().toISOString(),
    })
  }

  function openAddToPlanModal() {
    const toothState = toothStateMap.get(selectedToothFdi) ?? {}
    const chartedCode =
      toothState[selectedSurface] ??
      Object.values(toothState)[0] ??
      selectedCondition
    const condLabel = CONDITION_BY_CODE[chartedCode]?.label ?? chartedCode
    setPlanTitleDraft(`Tooth #${selectedToothFdi} — ${condLabel} Care Plan`)
    setPlanProcedureDraft(
      `${condLabel} Treatment (#${selectedToothFdi} · ${SURFACE_LABELS[selectedSurface]})`,
    )
    setPlanPhaseDraft(1)
    setPlanFeeDraft('2500.00')
    setPlanNotesDraft(notes.trim())
    setErrorMsg(null)
    setShowAddToPlanModal(true)
  }

  function openSnapshotModal() {
    setSnapshotLabelDraft(
      `Chart Snapshot — ${new Date().toLocaleDateString('en-PH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })}`,
    )
    setSnapshotNotesDraft('')
    setErrorMsg(null)
    setShowSnapshotModal(true)
  }

  const selectedLabels = getToothNotationLabels(selectedToothFdi)
  const selectedToothState = toothStateMap.get(selectedToothFdi) ?? {}

  return (
    <div className="mt-5 space-y-5">
      {/* Patient Picker + Notation & Dentition Controls */}
      <div className="flex flex-wrap items-end justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
        <div className="min-w-[220px] flex-1 max-w-sm">
          <label
            htmlFor="odontogram_patient_select"
            className="block text-xs font-semibold uppercase tracking-wide text-slate-600"
          >
            Active Patient Chart
          </label>
          <select
            id="odontogram_patient_select"
            value={activePatientId ?? ''}
            onChange={(e) => {
              const id = e.target.value
              setLocalSelectedPatientId(id)
              onSelectPatient?.(id)
              setNotice(null)
              setErrorMsg(null)
            }}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900"
          >
            {patients.length === 0 ? (
              <option value="">No active patients</option>
            ) : (
              patients.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.last_name}, {p.first_name} ({p.phone})
                </option>
              ))
            )}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {/* Display Notation Switcher */}
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Tooth Notation
            </span>
            <div
              role="group"
              aria-label="Tooth notation display mode"
              className="mt-1 inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-semibold"
            >
              {(['fdi', 'universal', 'palmer'] as ToothNotationSystem[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setNotationOverride(mode)}
                  className={`rounded-md px-2.5 py-1 uppercase transition ${
                    notation === mode
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>

          {/* Dentition Mode Switcher */}
          <div>
            <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Dentition
            </span>
            <div
              role="group"
              aria-label="Dentition view"
              className="mt-1 inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs font-semibold"
            >
              {(
                [
                  { id: 'permanent', label: 'Adult' },
                  { id: 'primary', label: 'Primary' },
                  { id: 'mixed', label: 'Mixed' },
                ] as { id: DentitionView; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDentitionView(opt.id)}
                  className={`rounded-md px-2.5 py-1 transition ${
                    dentitionView === opt.id
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Save Chart Snapshot Button */}
          {canMutate && activePatient && (
            <button
              type="button"
              disabled={saveSnapshotMutation.isPending}
              onClick={openSnapshotModal}
              className="hc-btn-primary mt-4 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              Save Chart Snapshot
            </button>
          )}

          {/* Pending Offline Outbox Sync Control */}
          {pendingEntries.length > 0 && (
            <button
              type="button"
              disabled={isSyncingOutbox || !navigator.onLine}
              onClick={() => void flushOfflineOutbox()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-600 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isSyncingOutbox ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Sync {pendingEntries.length} Queued
            </button>
          )}
        </div>
      </div>

      {/* Persistent Allergy Banner for the Active Patient */}
      {activePatient && activePatient.life_threatening_allergies.length > 0 && (
        <AllergyAlertBanner allergies={activePatient.life_threatening_allergies} />
      )}

      {/* Read-only RBAC Banner for Receptionist */}
      {!canMutate && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <Lock className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            <strong>Read-only chart view:</strong> Recording or archiving odontogram findings is
            restricted to clinic owners, associate dentists, and hygienists.
          </span>
        </div>
      )}

      {isChartError && cachedEntries.length > 0 && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            Showing cached odontogram data from tenant-isolated Dexie storage (
            <code>ngititap_{clinicId.slice(0, 8)}…</code>).
          </span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {!activePatient ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
          Create or select a patient in <strong>Patients &amp; Charts</strong> to open their
          5-surface odontogram.
        </div>
      ) : (
        <>
          {/* Interactive 5-Surface Dental Arch Chart */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-5 overflow-x-auto">
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <span>Patient Right (Q1 / Q4)</span>
              <span>Midline · {notation.toUpperCase()} Mode</span>
              <span>Patient Left (Q2 / Q3)</span>
            </div>

            {isLoadingChart && allEntries.length === 0 ? (
              <SkeletonBlock
                variant="block"
                itemHeightClassName="h-44"
                label="Loading odontogram chart..."
              />
            ) : (
              <div className="min-w-[740px] space-y-4">
                {/* Permanent Upper Arch */}
                {(dentitionView === 'permanent' || dentitionView === 'mixed') && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Upper Permanent Arch (Maxillary)
                    </p>
                    <div className="flex items-center justify-center gap-1">
                      <div className="flex items-center gap-0.5 pr-2 border-r-2 border-dashed border-slate-300">
                        {PERMANENT_UPPER_RIGHT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-0.5 pl-2">
                        {PERMANENT_UPPER_LEFT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Primary Upper Arch */}
                {(dentitionView === 'primary' || dentitionView === 'mixed') && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-teal-700">
                      Upper Primary Arch (Deciduous Q5 / Q6)
                    </p>
                    <div className="flex items-center justify-center gap-1">
                      <div className="flex items-center gap-0.5 pr-2 border-r-2 border-dashed border-slate-300">
                        {PRIMARY_UPPER_RIGHT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-0.5 pl-2">
                        {PRIMARY_UPPER_LEFT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-200" />

                {/* Primary Lower Arch */}
                {(dentitionView === 'primary' || dentitionView === 'mixed') && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-teal-700">
                      Lower Primary Arch (Deciduous Q8 / Q7)
                    </p>
                    <div className="flex items-center justify-center gap-1">
                      <div className="flex items-center gap-0.5 pr-2 border-r-2 border-dashed border-slate-300">
                        {PRIMARY_LOWER_RIGHT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-0.5 pl-2">
                        {PRIMARY_LOWER_LEFT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {/* Permanent Lower Arch */}
                {(dentitionView === 'permanent' || dentitionView === 'mixed') && (
                  <div className="space-y-1">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Lower Permanent Arch (Mandibular)
                    </p>
                    <div className="flex items-center justify-center gap-1">
                      <div className="flex items-center gap-0.5 pr-2 border-r-2 border-dashed border-slate-300">
                        {PERMANENT_LOWER_RIGHT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                      <div className="flex items-center gap-0.5 pl-2">
                        {PERMANENT_LOWER_LEFT.map((fdi) => (
                          <ToothSurfaceDiagram
                            key={fdi}
                            toothFdi={fdi}
                            notation={notation}
                            surfaceConditions={toothStateMap.get(fdi) ?? {}}
                            selectedToothFdi={selectedToothFdi}
                            selectedSurface={selectedSurface}
                            hasPendingSync={pendingToothSet.has(fdi)}
                            onSelect={handleSelectToothSurface}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Color Legend */}
            <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
              {ODONTOGRAM_CONDITIONS.map((cond) => (
                <span
                  key={cond.code}
                  className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] font-medium text-slate-700"
                >
                  <span
                    className="h-2.5 w-2.5 rounded-full border border-slate-300"
                    style={{ backgroundColor: cond.fill }}
                    aria-hidden="true"
                  />
                  {cond.label}
                </span>
              ))}
            </div>
          </div>

          {/* Bottom Split: Record Finding Form + Clinical Findings History */}
          <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
            {/* Condition Entry Panel */}
            <form
              onSubmit={handleRecordSubmit}
              className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Tooth{' '}
                    <span className="hc-font-mono tabular-nums">
                      {formatToothLabel(selectedToothFdi, notation)}
                    </span>{' '}
                    · {SURFACE_LABELS[selectedSurface]}
                  </h2>
                  <p className="hc-font-mono tabular-nums text-xs text-slate-500">
                    FDI {selectedLabels.fdi} · Universal #{selectedLabels.universal} · Palmer{' '}
                    {selectedLabels.palmer_symbol} ({selectedLabels.palmer})
                  </p>
                </div>
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                  {selectedLabels.dentition}
                </span>
              </div>

              {/* 5-Surface Status Summary for Selected Tooth */}
              <div className="space-y-1">
                <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Tooth #{selectedToothFdi} Surface Inspector
                </span>
                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                  {FIVE_SURFACES.map((surface) => {
                    const code = selectedToothState[surface]
                    const cond = code ? CONDITION_BY_CODE[code] : null
                    return (
                      <button
                        key={surface}
                        type="button"
                        onClick={() => setSelectedSurface(surface)}
                        className={`flex items-center justify-between rounded-lg border px-2.5 py-1 text-xs transition ${
                          selectedSurface === surface
                            ? 'border-[var(--hc-primary)] bg-[var(--hc-primary-container)] text-[var(--hc-on-primary-container)]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="font-medium">{SURFACE_LABELS[surface]}</span>
                        <span className="font-semibold">
                          {cond ? cond.label : 'Sound'}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Surface Selector Pills */}
              <div>
                <span className="block text-xs font-semibold text-slate-700">Surface</span>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {ORDERED_SURFACES.map((surface) => (
                    <button
                      key={surface}
                      type="button"
                      onClick={() => setSelectedSurface(surface)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold capitalize transition ${
                        selectedSurface === surface
                          ? 'bg-slate-900 text-white'
                          : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {surface}
                    </button>
                  ))}
                </div>
              </div>

              {/* Condition Palette */}
              <div>
                <span className="block text-xs font-semibold text-slate-700">
                  Clinical Condition
                </span>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                  {ODONTOGRAM_CONDITIONS.map((cond) => {
                    const active = selectedCondition === cond.code
                    return (
                      <button
                        key={cond.code}
                        type="button"
                        disabled={!canMutate}
                        onClick={() => handleConditionPick(cond.code)}
                        className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition disabled:opacity-50 ${
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <span
                          className="h-3 w-3 shrink-0 rounded-full border border-white/60"
                          style={{ backgroundColor: cond.fill }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{cond.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Notes */}
              <div>
                <label
                  htmlFor="odontogram_notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Clinical Notes (optional)
                </label>
                <textarea
                  id="odontogram_notes"
                  rows={2}
                  disabled={!canMutate}
                  placeholder="e.g. Class I occlusal caries, composite shade A2 recommended…"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs disabled:opacity-60"
                />
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="submit"
                  disabled={!canMutate || recordMutation.isPending}
                  className="flex-1 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {recordMutation.isPending
                    ? 'Recording…'
                    : navigator.onLine
                      ? 'Record Odontogram Finding'
                      : 'Queue Finding Offline (Dexie Outbox)'}
                </button>

                {canMutate && (
                  <button
                    type="button"
                    disabled={!activePatientId}
                    onClick={openAddToPlanModal}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--hc-outline)] bg-[var(--hc-primary-container)] px-3.5 py-2 text-xs font-semibold text-[var(--hc-on-primary-container)] hover:opacity-90 disabled:opacity-50"
                  >
                    <ClipboardPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add to Treatment Plan
                  </button>
                )}
              </div>
            </form>

            {/* Findings History List */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Recorded Findings ({visibleHistory.length})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Soft-delete retention enforced under RA 9484.
                  </p>
                </div>

                <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={filterBySelectedTooth}
                    onChange={(e) => setFilterBySelectedTooth(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Only Tooth {formatToothLabel(selectedToothFdi, notation)}
                </label>
              </div>

              {visibleHistory.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500">
                  No findings recorded yet{filterBySelectedTooth ? ' for this tooth' : ''}. Click
                  any tooth surface above to chart a condition.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 max-h-[360px] overflow-y-auto pr-1">
                  {visibleHistory.map((entry) => {
                    const cond = CONDITION_BY_CODE[entry.condition_code]
                    return (
                      <li
                        key={entry.id}
                        className="flex items-start justify-between gap-3 py-2.5 text-xs"
                      >
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleSelectToothSurface(entry.tooth_fdi, entry.surface)
                              }
                              className="hc-font-mono tabular-nums rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-900 hover:bg-slate-200"
                            >
                              {formatToothLabel(entry.tooth_fdi, notation)}
                            </button>
                            <span className="capitalize font-medium text-slate-600">
                              {entry.surface}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                                cond?.badgeBg ?? 'bg-slate-100'
                              } ${cond?.badgeText ?? 'text-slate-800'}`}
                            >
                              {cond?.label ?? entry.condition_code}
                            </span>
                            {entry.pending_sync && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                Pending Sync
                              </span>
                            )}
                          </div>
                          {entry.notes && <p className="text-slate-700">{entry.notes}</p>}
                          <p className="hc-font-mono tabular-nums text-[11px] text-slate-400">
                            {entry.recorded_by_name ?? 'Clinical Staff'} ·{' '}
                            {entry.recorded_at
                              ? new Date(entry.recorded_at).toLocaleString()
                              : 'Just now'}
                          </p>
                        </div>

                        {canMutate && (
                          <button
                            type="button"
                            disabled={archiveMutation.isPending}
                            onClick={() => archiveMutation.mutate(entry)}
                            title={
                              entry.pending_sync
                                ? 'Remove queued offline entry'
                                : 'Archive finding (RA 9484 soft-delete)'
                            }
                            aria-label={`Archive finding on tooth ${formatToothLabel(entry.tooth_fdi, notation)} ${entry.surface}`}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Chart Snapshots History */}
          <section
            aria-label="Chart Snapshots History"
            className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[var(--hc-primary)]" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Chart Snapshots ({snapshots.length})
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Point-in-time odontogram snapshots preserved for clinical audit and progress tracking.
                  </p>
                </div>
              </div>
              {canMutate && (
                <button
                  type="button"
                  onClick={openSnapshotModal}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  Save Snapshot
                </button>
              )}
            </div>

            {snapshotsQuery.isLoading ? (
              <p className="py-4 text-center text-xs text-slate-500">Loading chart snapshots…</p>
            ) : snapshots.length === 0 ? (
              <p className="py-4 text-center text-xs text-slate-500">
                No chart snapshots saved yet. Click <strong>Save Chart Snapshot</strong> to capture
                this patient&apos;s current 5-surface chart state.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {snapshots.map((snap) => {
                  const countBadge =
                    typeof snap.entry_count === 'number'
                      ? `${snap.entry_count} ${snap.entry_count === 1 ? 'finding' : 'findings'}`
                      : null

                  return (
                    <li
                      key={snap.id}
                      className="flex flex-wrap items-start justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900">{snap.label}</span>
                          {countBadge !== null && (
                            <span className="hc-font-mono tabular-nums rounded-full bg-[var(--hc-primary-container)] px-2 py-0.5 text-[10px] font-semibold text-[var(--hc-on-primary-container)]">
                              {countBadge}
                            </span>
                          )}
                        </div>
                        {snap.notes && <p className="text-slate-600">{snap.notes}</p>}
                        <p className="hc-font-mono tabular-nums text-[11px] text-slate-400">
                          {snap.recorded_by_name ?? 'Clinical Staff'} ·{' '}
                          {snap.created_at
                            ? new Date(snap.created_at).toLocaleString('en-PH')
                            : 'Just now'}
                        </p>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}

      {/* Add Tooth to Treatment Plan Modal */}
      {showAddToPlanModal && activePatient && (
        <AccessibleModal
          isOpen={showAddToPlanModal && Boolean(activePatient)}
          onClose={() => setShowAddToPlanModal(false)}
          titleId="add-to-plan-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="add-to-plan-modal-title"
                  className="hc-font-display text-base font-bold text-slate-900"
                >
                  Add Tooth #{selectedToothFdi} to Treatment Plan
                </h3>
                <p className="text-xs text-slate-500">
                  {activePatient.first_name} {activePatient.last_name} · FDI #{selectedToothFdi} (
                  {SURFACE_LABELS[selectedSurface]})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddToPlanModal(false)}
                aria-label="Close add to treatment plan modal"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                addToPlanMutation.mutate()
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="odo_plan_title"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Treatment Plan Title *
                </label>
                <input
                  id="odo_plan_title"
                  type="text"
                  required
                  value={planTitleDraft}
                  onChange={(e) => setPlanTitleDraft(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="odo_plan_procedure"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Procedure Description *
                </label>
                <input
                  id="odo_plan_procedure"
                  type="text"
                  required
                  value={planProcedureDraft}
                  onChange={(e) => setPlanProcedureDraft(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="odo_plan_phase"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Phase #
                  </label>
                  <input
                    id="odo_plan_phase"
                    type="number"
                    min={1}
                    max={20}
                    value={planPhaseDraft}
                    onChange={(e) =>
                      setPlanPhaseDraft(Number.parseInt(e.target.value || '1', 10))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label
                    htmlFor="odo_plan_fee"
                    className="block text-xs font-semibold text-slate-700"
                  >
                    Estimated Fee (PHP ₱)
                  </label>
                  <input
                    id="odo_plan_fee"
                    type="text"
                    inputMode="decimal"
                    value={planFeeDraft}
                    onChange={(e) => setPlanFeeDraft(e.target.value)}
                    className="hc-font-mono tabular-nums mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="odo_plan_notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Notes (optional)
                </label>
                <textarea
                  id="odo_plan_notes"
                  rows={2}
                  value={planNotesDraft}
                  onChange={(e) => setPlanNotesDraft(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddToPlanModal(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addToPlanMutation.isPending}
                  className="hc-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {addToPlanMutation.isPending ? 'Saving…' : 'Save to Plan'}
                </button>
              </div>
            </form>
          </div>
        </AccessibleModal>
      )}

      {/* Save Chart Snapshot Modal */}
      {showSnapshotModal && activePatient && (
        <AccessibleModal
          isOpen={showSnapshotModal && Boolean(activePatient)}
          onClose={() => setShowSnapshotModal(false)}
          titleId="save-snapshot-modal-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="save-snapshot-modal-title"
                  className="hc-font-display text-base font-bold text-slate-900"
                >
                  Save Odontogram Chart Snapshot
                </h3>
                <p className="text-xs text-slate-500">
                  {activePatient.first_name} {activePatient.last_name} · {toothStateMap.size}{' '}
                  charted {toothStateMap.size === 1 ? 'tooth' : 'teeth'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSnapshotModal(false)}
                aria-label="Close save chart snapshot modal"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                saveSnapshotMutation.mutate()
              }}
              className="space-y-3"
            >
              <div>
                <label
                  htmlFor="odo_snapshot_label"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Snapshot Label *
                </label>
                <input
                  id="odo_snapshot_label"
                  type="text"
                  required
                  value={snapshotLabelDraft}
                  onChange={(e) => setSnapshotLabelDraft(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="odo_snapshot_notes"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Clinical Notes (optional)
                </label>
                <textarea
                  id="odo_snapshot_notes"
                  rows={2}
                  placeholder="e.g., Baseline exam before Phase 1 restorations"
                  value={snapshotNotesDraft}
                  onChange={(e) => setSnapshotNotesDraft(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSnapshotModal(false)}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saveSnapshotMutation.isPending}
                  className="hc-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-50"
                >
                  {saveSnapshotMutation.isPending ? 'Saving…' : 'Save Snapshot'}
                </button>
              </div>
            </form>
          </div>
        </AccessibleModal>
      )}
    </div>
  )
}
