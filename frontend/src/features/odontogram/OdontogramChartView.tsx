import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CloudOff,
  Lock,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import {
  ApiRequestError,
  archiveOdontogramEntry,
  createOdontogramEntry,
  fetchPatientOdontogram,
  fetchPatients,
} from '../../lib/api'
import { type CachedOdontogramRow, getClinicDb } from '../../lib/dexie'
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

  // Flush queued offline odontogram mutations from Dexie outbox (`ngititap_${clinicId}`)
  const flushOfflineOutbox = useCallback(async () => {
    if (!navigator.onLine || !canMutate) return
    setIsSyncingOutbox(true)
    const db = getClinicDb(clinicId)

    try {
      const queued = await db.outbox
        .where('type')
        .equals('odontogram.create')
        .toArray()
      const pendingItems = queued.filter((item) => item.status === 'pending' || item.status === 'failed')
      if (pendingItems.length === 0) return

      let syncedCount = 0
      const touchedPatients = new Set<string>()

      for (const item of pendingItems) {
        if (item.id === undefined) continue
        const p = item.payload as {
          patientId: string
          localEntryId: string
          entry: CreateOdontogramEntryPayload
        }

        await db.outbox.update(item.id, { status: 'syncing' })

        try {
          await createOdontogramEntry(token, clinicSlug, p.patientId, p.entry)
          await db.outbox.delete(item.id)
          if (p.localEntryId) {
            await db.odontogramCache.delete(p.localEntryId)
          }
          touchedPatients.add(p.patientId)
          syncedCount += 1
        } catch (err) {
          await db.outbox.update(item.id, { status: 'failed' })
          if (err instanceof ApiRequestError && err.status >= 400 && err.status < 500) {
            setErrorMsg(`Offline sync rejected (${err.status}): ${err.message}`)
          }
        }
      }

      if (syncedCount > 0) {
        setNotice(`Synced ${syncedCount} queued odontogram finding${syncedCount === 1 ? '' : 's'} to server.`)
        setErrorMsg(null)
        for (const pid of touchedPatients) {
          await queryClient.invalidateQueries({
            queryKey: ['clinic', clinicSlug, 'odontogram', pid],
          })
        }
      }
      await refreshDexieEntries()
    } finally {
      setIsSyncingOutbox(false)
    }
  }, [canMutate, clinicId, clinicSlug, queryClient, refreshDexieEntries, token])

  useEffect(() => {
    const onOnline = () => {
      void flushOfflineOutbox()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [flushOfflineOutbox])

  // Queue an odontogram entry offline in Dexie outbox + optimistic odontogramCache
  const queueOfflineEntry = useCallback(
    async (patientId: string, payload: CreateOdontogramEntryPayload) => {
      const db = getClinicDb(clinicId)
      const nowIso = payload.recorded_at ?? new Date().toISOString()
      const localEntryId = `offline-${crypto.randomUUID()}`

      const outboxId = await db.outbox.add({
        type: 'odontogram.create',
        payload: {
          patientId,
          localEntryId,
          entry: { ...payload, recorded_at: nowIso },
        },
        createdAt: nowIso,
        status: 'pending',
      })

      const optimisticRecord: OdontogramEntryRecord = {
        id: localEntryId,
        clinic_id: clinicId,
        patient_id: patientId,
        recorded_by_user_id: currentUserId,
        recorded_by_name: currentUserName,
        tooth_fdi: payload.tooth_fdi,
        display_tooth: formatToothLabel(payload.tooth_fdi, notation),
        notation: getToothNotationLabels(payload.tooth_fdi),
        surface: payload.surface,
        condition_code: payload.condition_code,
        notes: payload.notes ?? null,
        recorded_at: nowIso,
        created_at: nowIso,
        updated_at: nowIso,
        deleted_at: null,
        pending_sync: true,
        outbox_id: typeof outboxId === 'number' ? outboxId : undefined,
      }

      await db.odontogramCache.put({
        id: localEntryId,
        patientId,
        toothFdi: payload.tooth_fdi,
        surface: payload.surface,
        recordedAt: nowIso,
        pendingSync: true,
        outboxId: typeof outboxId === 'number' ? outboxId : undefined,
        record: optimisticRecord,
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

      if (!navigator.onLine) {
        await queueOfflineEntry(activePatientId, payload)
        return { queuedOffline: true as const }
      }

      try {
        const res = await createOdontogramEntry(token, clinicSlug, activePatientId, payload)
        return { queuedOffline: false as const, res }
      } catch (err) {
        // Network failure while offline: fall back cleanly to Dexie outbox
        if (!(err instanceof ApiRequestError) && !navigator.onLine) {
          await queueOfflineEntry(activePatientId, payload)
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
        const db = getClinicDb(clinicId)
        await db.odontogramCache.delete(entry.id)
        if (entry.outbox_id !== undefined) {
          await db.outbox.delete(entry.outbox_id)
        }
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

  const selectedLabels = getToothNotationLabels(selectedToothFdi)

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
              <p className="py-8 text-center text-sm text-slate-500">Loading odontogram chart…</p>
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
                    Tooth {formatToothLabel(selectedToothFdi, notation)} ·{' '}
                    {SURFACE_LABELS[selectedSurface]}
                  </h2>
                  <p className="text-xs text-slate-500">
                    FDI {selectedLabels.fdi} · Universal #{selectedLabels.universal} · Palmer{' '}
                    {selectedLabels.palmer_symbol} ({selectedLabels.palmer})
                  </p>
                </div>
                <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-slate-700">
                  {selectedLabels.dentition}
                </span>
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

              <button
                type="submit"
                disabled={!canMutate || recordMutation.isPending}
                className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {recordMutation.isPending
                  ? 'Recording…'
                  : navigator.onLine
                    ? 'Record Odontogram Finding'
                    : 'Queue Finding Offline (Dexie Outbox)'}
              </button>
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
                              className="rounded bg-slate-100 px-1.5 py-0.5 font-mono font-bold text-slate-900 hover:bg-slate-200"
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
                          <p className="text-[11px] text-slate-400">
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
        </>
      )}
    </div>
  )
}
