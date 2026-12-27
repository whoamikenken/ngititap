import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  Plus,
  Stethoscope,
  UserCheck,
  UserPlus,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react'
import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import {
  ApiRequestError,
  createAppointment,
  deleteAppointment,
  fetchAppointments,
  fetchPatients,
  transitionAppointmentStatus,
} from '../../lib/api'
import { getClinicDb } from '../../lib/dexie'
import {
  enqueueAppointmentCreate,
  enqueueAppointmentStatusTransition,
  isOfflineNetworkError,
  subscribeOutboxChanges,
} from '../../lib/sync'
import type {
  AppointmentRecord,
  AppointmentStatus,
  AppointmentVisitType,
  CreateAppointmentPayload,
  ScheduleProviderSummary,
  TransitionAppointmentStatusPayload,
} from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'

interface ScheduleQueueViewProps {
  token: string
  clinicId: string
  clinicSlug: string
}

const STATUS_STYLES: Record<AppointmentStatus, { label: string; badgeClass: string }> = {
  scheduled: {
    label: 'Scheduled',
    badgeClass: 'bg-sky-50 text-sky-800 ring-1 ring-sky-200',
  },
  checked_in: {
    label: 'Checked In',
    badgeClass: 'bg-amber-50 text-amber-900 ring-1 ring-amber-300',
  },
  in_chair: {
    label: 'In Chair',
    badgeClass: 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-300',
  },
  completed: {
    label: 'Completed',
    badgeClass: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
  },
  cancelled: {
    label: 'Cancelled',
    badgeClass: 'bg-slate-100 text-slate-600 ring-1 ring-slate-200',
  },
  no_show: {
    label: 'No-Show',
    badgeClass: 'bg-rose-50 text-rose-800 ring-1 ring-rose-200',
  },
}

function toUtcDateInputValue(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function shiftDateString(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + days))
  return toUtcDateInputValue(dt)
}

