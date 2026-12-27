import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CalendarCheck2,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  GripVertical,
  Pencil,
  Play,
  Plus,
  Repeat,
  Stethoscope,
  UserCheck,
  UserPlus,
  WifiOff,
  X,
  XCircle,
} from 'lucide-react'
import { type DragEvent, type FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  ApiRequestError,
  apiRequest,
  createAppointment,
  deleteAppointment,
  fetchAppointments,
  fetchPatients,
  transitionAppointmentStatus,
  updateAppointment,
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
  UpdateAppointmentPayload,
} from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import {
  type RecurrenceFrequency,
  cancelAppointmentSeries,
  createAppointmentSeries,
} from './availabilityApi'

interface ScheduleQueueViewProps {
  token: string
  clinicId: string
  clinicSlug: string
}

const STATUS_STYLES: Record<string, { label: string; badgeClass: string }> = {
  pending_approval: {
    label: 'Pending Approval',
    badgeClass: 'bg-amber-50 text-amber-900 ring-1 ring-amber-300',
  },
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

function getStatusStyle(status: string): { label: string; badgeClass: string } {
  return (
    STATUS_STYLES[status] ?? {
      label: status.replace('_', ' '),
      badgeClass: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200',
    }
  )
}

type CalendarViewMode = 'weekly' | 'monthly'
type QueueBoardColumn = 'waiting' | 'in_chair' | 'completed'

const QUEUE_STAGE_LABELS: Record<QueueBoardColumn, string> = {
  waiting: 'Waiting',
  in_chair: 'In Chair',
  completed: 'Completed',
}

const DAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
const MONTHS_LONG = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function toIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function parseIsoDateLocal(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y || new Date().getFullYear(), (m || 1) - 1, d || 1)
}

function formatShortTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
  }).format(d)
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
  const [isRecurring, setIsRecurring] = useState<boolean>(false)
  const [recurrencePreset, setRecurrencePreset] = useState<
    'every_4_weeks' | 'monthly' | 'biweekly' | 'weekly'
  >('every_4_weeks')
  const [recurrenceCount, setRecurrenceCount] = useState<number>(6)
  const [createBracesReminders, setCreateBracesReminders] = useState<boolean>(true)

  // Quick chair input map when seating a walk-in from the queue
  const [seatChairDraft, setSeatChairDraft] = useState<Record<string, string>>({})

  // Calendar view state (Weekly / Monthly)
  const [calendarView, setCalendarView] = useState<CalendarViewMode>('weekly')
  const [calendarAnchorDate, setCalendarAnchorDate] = useState<Date>(() => new Date())

  // Drag-and-drop queue board state
  const [draggedApptId, setDraggedApptId] = useState<string | null>(null)
  const [dragOverColumn, setDragOverColumn] = useState<QueueBoardColumn | null>(null)
  const [boardAnnouncement, setBoardAnnouncement] = useState('')

  // Decline reason draft for incoming online booking requests
  const [decliningId, setDecliningId] = useState<string | null>(null)
  const [declineReasonDraft, setDeclineReasonDraft] = useState<string>('')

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

  // Calendar range query (all clinic appointments for selected dentist, grouped by date)
  const calendarAppointmentsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'appointments', 'calendar-overview', dentistFilter],
    queryFn: () =>
      fetchAppointments(token, clinicSlug, {
        dentist_user_id: dentistFilter || undefined,
      }),
  })

  // Incoming Online Booking Requests (`pending_approval`)
  const pendingRequestsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'appointments', 'pending-approval'],
    queryFn: () =>
      apiRequest<{ data: AppointmentRecord[] }>(
        '/api/v1/appointments?status=pending_approval',
        {
          token,
          clinicSlug,
        },
      ),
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
  const pendingRequests = pendingRequestsQuery.data?.data ?? []

  // Group calendar appointments by YYYY-MM-DD
  const calendarByDate = useMemo(() => {
    const map = new Map<string, AppointmentRecord[]>()
    const rows = calendarAppointmentsQuery.data?.data ?? []
    for (const appt of rows) {
      if (appt.status === 'cancelled' || appt.status === 'no_show') continue
      const dt = new Date(appt.scheduled_start)
      const key = Number.isNaN(dt.getTime())
        ? appt.scheduled_start.slice(0, 10)
        : toIsoDate(dt)
      const list = map.get(key) ?? []
      list.push(appt)
      map.set(key, list)
    }
    return map
  }, [calendarAppointmentsQuery.data])

  // Draggable Queue Board columns (today / selectedDate active queue)
  const queueColumns = useMemo(() => {
    const waiting: AppointmentRecord[] = []
    const inChair: AppointmentRecord[] = []
    const completed: AppointmentRecord[] = []
    for (const appt of appointments) {
      if (appt.status === 'scheduled' || appt.status === 'checked_in') {
        waiting.push(appt)
      } else if (appt.status === 'in_chair') {
        inChair.push(appt)
      } else if (appt.status === 'completed') {
        completed.push(appt)
      }
    }
    return { waiting, in_chair: inChair, completed }
  }, [appointments])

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

  const [editingAppointment, setEditingAppointment] = useState<AppointmentRecord | null>(null)
  const [editDate, setEditDate] = useState('')
  const [editStartTime, setEditStartTime] = useState('09:00')
  const [editEndTime, setEditEndTime] = useState('09:45')
  const [editDentistId, setEditDentistId] = useState('')
  const [editChairLabel, setEditChairLabel] = useState('')
  const [editNotes, setEditNotes] = useState('')

  function openEditAppointment(appt: AppointmentRecord) {
    const start = new Date(appt.scheduled_start)
    const end = new Date(appt.scheduled_end)
    const pad = (n: number) => String(n).padStart(2, '0')
    setEditDate(
      Number.isNaN(start.getTime())
        ? selectedDate
        : `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
    )
    setEditStartTime(
      Number.isNaN(start.getTime()) ? '09:00' : `${pad(start.getHours())}:${pad(start.getMinutes())}`,
    )
    setEditEndTime(
      Number.isNaN(end.getTime()) ? '09:45' : `${pad(end.getHours())}:${pad(end.getMinutes())}`,
    )
    setEditDentistId(appt.dentist_user_id ?? '')
    setEditChairLabel(appt.chair_label ?? '')
    setEditNotes(appt.notes ?? '')
    setEditingAppointment(appt)
  }

  const updateApptMutation = useMutation({
    mutationFn: async () => {
      if (!editingAppointment) throw new Error('No appointment selected.')
      const payload: UpdateAppointmentPayload = {
        dentist_user_id: editDentistId || null,
        chair_label: editChairLabel.trim() || null,
        scheduled_start: new Date(`${editDate}T${editStartTime}:00`).toISOString(),
        scheduled_end: new Date(`${editDate}T${editEndTime}:00`).toISOString(),
        notes: editNotes.trim() || null,
      }
      return updateAppointment(token, clinicSlug, editingAppointment.id, payload)
    },
    onSuccess: (res) => {
      setActionError(null)
      setActionNotice(res.message || 'Appointment rescheduled successfully.')
      setEditingAppointment(null)
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(err instanceof ApiRequestError ? err.message : 'Failed to update appointment.')
    },
  })

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!patientId) {
        throw new Error('Please select a patient first.')
      }

      if (activeForm === 'appointment' && isRecurring) {
        const frequency: RecurrenceFrequency =
          recurrencePreset === 'monthly' ? 'monthly' : 'weekly'
        const interval =
          recurrencePreset === 'every_4_weeks' ? 4 : recurrencePreset === 'biweekly' ? 2 : 1
        const res = await createAppointmentSeries(
          token,
          clinicSlug,
          {
            patient_id: patientId,
            dentist_user_id: dentistId || null,
            chair_label: chairLabel.trim() || null,
            scheduled_start: new Date(`${selectedDate}T${startTime}:00`).toISOString(),
            scheduled_end: new Date(`${selectedDate}T${endTime}:00`).toISOString(),
            frequency,
            interval,
            count: Math.min(24, Math.max(2, recurrenceCount)),
            notes: notes.trim() || null,
            create_braces_reminders: createBracesReminders,
          },
          crypto.randomUUID(),
        )
        return { queuedOffline: false as const, res }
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
      setIsRecurring(false)
      if (result.queuedOffline) {
        setActionNotice(
          'Offline mode: visit queued in local Dexie outbox. It will sync automatically when online.',
        )
        void loadCachedAppointments()
        return
      }
      setActionNotice(result.res.message)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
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

  const cancelSeriesMutation = useMutation({
    mutationFn: (seriesId: string) => cancelAppointmentSeries(token, clinicSlug, seriesId, 'future'),
    onSuccess: (res) => {
      setActionError(null)
      setActionNotice(res.message)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(extractApiErrorMessage(err, 'Failed to cancel recurring series.'))
    },
  })

  const approveBookingMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ message?: string; appointment?: AppointmentRecord }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/approve`,
        {
          method: 'POST',
          token,
          clinicSlug,
        },
      ),
    onSuccess: (res) => {
      setActionError(null)
      setActionNotice(res.message ?? 'Online booking request approved and added to schedule.')
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(extractApiErrorMessage(err, 'Failed to approve online booking request.'))
    },
  })

  const declineBookingMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest<{ message?: string; appointment?: AppointmentRecord }>(
        `/api/v1/appointments/${encodeURIComponent(id)}/decline`,
        {
          method: 'POST',
          token,
          clinicSlug,
          body: reason.trim() ? { decline_reason: reason.trim() } : {},
        },
      ),
    onSuccess: (res) => {
      setActionError(null)
      setDecliningId(null)
      setDeclineReasonDraft('')
      setActionNotice(res.message ?? 'Online booking request declined.')
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'appointments'] })
    },
    onError: (err) => {
      setActionNotice(null)
      setActionError(extractApiErrorMessage(err, 'Failed to decline online booking request.'))
    },
  })

  function handleBoardDragStart(e: DragEvent<HTMLElement>, apptId: string) {
    setDraggedApptId(apptId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', apptId)
  }

  function handleBoardDragEnd() {
    setDraggedApptId(null)
    setDragOverColumn(null)
  }

  function handleBoardDragOver(e: DragEvent<HTMLDivElement>, col: QueueBoardColumn) {
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dragOverColumn !== col) {
      setDragOverColumn(col)
    }
  }

  function moveBoardCardToStage(appt: AppointmentRecord, targetCol: QueueBoardColumn) {
    const targetStatus: AppointmentStatus =
      targetCol === 'waiting'
        ? 'checked_in'
        : targetCol === 'in_chair'
          ? 'in_chair'
          : 'completed'

    if (appt.status === targetStatus) return
    if (targetCol === 'waiting' && appt.status === 'checked_in') return
    const patientName = appt.patient
      ? `${appt.patient.first_name} ${appt.patient.last_name}`
      : 'Unknown Patient'
    setBoardAnnouncement(`Moved ${patientName} to ${QUEUE_STAGE_LABELS[targetCol]}.`)
    transitionMutation.mutate({ id: appt.id, status: targetStatus })
  }

  function handleBoardDrop(e: DragEvent<HTMLDivElement>, targetCol: QueueBoardColumn) {
    e.preventDefault()
    setDragOverColumn(null)
    const id = e.dataTransfer.getData('text/plain') || draggedApptId
    setDraggedApptId(null)
    if (!id) return
    const appt = appointments.find((a) => a.id === id)
    if (!appt) return
    moveBoardCardToStage(appt, targetCol)
  }

  function shiftCalendarPeriod(direction: -1 | 1) {
    setCalendarAnchorDate((prev) => {
      const next = new Date(prev)
      if (calendarView === 'weekly') {
        next.setDate(next.getDate() + direction * 7)
      } else {
        next.setMonth(next.getMonth() + direction, 1)
      }
      return next
    })
  }

  const calendarDays = useMemo(() => {
    if (calendarView === 'weekly') {
      const start = new Date(calendarAnchorDate)
      start.setHours(0, 0, 0, 0)
      const days: { date: Date; iso: string; inMonth: boolean }[] = []
      for (let i = 0; i < 7; i += 1) {
        const d = new Date(start)
        d.setDate(start.getDate() + i)
        days.push({ date: d, iso: toIsoDate(d), inMonth: true })
      }
      const end = days[6].date
      const badge = `${MONTHS_SHORT[start.getMonth()]} ${start.getDate()} – ${MONTHS_SHORT[end.getMonth()]} ${end.getDate()}`
      const subtitle = `${MONTHS_SHORT[start.getMonth()]} ${start.getDate()}, ${start.getFullYear()} – ${MONTHS_SHORT[end.getMonth()]} ${end.getDate()}, ${end.getFullYear()} · Click any date to focus daily schedule`
      return { days, badge, subtitle }
    }

    const year = calendarAnchorDate.getFullYear()
    const month = calendarAnchorDate.getMonth()
    const firstDay = new Date(year, month, 1)
    const startPad = firstDay.getDay()
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const totalCells = Math.ceil((startPad + daysInMonth) / 7) * 7
    const days: { date: Date; iso: string; inMonth: boolean }[] = []

    for (let c = 0; c < totalCells; c += 1) {
      const dayNum = c - startPad + 1
      const d = new Date(year, month, dayNum)
      days.push({
        date: d,
        iso: toIsoDate(d),
        inMonth: dayNum >= 1 && dayNum <= daysInMonth,
      })
    }
    const badge = `${MONTHS_LONG[month]} ${year}`
    const subtitle = `${badge} · Monthly dentist schedule by date and patient time slot`
    return { days, badge, subtitle }
  }, [calendarAnchorDate, calendarView])

  const [todayIso] = useState<string>(() => toIsoDate(new Date()))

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

      {/* Incoming Online Booking Requests (pending_approval) */}
      <section
        aria-label="Incoming Online Booking Requests"
        className="rounded-2xl border border-[var(--hc-primary)] bg-[var(--hc-card)] p-4 space-y-3"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarCheck2
              className="h-4 w-4 text-[var(--hc-primary)]"
              aria-hidden="true"
            />
            <h2 className="hc-font-display text-base font-bold text-slate-900">
              Incoming Online Booking Requests
            </h2>
            <span className="hc-font-mono tabular-nums rounded-full bg-[var(--hc-primary-container)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--hc-on-primary-container)]">
              {pendingRequests.length} Pending
            </span>
          </div>
          <span className="text-xs text-slate-500">Submitted via Patient Portal</span>
        </div>

        {pendingRequestsQuery.isLoading ? (
          <SkeletonBlock
            variant="rows"
            count={2}
            itemHeightClassName="min-h-[52px]"
            label="Checking incoming online booking requests…"
          />
        ) : pendingRequests.length === 0 ? (
          <p className="text-xs text-slate-500">
            No pending online booking requests right now. New patient portal requests will appear
            here for one-click approval.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {pendingRequests.map((req) => {
              const reqPatient = req.patient
                ? `${req.patient.first_name} ${req.patient.last_name}`
                : 'Patient Request'
              const isDeclining = decliningId === req.id
              return (
                <article
                  key={req.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900 truncate">
                        {reqPatient}
                        {req.notes ? ` · ${req.notes}` : ''}
                      </p>
                      <p className="hc-font-mono tabular-nums text-xs text-slate-600">
                        {req.scheduled_start.slice(0, 10)} ·{' '}
                        {formatTimeRange(req.scheduled_start, req.scheduled_end)}
                        {req.dentist ? ` · ${req.dentist.name}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={approveBookingMutation.isPending}
                        onClick={() => approveBookingMutation.mutate(req.id)}
                        className="hc-btn-primary rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={declineBookingMutation.isPending}
                        onClick={() => {
                          if (isDeclining) {
                            setDecliningId(null)
                            setDeclineReasonDraft('')
                          } else {
                            setDecliningId(req.id)
                            setDeclineReasonDraft('')
                          }
                        }}
                        className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                      >
                        Decline
                      </button>
                    </div>
                  </div>

                  {isDeclining && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault()
                        declineBookingMutation.mutate({
                          id: req.id,
                          reason: declineReasonDraft,
                        })
                      }}
                      className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-200"
                    >
                      <input
                        type="text"
                        aria-label={`Decline reason for ${reqPatient}`}
                        placeholder="Optional decline reason (e.g., Slot unavailable)"
                        value={declineReasonDraft}
                        onChange={(e) => setDeclineReasonDraft(e.target.value)}
                        className="flex-1 min-w-[160px] rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
                      />
                      <button
                        type="submit"
                        disabled={declineBookingMutation.isPending}
                        className="rounded-lg bg-rose-600 px-3 py-1 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                      >
                        Confirm Decline
                      </button>
                    </form>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>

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
            <div className="space-y-3">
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

              <div className="rounded-lg border border-slate-200 bg-white p-3 space-y-3">
                <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-slate-800">
                  <input
                    type="checkbox"
                    checked={isRecurring}
                    onChange={(e) => setIsRecurring(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <Repeat className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
                  Repeat as recurring orthodontic / multi-visit series
                </label>

                {isRecurring && (
                  <div className="grid gap-3 sm:grid-cols-3 pt-1">
                    <div>
                      <label
                        htmlFor="sched_recurrence_preset"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        Cadence
                      </label>
                      <select
                        id="sched_recurrence_preset"
                        value={recurrencePreset}
                        onChange={(e) =>
                          setRecurrencePreset(
                            e.target.value as
                              | 'every_4_weeks'
                              | 'monthly'
                              | 'biweekly'
                              | 'weekly',
                          )
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      >
                        <option value="every_4_weeks">Every 4 weeks (Braces)</option>
                        <option value="monthly">Monthly</option>
                        <option value="biweekly">Every 2 weeks</option>
                        <option value="weekly">Weekly</option>
                      </select>
                    </div>

                    <div>
                      <label
                        htmlFor="sched_recurrence_count"
                        className="block text-[11px] font-medium text-slate-700"
                      >
                        Occurrences (2–24)
                      </label>
                      <input
                        id="sched_recurrence_count"
                        type="number"
                        min={2}
                        max={24}
                        value={recurrenceCount}
                        onChange={(e) =>
                          setRecurrenceCount(Math.min(24, Math.max(2, Number(e.target.value) || 2)))
                        }
                        className="hc-font-mono mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                      />
                    </div>

                    <label className="flex cursor-pointer items-center gap-2 self-end pb-1.5 text-[11px] font-medium text-slate-700">
                      <input
                        type="checkbox"
                        checked={createBracesReminders}
                        onChange={(e) => setCreateBracesReminders(e.target.checked)}
                        className="h-3.5 w-3.5 rounded"
                      />
                      Auto-queue adjustment reminders
                    </label>
                  </div>
                )}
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
                : isRecurring
                  ? `Book ${recurrenceCount}-Visit Series`
                  : 'Book Appointment'}
          </button>
        </form>
      )}

      {/* Draggable Patient Queue Board */}
      <section
        aria-label="Draggable Patient Queue Board"
        className="rounded-2xl border p-4 sm:p-5 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {boardAnnouncement}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              className="hc-font-display text-base font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Draggable Patient Queue Board
            </h2>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Drag patient cards or use the stage selector across Waiting, In Chair, and Completed
              stages to update live status ({selectedDate})
            </p>
          </div>
          <span className="rounded-full bg-[var(--hc-primary-container)] px-3 py-1 text-[11px] font-semibold text-[var(--hc-on-primary-container)]">
            Live Drag &amp; Drop
          </span>
        </div>

        <div className="grid gap-4 md:grid-cols-3 items-stretch">
          {(
            [
              {
                key: 'waiting' as const,
                title: 'Waiting',
                badgeClass: 'bg-amber-100 text-amber-900',
                items: queueColumns.waiting,
              },
              {
                key: 'in_chair' as const,
                title: 'In Chair',
                badgeClass:
                  'bg-[var(--hc-primary-container)] text-[var(--hc-on-primary-container)]',
                items: queueColumns.in_chair,
              },
              {
                key: 'completed' as const,
                title: 'Completed',
                badgeClass: 'bg-emerald-100 text-emerald-900',
                items: queueColumns.completed,
              },
            ] as const
          ).map((col) => {
            const isOver = dragOverColumn === col.key
            return (
              <div
                key={col.key}
                data-queue-column={col.key}
                onDragOver={(e) => handleBoardDragOver(e, col.key)}
                onDragLeave={() => {
                  if (dragOverColumn === col.key) setDragOverColumn(null)
                }}
                onDrop={(e) => handleBoardDrop(e, col.key)}
                className={`rounded-xl border p-3 flex flex-col gap-2.5 min-h-[180px] transition ${
                  isOver ? 'border-2 border-dashed' : ''
                }`}
                style={{
                  backgroundColor: isOver
                    ? 'var(--hc-secondary-container)'
                    : 'var(--hc-surface-low)',
                  borderColor: isOver ? 'var(--hc-primary)' : 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center justify-between px-1">
                  <span
                    className="text-xs font-bold uppercase tracking-wide"
                    style={{ color: 'var(--hc-on-surface)' }}
                  >
                    {col.title}
                  </span>
                  <span
                    className={`hc-font-mono tabular-nums rounded-full px-2 py-0.5 text-[11px] font-bold ${col.badgeClass}`}
                  >
                    {col.items.length}
                  </span>
                </div>

                {col.items.length === 0 ? (
                  <p
                    className="flex-1 flex items-center justify-center rounded-lg border border-dashed px-3 py-6 text-center text-[11px]"
                    style={{
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-muted)',
                    }}
                  >
                    Drop patient card here
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {col.items.map((appt) => {
                      const patientName = appt.patient
                        ? `${appt.patient.first_name} ${appt.patient.last_name}`
                        : 'Unknown Patient'
                      const isDragging = draggedApptId === appt.id
                      return (
                        <article
                          key={appt.id}
                          draggable
                          onDragStart={(e) => handleBoardDragStart(e, appt.id)}
                          onDragEnd={handleBoardDragEnd}
                          className={`cursor-grab active:cursor-grabbing rounded-lg border p-2.5 space-y-1.5 shadow-2xs hover:border-[var(--hc-primary)] transition ${
                            isDragging ? 'opacity-50' : ''
                          }`}
                          style={{
                            backgroundColor: 'var(--hc-card)',
                            borderColor: 'var(--hc-outline)',
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="hc-font-mono tabular-nums text-[11px] font-bold"
                              style={{ color: 'var(--hc-primary)' }}
                            >
                              {formatShortTime(appt.scheduled_start)}
                            </span>
                            <GripVertical
                              className="h-3.5 w-3.5 shrink-0"
                              style={{ color: 'var(--hc-on-muted)' }}
                              aria-hidden="true"
                            />
                          </div>
                          <p
                            className="text-xs font-bold truncate"
                            style={{ color: 'var(--hc-on-surface)' }}
                          >
                            {patientName}
                          </p>
                          {appt.notes && (
                            <p
                              className="text-[11px] truncate"
                              style={{ color: 'var(--hc-on-muted)' }}
                            >
                              {appt.notes}
                            </p>
                          )}
                          <div
                            className="flex items-center justify-between gap-1 pt-1 border-t text-[10px]"
                            style={{ borderColor: 'var(--hc-outline)' }}
                          >
                            <span
                              className="rounded px-1.5 py-0.5 font-semibold"
                              style={{
                                backgroundColor: 'var(--hc-surface-mid)',
                                color: 'var(--hc-on-muted)',
                              }}
                            >
                              {appt.chair_label ||
                                (appt.visit_type === 'walk_in' ? 'Walk-In' : 'Unassigned')}
                            </span>
                            <span
                              className="hc-font-mono truncate"
                              style={{ color: 'var(--hc-on-muted)' }}
                            >
                              {appt.dentist?.name ?? 'Any Dentist'}
                            </span>
                          </div>
                          <select
                            aria-label={`Move ${patientName} to stage`}
                            value={col.key}
                            disabled={transitionMutation.isPending}
                            onChange={(e) =>
                              moveBoardCardToStage(appt, e.target.value as QueueBoardColumn)
                            }
                            className="mt-1 w-full rounded-md border px-2 py-1 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--hc-primary)] disabled:opacity-60"
                            style={{
                              backgroundColor: 'var(--hc-surface-low)',
                              borderColor: 'var(--hc-outline)',
                              color: 'var(--hc-on-surface)',
                            }}
                          >
                            <option value="waiting">Move to Waiting</option>
                            <option value="in_chair">Move to In Chair</option>
                            <option value="completed">Move to Completed</option>
                          </select>
                        </article>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </section>

      {/* Dentist Upcoming Schedules Calendar (Weekly / Monthly + Dentist Filter Pills) */}
      <section
        aria-label="Dentist Upcoming Schedules"
        className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="hc-font-display text-base font-bold text-slate-900">
              Dentist Upcoming Schedules
            </h2>
            <p className="text-xs text-slate-500">{calendarDays.subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Weekly / Monthly Toggle */}
            <div
              role="group"
              aria-label="Calendar view"
              className="inline-flex items-center rounded-full border border-slate-300 bg-slate-50 p-0.5"
            >
              <button
                type="button"
                aria-pressed={calendarView === 'weekly'}
                onClick={() => setCalendarView('weekly')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  calendarView === 'weekly'
                    ? 'bg-[var(--hc-primary)] text-[var(--hc-on-primary)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Weekly
              </button>
              <button
                type="button"
                aria-pressed={calendarView === 'monthly'}
                onClick={() => setCalendarView('monthly')}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  calendarView === 'monthly'
                    ? 'bg-[var(--hc-primary)] text-[var(--hc-on-primary)]'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Monthly
              </button>
            </div>

            {/* Period < / > Navigation */}
            <div
              role="group"
              aria-label="Navigate calendar period"
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-50 px-1.5 py-0.5"
            >
              <button
                type="button"
                aria-label="Previous period"
                onClick={() => shiftCalendarPeriod(-1)}
                className="rounded-full p-1 text-slate-600 hover:bg-slate-200/70"
              >
                <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <span className="hc-font-mono tabular-nums min-w-[110px] text-center text-xs font-semibold text-slate-900">
                {calendarDays.badge}
              </span>
              <button
                type="button"
                aria-label="Next period"
                onClick={() => shiftCalendarPeriod(1)}
                className="rounded-full p-1 text-slate-600 hover:bg-slate-200/70"
              >
                <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Dentist Filter Pills */}
        <div
          role="group"
          aria-label="Filter schedule by dentist"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            aria-pressed={dentistFilter === ''}
            onClick={() => setDentistFilter('')}
            className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
              dentistFilter === ''
                ? 'bg-[var(--hc-primary)] text-[var(--hc-on-primary)]'
                : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
            }`}
          >
            All Dentists
          </button>
          {providers.map((p) => {
            const active = dentistFilter === p.id
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={active}
                onClick={() => setDentistFilter(p.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? 'bg-[var(--hc-primary)] text-[var(--hc-on-primary)]'
                    : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                {p.name}
              </button>
            )
          })}
        </div>

        {/* Weekday Headers for Monthly View */}
        {calendarView === 'monthly' && (
          <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-bold uppercase text-slate-500">
            {DAYS_SHORT.map((day) => (
              <div key={day} className="py-1">
                {day}
              </div>
            ))}
          </div>
        )}

        {/* Calendar Grid */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {calendarDays.days.map(({ date, iso, inMonth }) => {
            const dayAppts = calendarByDate.get(iso) ?? []
            const isSelected = iso === selectedDate
            const isToday = iso === todayIso
            const maxVisible = calendarView === 'weekly' ? 4 : 2

            return (
              <button
                key={iso}
                type="button"
                onClick={() => {
                  setSelectedDate(iso)
                  setCalendarAnchorDate(parseIsoDateLocal(iso))
                }}
                className={`text-left rounded-xl p-2 flex flex-col gap-1.5 transition ${
                  calendarView === 'weekly' ? 'min-h-[130px]' : 'min-h-[88px]'
                } ${
                  !inMonth
                    ? 'border border-slate-100 bg-slate-50/40 opacity-50'
                    : isSelected
                      ? 'border-2 border-[var(--hc-primary)] bg-[var(--hc-secondary-container)]'
                      : isToday
                        ? 'border-2 border-[var(--hc-primary)] bg-slate-50'
                        : 'border border-slate-200 bg-slate-50 hover:border-slate-400'
                }`}
              >
                <div className="flex items-center justify-between gap-1 border-b border-slate-200/70 pb-1">
                  <span
                    className={`hc-font-mono tabular-nums text-[11px] font-bold uppercase ${
                      isToday || isSelected ? 'text-[var(--hc-primary)]' : 'text-slate-700'
                    }`}
                  >
                    {calendarView === 'weekly'
                      ? `${DAYS_SHORT[date.getDay()]} ${date.getDate()}`
                      : date.getDate()}
                  </span>
                  {isToday ? (
                    <span className="text-[10px] font-bold text-[var(--hc-primary)]">Today</span>
                  ) : dayAppts.length > 0 ? (
                    <span className="hc-font-mono tabular-nums text-[10px] text-slate-500">
                      {dayAppts.length}
                    </span>
                  ) : null}
                </div>

                <div className="flex flex-col gap-1">
                  {dayAppts.slice(0, maxVisible).map((appt, idx) => {
                    const name = appt.patient
                      ? `${appt.patient.first_name} ${appt.patient.last_name.slice(0, 1)}.`
                      : 'Visit'
                    const pillClass =
                      idx % 2 === 0
                        ? 'bg-[var(--hc-primary-container)] text-[var(--hc-on-primary-container)]'
                        : 'bg-amber-100 text-amber-900'
                    return (
                      <span
                        key={appt.id}
                        title={`${formatShortTime(appt.scheduled_start)} · ${name}${appt.dentist ? ` (${appt.dentist.name})` : ''}`}
                        className={`hc-font-mono tabular-nums truncate rounded-full px-2 py-0.5 text-[10px] font-semibold ${pillClass}`}
                      >
                        {formatShortTime(appt.scheduled_start)} · {name}
                      </span>
                    )
                  })}
                  {dayAppts.length > maxVisible && (
                    <span className="px-1 text-[10px] font-semibold text-slate-500">
                      +{dayAppts.length - maxVisible} more
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      </section>

      {/* Main Split: Daily Schedule Timeline + Live Walk-In Queue */}
      {appointmentsQuery.isLoading ? (
        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          <SkeletonBlock variant="rows" count={4} label="Loading clinic schedule…" />
          <SkeletonBlock
            variant="cards"
            count={2}
            gridClassName="grid-cols-1 gap-3"
            label="Loading walk-in queue…"
          />
        </div>
      ) : appointmentsQuery.isError && !usingOfflineCache ? (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          {appointmentsQuery.error instanceof Error
            ? appointmentsQuery.error.message
            : 'Unable to load clinic schedule.'}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          {/* Daily Schedule Timeline */}
          <section
            aria-label="Daily Schedule"
            className="rounded-xl border overflow-hidden"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-4 py-3"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div className="flex items-center gap-2">
                <CalendarClock
                  className="h-4 w-4"
                  style={{ color: 'var(--hc-primary)' }}
                  aria-hidden="true"
                />
                <h2 className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                  Daily Schedule · <span className="hc-font-mono tabular-nums">{selectedDate}</span>
                </h2>
              </div>
              <span
                className="hc-font-mono tabular-nums text-xs"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                {appointments.length} visits
              </span>
            </div>

            {appointments.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-medium" style={{ color: 'var(--hc-on-muted)' }}>
                  No appointments or walk-ins recorded for {selectedDate}.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(dentistFilter !== '' || statusFilter !== '' || visitTypeFilter !== '') && (
                    <button
                      type="button"
                      onClick={() => {
                        setDentistFilter('')
                        setStatusFilter('')
                        setVisitTypeFilter('')
                      }}
                      className="hc-btn-secondary rounded-lg px-3 py-1.5 text-xs font-semibold"
                    >
                      Clear Filters
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null)
                      setChairLabel('Chair 1')
                      setActiveForm('appointment')
                    }}
                    className="hc-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Schedule Appointment
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null)
                      setChairLabel('')
                      setActiveForm('walk_in')
                    }}
                    className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold"
                  >
                    <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
                    Queue Walk-In
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {appointments.map((appt) => {
                  const statusMeta = getStatusStyle(appt.status)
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
                            {appt.appointment_series_id && (
                              <span
                                data-testid="appointment-series-badge"
                                className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-800 ring-1 ring-indigo-200"
                              >
                                <Repeat className="h-2.5 w-2.5" aria-hidden="true" />
                                {appt.recurrence_rule
                                  ? appt.recurrence_rule.frequency === 'monthly'
                                    ? `Series · Every ${appt.recurrence_rule.interval}mo`
                                    : `Series · Every ${appt.recurrence_rule.interval}wk`
                                  : 'Recurring Series'}
                              </span>
                            )}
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
                              onClick={() => openEditAppointment(appt)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Reschedule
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
                            {appt.appointment_series_id && (
                              <button
                                type="button"
                                disabled={cancelSeriesMutation.isPending}
                                onClick={() =>
                                  cancelSeriesMutation.mutate(appt.appointment_series_id!)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                              >
                                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                                Cancel Future Series
                              </button>
                            )}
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
                              onClick={() => openEditAppointment(appt)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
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
                            {appt.appointment_series_id && (
                              <button
                                type="button"
                                disabled={cancelSeriesMutation.isPending}
                                onClick={() =>
                                  cancelSeriesMutation.mutate(appt.appointment_series_id!)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-800 hover:bg-indigo-100 disabled:opacity-60"
                              >
                                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
                                Cancel Future Series
                              </button>
                            )}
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
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${getStatusStyle(item.status).badgeClass}`}
                        >
                          {getStatusStyle(item.status).label}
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

      <AccessibleModal
        isOpen={Boolean(editingAppointment)}
        onClose={() => setEditingAppointment(null)}
        titleId="reschedule-appt-title"
        overlayClassName="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4"
      >
        {editingAppointment && (
          <div
            className="w-full max-w-lg rounded-2xl border p-5 shadow-xl space-y-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3
                  id="reschedule-appt-title"
                  className="text-base font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Edit / Reschedule Appointment
                </h3>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {editingAppointment.patient
                    ? `${editingAppointment.patient.first_name} ${editingAppointment.patient.last_name}`
                    : 'Assigned Patient'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAppointment(null)}
                aria-label="Close reschedule modal"
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg transition-colors hover:opacity-80"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault()
                updateApptMutation.mutate()
              }}
              className="space-y-3"
            >
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label
                    htmlFor="reschedule_date"
                    className="block text-xs font-medium"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    Date
                  </label>
                  <input
                    id="reschedule_date"
                    type="date"
                    required
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
                <div>
                  <label
                    htmlFor="reschedule_start"
                    className="block text-xs font-medium"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    Start
                  </label>
                  <input
                    id="reschedule_start"
                    type="time"
                    required
                    value={editStartTime}
                    onChange={(e) => setEditStartTime(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
                <div>
                  <label
                    htmlFor="reschedule_end"
                    className="block text-xs font-medium"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    End
                  </label>
                  <input
                    id="reschedule_end"
                    type="time"
                    required
                    value={editEndTime}
                    onChange={(e) => setEditEndTime(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="reschedule_dentist"
                    className="block text-xs font-medium"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    Dentist / Hygienist
                  </label>
                  <select
                    id="reschedule_dentist"
                    value={editDentistId}
                    onChange={(e) => setEditDentistId(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    <option value="">Unassigned</option>
                    {providers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label
                    htmlFor="reschedule_chair"
                    className="block text-xs font-medium"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    Chair Label
                  </label>
                  <input
                    id="reschedule_chair"
                    type="text"
                    value={editChairLabel}
                    onChange={(e) => setEditChairLabel(e.target.value)}
                    placeholder="e.g., Chair 2"
                    className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="reschedule_notes"
                  className="block text-xs font-medium"
                  style={{ color: 'var(--hc-on-muted)' }}
                >
                  Visit Notes
                </label>
                <textarea
                  id="reschedule_notes"
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingAppointment(null)}
                  className="hc-btn-secondary rounded-lg px-3 py-1.5 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateApptMutation.isPending}
                  className="hc-btn-primary rounded-lg px-4 py-1.5 text-xs font-semibold disabled:opacity-60"
                >
                  {updateApptMutation.isPending ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        )}
      </AccessibleModal>
    </div>
  )
}