function formatTimeRange(startIso: string, endIso: string): string {
  const start = new Date(startIso)
  const end = new Date(endIso)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${startIso} – ${endIso}`
  }
  const fmt = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  })
  return `${fmt.format(start)} – ${fmt.format(end)}`
}

function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof ApiRequestError) {
    const fieldMessages = Object.values(err.errors).flat().filter(Boolean)
    if (fieldMessages.length > 0) {
      return `${err.message} ${fieldMessages.join(' ')}`
    }
    return err.message
  }
  return err instanceof Error ? err.message : fallback
}

export function ScheduleQueueView({ token, clinicId, clinicSlug }: ScheduleQueueViewProps) {
  const queryClient = useQueryClient()

  const [selectedDate, setSelectedDate] = useState<string>(() => toUtcDateInputValue(new Date()))
  const [dentistFilter, setDentistFilter] = useState<string>('')
  const [statusFilter, setStatusFilter] = useState<AppointmentStatus | ''>('')
  const [visitTypeFilter, setVisitTypeFilter] = useState<AppointmentVisitType | ''>('')

  const [activeForm, setActiveForm] = useState<'none' | 'appointment' | 'walk_in'>('none')
  const [actionNotice, setActionNotice] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  // Offline Dexie cache fallback rows when network is unreachable
  const [cachedRows, setCachedRows] = useState<AppointmentRecord[]>([])

  // Create form state
  const [patientId, setPatientId] = useState<string>('')
  const [dentistId, setDentistId] = useState<string>('')
  const [chairLabel, setChairLabel] = useState<string>('Chair 1')
  const [startTime, setStartTime] = useState<string>('09:00')
  const [endTime, setEndTime] = useState<string>('09:45')
  const [notes, setNotes] = useState<string>('')

  // Quick chair input map when seating a walk-in from the queue
  const [seatChairDraft, setSeatChairDraft] = useState<Record<string, string>>({})

  const appointmentsQuery = useQuery({
    queryKey: [
      'clinic',
      clinicSlug,
      'appointments',
      selectedDate,
      dentistFilter,
      statusFilter,
      visitTypeFilter,
    ],
    queryFn: () =>
      fetchAppointments(token, clinicSlug, {
        date: selectedDate,
        dentist_user_id: dentistFilter || undefined,
        status: statusFilter,
        visit_type: visitTypeFilter,
      }),
  })

  const patientsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', '', 'exclude'],
    queryFn: () => fetchPatients(token, clinicSlug, { archived: 'exclude' }),
  })

  const loadCachedAppointments = useCallback(async () => {
    try {
      const db = getClinicDb(clinicId)
      const rows = await db.appointmentsCache.orderBy('scheduledStart').toArray()
      const filtered = rows
        .map((r) => (r.pendingSync ? { ...r.record, pending_sync: true } : r.record))
        .filter((a) => {
          if (selectedDate && !a.scheduled_start.startsWith(selectedDate)) return false
          if (dentistFilter && a.dentist_user_id !== dentistFilter) return false
          if (statusFilter && a.status !== statusFilter) return false
          if (visitTypeFilter && a.visit_type !== visitTypeFilter) return false
          return true
        })
      setCachedRows(filtered)
    } catch {
      setCachedRows([])
    }
  }, [clinicId, selectedDate, dentistFilter, statusFilter, visitTypeFilter])

  // Mirror fetched appointments into tenant-scoped Dexie cache (`ngititap_${clinicId}`)
  useEffect(() => {
    if (!appointmentsQuery.data?.data) return
    const db = getClinicDb(clinicId)
    void (async () => {
      try {
        const existingPending = new Set(
          (await db.appointmentsCache.toArray())
            .filter((r) => r.pendingSync)
            .map((r) => r.id),
        )
        const rows = appointmentsQuery.data.data
          .filter((record) => !existingPending.has(record.id))
          .map((record) => ({
            id: record.id,
            scheduledStart: record.scheduled_start,
            status: record.status,
            visitType: record.visit_type,
            updatedAt: record.updated_at ?? new Date().toISOString(),
            pendingSync: false,
            record,
          }))
        if (rows.length > 0) {
          await db.appointmentsCache.bulkPut(rows)
        }
        await loadCachedAppointments()
      } catch {
        // Ignore IndexedDB quota/privacy mode errors
      }
    })()
  }, [clinicId, appointmentsQuery.data, loadCachedAppointments])

  // Load cached rows from Dexie & refresh when outbox changes
  useEffect(() => {
    let cancelled = false
    const readCache = () => {
      const db = getClinicDb(clinicId)
      db.appointmentsCache
        .orderBy('scheduledStart')
        .toArray()
        .then((rows) => {
          if (cancelled) return
          const filtered = rows
            .map((r) => (r.pendingSync ? { ...r.record, pending_sync: true } : r.record))
            .filter((a) => {
              if (selectedDate && !a.scheduled_start.startsWith(selectedDate)) return false
              if (dentistFilter && a.dentist_user_id !== dentistFilter) return false
              if (statusFilter && a.status !== statusFilter) return false
              if (visitTypeFilter && a.visit_type !== visitTypeFilter) return false
              return true
            })
          setCachedRows(filtered)
        })
        .catch(() => {
          if (!cancelled) setCachedRows([])
        })
    }

    readCache()
    const unsubscribe = subscribeOutboxChanges(clinicId, readCache)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [clinicId, selectedDate, dentistFilter, statusFilter, visitTypeFilter])

  const usingOfflineCache = appointmentsQuery.isError && cachedRows.length > 0
  const appointments: AppointmentRecord[] = useMemo(() => {
    if (!appointmentsQuery.data?.data) {
      return usingOfflineCache ? cachedRows : []
    }
    const pendingById = new Map(
      cachedRows.filter((r) => r.pending_sync).map((r) => [r.id, r]),
    )
    const serverMerged = appointmentsQuery.data.data.map((appt) => pendingById.get(appt.id) ?? appt)
    const serverIds = new Set(appointmentsQuery.data.data.map((a) => a.id))
    const localOnly = cachedRows.filter((r) => r.pending_sync && !serverIds.has(r.id))
    return [...localOnly, ...serverMerged]
  }, [appointmentsQuery.data, usingOfflineCache, cachedRows])

  const providers: ScheduleProviderSummary[] = appointmentsQuery.data?.meta.providers ?? []
  const patients = patientsQuery.data?.data ?? []

  const walkInQueue = useMemo(
    () =>
      appointments.filter(
        (a) =>
          a.visit_type === 'walk_in' &&
          (a.status === 'checked_in' || a.status === 'in_chair' || a.status === 'scheduled'),
      ),
    [appointments],
  )

  const summaryCounts = useMemo(() => {
    let waitingWalkIns = 0
    let inChair = 0
    let scheduled = 0
    let completed = 0
    for (const appt of appointments) {
      if (appt.visit_type === 'walk_in' && appt.status === 'checked_in') waitingWalkIns += 1
      if (appt.status === 'in_chair') inChair += 1
      if (appt.status === 'scheduled') scheduled += 1
      if (appt.status === 'completed') completed += 1
    }
    return { waitingWalkIns, inChair, scheduled, completed }
  }, [appointments])

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!patientId) {
        throw new Error('Please select a patient first.')
      }

      const payload: CreateAppointmentPayload =
        activeForm === 'walk_in'
          ? (() => {
              const nowIso = new Date().toISOString()
              const isToday = selectedDate === toUtcDateInputValue(new Date())
              const startIso = isToday ? nowIso : `${selectedDate}T${startTime}:00.000Z`
              const endIso = isToday
                ? new Date(Date.now() + 30 * 60_000).toISOString()
                : `${selectedDate}T${endTime}:00.000Z`

              return {
                patient_id: patientId,
                dentist_user_id: dentistId || null,
                chair_label: chairLabel.trim() || null,
                scheduled_start: startIso,
                scheduled_end: endIso,
                visit_type: 'walk_in' as const,
                status: 'checked_in' as const,
                notes: notes.trim() || null,
              }
            })()
          : {
              patient_id: patientId,
              dentist_user_id: dentistId || null,
              chair_label: chairLabel.trim() || null,
              scheduled_start: new Date(`${selectedDate}T${startTime}:00`).toISOString(),
              scheduled_end: new Date(`${selectedDate}T${endTime}:00`).toISOString(),
              visit_type: 'appointment' as const,
              status: 'scheduled' as const,
              notes: notes.trim() || null,
            }

      const idempotencyKey = crypto.randomUUID()
      const selectedPatientRecord = patients.find((p) => p.id === patientId)
      const optimisticPatient = selectedPatientRecord
        ? {
            id: selectedPatientRecord.id,
            first_name: selectedPatientRecord.first_name,
            last_name: selectedPatientRecord.last_name,
            phone: selectedPatientRecord.phone,
            life_threatening_allergies: selectedPatientRecord.life_threatening_allergies,
          }
        : null
      const selectedProvider = providers.find((p) => p.id === dentistId)
      const optimisticDentist = selectedProvider
        ? { id: selectedProvider.id, name: selectedProvider.name }
        : null

      if (!navigator.onLine) {
        await enqueueAppointmentCreate(
          clinicId,
          payload,
          optimisticPatient,
          optimisticDentist,
          idempotencyKey,
        )
        return { queuedOffline: true as const }
      }

      try {
        const res = await createAppointment(token, clinicSlug, payload, idempotencyKey)
        return { queuedOffline: false as const, res }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueAppointmentCreate(
            clinicId,
            payload,
            optimisticPatient,
            optimisticDentist,
            idempotencyKey,
          )
          return { queuedOffline: true as const }
        }
        throw err
      }
    },
    onSuccess: (result) => {
      setActionError(null)
      setActiveForm('none')
      setNotes('')
      if (result.queuedOffline) {
        setActionNotice(
          'Offline mode: visit queued in local Dexie outbox. It will sync automatically when online.',
        )
        void loadCachedAppointments()
        return
      }
      setActionNotice(result.res.message)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(extractApiErrorMessage(err, 'Failed to save appointment.'))
    },
  })

  const transitionMutation = useMutation({
    mutationFn: async (vars: {
      id: string
      status: AppointmentStatus
      chairLabel?: string | null
    }) => {
      const payload: TransitionAppointmentStatusPayload = {
        status: vars.status,
        ...(vars.chairLabel !== undefined ? { chair_label: vars.chairLabel } : {}),
      }
      const idempotencyKey = crypto.randomUUID()

      if (!navigator.onLine) {
        await enqueueAppointmentStatusTransition(clinicId, vars.id, payload, idempotencyKey)
        return { queuedOffline: true as const, status: vars.status }
      }

      try {
        const res = await transitionAppointmentStatus(
          token,
          clinicSlug,
          vars.id,
          payload,
          idempotencyKey,
        )
        return { queuedOffline: false as const, res }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueAppointmentStatusTransition(clinicId, vars.id, payload, idempotencyKey)
          return { queuedOffline: true as const, status: vars.status }
        }
        throw err
      }
    },
    onSuccess: (result) => {
      setActionError(null)
      if (result.queuedOffline) {
        setActionNotice(
          `Offline mode: status change (${STATUS_STYLES[result.status].label}) queued in local Dexie outbox.`,
        )
        void loadCachedAppointments()
        return
      }
      setActionNotice(result.res.message)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(extractApiErrorMessage(err, 'Failed to update appointment status.'))
    },
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteAppointment(token, clinicSlug, id),
    onSuccess: (res, deletedId) => {
      setActionError(null)
      setActionNotice(res.message)
      getClinicDb(clinicId)
        .appointmentsCache.delete(deletedId)
        .catch(() => {})
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(extractApiErrorMessage(err, 'Failed to archive appointment.'))
    },
  })

  function handleFormSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setActionError(null)
    createMutation.mutate()
  }

  return (
    <div className="mt-5 space-y-5">
      {/* Top Schedule Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-slate-300 bg-white">
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDateString(d, -1))}
              aria-label="Previous day"
              className="px-2.5 py-2 text-slate-600 hover:bg-slate-50 rounded-l-lg"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <input
              type="date"
              aria-label="Schedule date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="border-x border-slate-200 px-2.5 py-1.5 text-sm font-medium text-slate-900 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setSelectedDate((d) => shiftDateString(d, 1))}
              aria-label="Next day"
              className="px-2.5 py-2 text-slate-600 hover:bg-slate-50 rounded-r-lg"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setSelectedDate(toUtcDateInputValue(new Date()))}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Today
          </button>

          <select
            aria-label="Filter by dentist"
            value={dentistFilter}
            onChange={(e) => setDentistFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            <option value="">All Dentists</option>
            {providers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AppointmentStatus | '')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            <option value="">All Statuses</option>
            <option value="scheduled">Scheduled</option>
            <option value="checked_in">Checked In</option>
            <option value="in_chair">In Chair</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
            <option value="no_show">No-Show</option>
          </select>

          <select
            aria-label="Filter by visit type"
            value={visitTypeFilter}
            onChange={(e) => setVisitTypeFilter(e.target.value as AppointmentVisitType | '')}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800"
          >
            <option value="">All Visits</option>
            <option value="appointment">Scheduled Only</option>
            <option value="walk_in">Walk-Ins Only</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActionError(null)
              setChairLabel('')
              setActiveForm((cur) => (cur === 'walk_in' ? 'none' : 'walk_in'))
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 hover:bg-amber-100"
          >
            {activeForm === 'walk_in' ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Close
              </>
            ) : (
              <>
                <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Walk-In
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setActionError(null)
              setChairLabel('Chair 1')
              setActiveForm((cur) => (cur === 'appointment' ? 'none' : 'appointment'))
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            {activeForm === 'appointment' ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                Cancel
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New Appointment
              </>
            )}
          </button>
        </div>
      </div>

      {/* Live Day Metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Walk-Ins Waiting
          </p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-amber-950">
            {summaryCounts.waitingWalkIns}
          </p>
        </div>
        <div className="rounded-xl border border-indigo-200 bg-indigo-50/70 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-indigo-800">
            In Chair Now
          </p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-indigo-950">
            {summaryCounts.inChair}
          </p>
        </div>
        <div className="rounded-xl border border-sky-200 bg-sky-50/70 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-sky-800">
            Upcoming Scheduled
          </p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-sky-950">
            {summaryCounts.scheduled}
          </p>
        </div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-800">
            Completed Today
          </p>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-emerald-950">
            {summaryCounts.completed}
          </p>
        </div>
      </div>

      {usingOfflineCache && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs font-medium text-amber-900">
          <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          Showing cached schedule from tenant IndexedDB (`ngititap_{clinicId.slice(0, 8)}…`) while
          offline.
        </div>
      )}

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

      {/* Creation Form (Scheduled Appointment or Walk-In Queue Entry) */}
      {activeForm !== 'none' && (
        <form
          onSubmit={handleFormSubmit}
          className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
            {activeForm === 'walk_in' ? (
              <>
                <UserPlus className="h-4 w-4 text-amber-700" aria-hidden="true" />
                Add Patient to Live Walk-In Queue
              </>
            ) : (
              <>
                <CalendarClock className="h-4 w-4 text-slate-700" aria-hidden="true" />
                Schedule Chairside Appointment ({selectedDate})
              </>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="sched_patient" className="block text-xs font-medium text-slate-700">
                Patient *
              </label>
              <select
                id="sched_patient"
                required
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select patient…</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.last_name}, {p.first_name} ({p.phone})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sched_dentist" className="block text-xs font-medium text-slate-700">
                Dentist / Provider {activeForm === 'walk_in' ? '(optional)' : ''}
              </label>
              <select
                id="sched_dentist"
                value={dentistId}
                onChange={(e) => setDentistId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Unassigned / Next Available</option>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sched_chair" className="block text-xs font-medium text-slate-700">
                Chair Label {activeForm === 'walk_in' ? '(optional until seated)' : ''}
              </label>
              <input
                id="sched_chair"
                type="text"
                placeholder="e.g. Chair 1, Bay A"
                value={chairLabel}
                onChange={(e) => setChairLabel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>

          {activeForm === 'appointment' && (
            <div className="grid gap-3 sm:grid-cols-2 max-w-md">
              <div>
                <label htmlFor="sched_start" className="block text-xs font-medium text-slate-700">
                  Start Time *
                </label>
                <input
                  id="sched_start"
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="sched_end" className="block text-xs font-medium text-slate-700">
                  End Time *
                </label>
                <input
                  id="sched_end"
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="sched_notes" className="block text-xs font-medium text-slate-700">
              Chief Complaint / Visit Notes
            </label>
            <input
              id="sched_notes"
              type="text"
              placeholder="e.g. Oral prophylaxis, braces adjustment, upper right molar pain"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={createMutation.isPending}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {createMutation.isPending
              ? 'Saving…'
              : activeForm === 'walk_in'
                ? 'Check In Walk-In Patient'
                : 'Book Appointment'}
          </button>
        </form>
      )}

      {/* Main Split: Daily Schedule Timeline + Live Walk-In Queue */}
      {appointmentsQuery.isLoading ? (
        <p className="text-sm text-slate-500">Loading clinic schedule…</p>
      ) : appointmentsQuery.isError && !usingOfflineCache ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {appointmentsQuery.error instanceof Error
            ? appointmentsQuery.error.message
            : 'Unable to load clinic schedule.'}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          {/* Daily Schedule Timeline */}
          <section
            aria-label="Daily Schedule"
            className="rounded-xl border border-slate-200 bg-white overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-slate-700" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900">
                  Daily Schedule · <span className="hc-font-mono tabular-nums">{selectedDate}</span>
                </h2>
              </div>
              <span className="hc-font-mono tabular-nums text-xs text-slate-500">
                {appointments.length} visits
              </span>
            </div>

            {appointments.length === 0 ? (
              <p className="p-8 text-center text-sm text-slate-500">
                No appointments or walk-ins recorded for {selectedDate}.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {appointments.map((appt) => {
                  const statusMeta = STATUS_STYLES[appt.status]
                  const patientName = appt.patient
                    ? `${appt.patient.first_name} ${appt.patient.last_name}`
                    : 'Unknown Patient'

                  return (
                    <article key={appt.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="hc-font-mono tabular-nums inline-flex items-center gap-1 text-xs font-bold text-slate-900">
                              <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                              {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                            </span>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusMeta.badgeClass}`}
                            >
                              {statusMeta.label}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                appt.visit_type === 'walk_in'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {appt.visit_type === 'walk_in' ? 'Walk-In' : 'Scheduled'}
                            </span>
                            {appt.pending_sync && (
                              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                Pending Sync
                              </span>
                            )}
                          </div>

                          <p className="text-sm font-bold text-slate-900">{patientName}</p>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                            {appt.dentist && (
                              <span className="inline-flex items-center gap-1">
                                <Stethoscope className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                                {appt.dentist.name}
                              </span>
                            )}
                            {appt.chair_label && (
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                                {appt.chair_label}
                              </span>
                            )}
                            {appt.patient?.phone && (
                              <span className="hc-font-mono tabular-nums">{appt.patient.phone}</span>
                            )}
                          </div>
                        </div>

                        <button
                          type="button"
                          disabled={deleteMutation.isPending}
                          onClick={() => deleteMutation.mutate(appt.id)}
                          title="Archive appointment (RA 9484 soft-delete)"
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-800"
                        >
                          <Archive className="h-3 w-3" aria-hidden="true" />
                          Archive
                        </button>
                      </div>

                      {appt.patient && appt.patient.life_threatening_allergies.length > 0 && (
                        <AllergyAlertBanner
                          allergies={appt.patient.life_threatening_allergies}
                          compact
                        />
                      )}

                      {appt.notes && (
                        <p className="rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-700">
                          {appt.notes}
                        </p>
                      )}

                      {/* Quick Workflow Status Transitions */}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {appt.status === 'scheduled' && (
                          <>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'checked_in' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-60"
                            >
                              <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              Check In
                            </button>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'in_chair' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              In Chair
                            </button>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'no_show' })
                              }
                              className="rounded-lg border border-rose-200 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                            >
                              No-Show
                            </button>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'cancelled' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Cancel
                            </button>
                          </>
                        )}

                        {appt.status === 'checked_in' && (
                          <>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'in_chair' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                            >
                              <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              Seat in Chair
                            </button>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'cancelled' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                              Cancel
                            </button>
                          </>
                        )}

                        {appt.status === 'in_chair' && (
                          <>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'completed' })
                              }
                              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              Complete Visit
                            </button>
                            <button
                              type="button"
                              disabled={transitionMutation.isPending}
                              onClick={() =>
                                transitionMutation.mutate({ id: appt.id, status: 'checked_in' })
                              }
                              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                            >
                              Return to Lobby
                            </button>
                          </>
                        )}
                      </div>
                    </article>
                  )
                })}
              </div>
            )}
          </section>

          {/* Live Walk-In Queue Panel */}
          <section
            aria-label="Live Walk-In Queue"
            className="rounded-xl border border-amber-200 bg-amber-50/40 overflow-hidden h-fit"
          >
            <div className="flex items-center justify-between border-b border-amber-200/80 bg-amber-50 px-4 py-3">
              <div className="flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-amber-800" aria-hidden="true" />
                <h2 className="text-sm font-bold text-amber-950">Live Walk-In Queue</h2>
              </div>
              <span className="rounded-full bg-amber-200/70 px-2 py-0.5 text-xs font-bold text-amber-950">
                {walkInQueue.length} active
              </span>
            </div>

            {walkInQueue.length === 0 ? (
              <div className="p-6 text-center space-y-2">
                <p className="text-sm font-medium text-slate-700">No walk-ins waiting right now.</p>
                <p className="text-xs text-slate-500">
                  Use <strong>Add Walk-In</strong> above to queue arriving patients without an
                  appointment.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-amber-200/60">
                {walkInQueue.map((item, idx) => {
                  const patientName = item.patient
                    ? `${item.patient.first_name} ${item.patient.last_name}`
                    : 'Unknown Patient'
                  const draftChair = seatChairDraft[item.id] ?? item.chair_label ?? ''

                  return (
                    <div key={item.id} className="p-4 bg-white/80 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="hc-font-mono tabular-nums inline-flex h-5 w-5 items-center justify-center rounded-full bg-amber-600 text-[11px] font-bold text-white">
                              {idx + 1}
                            </span>
                            <p className="text-sm font-bold text-slate-900">{patientName}</p>
                          </div>
                          <p className="hc-font-mono tabular-nums mt-0.5 text-xs text-slate-500">
                            {formatTimeRange(item.scheduled_start, item.scheduled_end)}
                            {item.chair_label ? ` · ${item.chair_label}` : ''}
                          </p>
                        </div>

                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[item.status].badgeClass}`}
                        >
                          {STATUS_STYLES[item.status].label}
                        </span>
                      </div>

                      {item.patient && item.patient.life_threatening_allergies.length > 0 && (
                        <AllergyAlertBanner
                          allergies={item.patient.life_threatening_allergies}
                          compact
                        />
                      )}

                      {item.notes && <p className="text-xs text-slate-700">{item.notes}</p>}

                      {item.status === 'checked_in' && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          <input
                            type="text"
                            aria-label={`Chair for ${patientName}`}
                            placeholder="Assign chair (e.g. Chair 1)"
                            value={draftChair}
                            onChange={(e) =>
                              setSeatChairDraft((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            className="flex-1 min-w-[130px] rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            disabled={transitionMutation.isPending}
                            onClick={() =>
                              transitionMutation.mutate({
                                id: item.id,
                                status: 'in_chair',
                                chairLabel: draftChair.trim() || null,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                          >
                            <Play className="h-3.5 w-3.5" aria-hidden="true" />
                            Seat
                          </button>
                        </div>
                      )}

                      {item.status === 'in_chair' && (
                        <button
                          type="button"
                          disabled={transitionMutation.isPending}
                          onClick={() =>
                            transitionMutation.mutate({ id: item.id, status: 'completed' })
                          }
                          className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Complete Walk-In
                        </button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
