import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Ban,
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Mail,
  MessageSquare,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import {
  ApiRequestError,
  apiRequest,
  cancelReminder,
  createReminder,
  fetchAppointments,
  fetchPatients,
  fetchReminders,
  sendReminderNow,
} from '../../lib/api'
import type {
  ReminderChannel,
  ReminderRecord,
  ReminderStatus,
  ReminderType,
} from '../../types/api'

interface RemindersQueueViewProps {
  token: string
  clinicSlug: string
  clinicName: string
}

const TYPE_OPTIONS: { value: ReminderType | 'all'; label: string; shortLabel: string }[] = [
  { value: 'all', label: 'All Types', shortLabel: 'All' },
  { value: 'appointment_24h', label: '24h Appointment', shortLabel: '24h Appt' },
  { value: 'recall_6m', label: '6-Month Recall', shortLabel: '6m Recall' },
  { value: 'braces_adjustment', label: 'Braces Adjustment', shortLabel: 'Braces' },
]

const STATUS_OPTIONS: { value: ReminderStatus | 'all'; label: string }[] = [
  { value: 'all', label: 'All Statuses' },
  { value: 'pending', label: 'Pending' },
  { value: 'queued', label: 'Queued' },
  { value: 'sent', label: 'Sent' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
]

const CHANNEL_OPTIONS: { value: ReminderChannel | 'all'; label: string }[] = [
  { value: 'all', label: 'All Channels' },
  { value: 'email', label: 'Email' },
  { value: 'sms', label: 'SMS' },
]

function toLocalDateTimeInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function defaultScheduledForForType(type: ReminderType): string {
  const now = new Date()
  if (type === 'recall_6m') {
    const next = new Date(now)
    next.setMonth(next.getMonth() + 6)
    next.setHours(9, 0, 0, 0)
    return toLocalDateTimeInput(next)
  }
  if (type === 'braces_adjustment') {
    const next = new Date(now)
    next.setDate(next.getDate() + 28)
    next.setHours(9, 0, 0, 0)
    return toLocalDateTimeInput(next)
  }
  const tomorrow = new Date(now)
  tomorrow.setDate(tomorrow.getDate() + 1)
  tomorrow.setHours(9, 0, 0, 0)
  return toLocalDateTimeInput(tomorrow)
}

function formatDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function typeLabel(type: ReminderType): string {
  switch (type) {
    case 'appointment_24h':
      return '24h Appointment'
    case 'recall_6m':
      return '6-Month Recall'
    case 'braces_adjustment':
      return 'Braces Adjustment'
  }
}

function typeBadgeClasses(type: ReminderType): string {
  switch (type) {
    case 'appointment_24h':
      return 'bg-sky-50 text-sky-800 ring-1 ring-sky-200'
    case 'recall_6m':
      return 'bg-teal-50 text-teal-800 ring-1 ring-teal-200'
    case 'braces_adjustment':
      return 'bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200'
  }
}

function statusBadgeClasses(status: ReminderStatus): string {
  switch (status) {
    case 'sent':
      return 'bg-emerald-100 text-emerald-800'
    case 'queued':
      return 'bg-sky-100 text-sky-800'
    case 'pending':
      return 'bg-amber-100 text-amber-900'
    case 'failed':
      return 'bg-red-100 text-red-800'
    case 'cancelled':
      return 'bg-slate-200 text-slate-600'
  }
}

export function RemindersQueueView({
  token,
  clinicSlug,
  clinicName,
}: RemindersQueueViewProps) {
  const queryClient = useQueryClient()

  // Filter state
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [typeFilter, setTypeFilter] = useState<ReminderType | 'all'>('all')
  const [statusFilter, setStatusFilter] = useState<ReminderStatus | 'all'>('all')
  const [channelFilter, setChannelFilter] = useState<ReminderChannel | 'all'>('all')

  // UI feedback
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [actioningId, setActioningId] = useState<string | null>(null)

  // Create form state
  const [patientId, setPatientId] = useState('')
  const [appointmentId, setAppointmentId] = useState('')
  const [reminderType, setReminderType] = useState<ReminderType>('appointment_24h')
  const [channel, setChannel] = useState<ReminderChannel>('email')
  const [scheduledFor, setScheduledFor] = useState<string>(() =>
    defaultScheduledForForType('appointment_24h'),
  )
  const [message, setMessage] = useState('')

  const {
    data: remindersData,
    isLoading,
    isError,
    error,
    isFetching,
  } = useQuery({
    queryKey: ['clinic', clinicSlug, 'reminders', debouncedSearch, typeFilter, statusFilter, channelFilter],
    queryFn: () =>
      fetchReminders(token, clinicSlug, {
        q: debouncedSearch,
        type: typeFilter,
        status: statusFilter,
        channel: channelFilter,
      }),
  })

  const { data: patientsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', 'reminders-select'],
    queryFn: () => fetchPatients(token, clinicSlug, { archived: 'exclude' }),
  })

  const patients = patientsData?.data ?? []
  const effectivePatientId = patientId || patients[0]?.id || ''
  const selectedPatient = patients.find((p) => p.id === effectivePatientId) ?? null

  const { data: patientAppointmentsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'appointments', 'reminders-select', effectivePatientId],
    queryFn: () => fetchAppointments(token, clinicSlug, { patient_id: effectivePatientId }),
    enabled: Boolean(showCreateForm && effectivePatientId),
  })

  const patientAppointments = patientAppointmentsData?.data ?? []

  const reminders = remindersData?.data ?? []
  const meta = remindersData?.meta ?? {
    total: 0,
    pending_count: 0,
    queued_count: 0,
    sent_count: 0,
    failed_count: 0,
    cancelled_count: 0,
    due_pending_count: 0,
  }

  const createMutation = useMutation({
    mutationFn: () => {
      if (!effectivePatientId) {
        throw new Error('Please select a patient.')
      }
      const parsedDate = new Date(scheduledFor)
      if (Number.isNaN(parsedDate.getTime())) {
        throw new Error('Please choose a valid date and time.')
      }

      return createReminder(token, clinicSlug, {
        patient_id: effectivePatientId,
        appointment_id: appointmentId || null,
        type: reminderType,
        channel,
        scheduled_for: parsedDate.toISOString(),
        message: message.trim() ? message.trim() : null,
      })
    },
    onSuccess: (res) => {
      setNotice(res.message)
      setErrorMsg(null)
      setMessage('')
      setAppointmentId('')
      setShowCreateForm(false)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
    },
    onError: (err) => {
      setNotice(null)
      if (err instanceof ApiRequestError) {
        const firstFieldErr = Object.values(err.errors)[0]?.[0]
        setErrorMsg(firstFieldErr ?? err.message)
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to schedule reminder.')
      }
    },
  })

  const sendNowMutation = useMutation({
    mutationFn: (reminderId: string) => {
      setActioningId(reminderId)
      return sendReminderNow(token, clinicSlug, reminderId)
    },
    onSuccess: (res) => {
      setNotice(res.message)
      setErrorMsg(null)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof Error ? err.message : 'Failed to queue reminder for sending.')
    },
    onSettled: () => {
      setActioningId(null)
    },
  })

  const cancelMutation = useMutation({
    mutationFn: (reminderId: string) => {
      setActioningId(reminderId)
      return cancelReminder(token, clinicSlug, reminderId)
    },
    onSuccess: (res) => {
      setNotice(res.message)
      setErrorMsg(null)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof Error ? err.message : 'Failed to cancel reminder.')
    },
    onSettled: () => {
      setActioningId(null)
    },
  })

  const dispatchPendingMutation = useMutation({
    mutationFn: () =>
      apiRequest<{ message?: string; dispatched_count?: number; reminder_ids?: string[] }>(
        '/api/v1/reminders/dispatch-pending',
        {
          method: 'POST',
          token,
          clinicSlug,
          body: { include_future: true },
        },
      ),
    onSuccess: (res) => {
      const count = res.dispatched_count
      setNotice(
        res.message ??
          (typeof count === 'number'
            ? `Dispatched ${count} pending reminder${count === 1 ? '' : 's'}.`
            : 'Dispatched pending reminders.'),
      )
      setErrorMsg(null)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to dispatch pending SMS reminders.',
      )
    },
  })

  function handleTypeSelectChange(nextType: ReminderType) {
    setReminderType(nextType)
    setScheduledFor(defaultScheduledForForType(nextType))
  }

  function handlePatientChange(nextPatientId: string) {
    setPatientId(nextPatientId)
    setAppointmentId('')
  }

  function handleSubmitCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setNotice(null)
    setErrorMsg(null)
    createMutation.mutate()
  }

  function canSendNow(r: ReminderRecord): boolean {
    return r.status === 'pending' || r.status === 'failed'
  }

  function canCancel(r: ReminderRecord): boolean {
    return r.status === 'pending' || r.status === 'queued' || r.status === 'failed'
  }

  const missingEmailWarning =
    channel === 'email' && selectedPatient !== null && !selectedPatient.email

  return (
    <div className="mt-6 space-y-6">
      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-amber-900">
            <span>Pending</span>
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-amber-950">
            {meta.pending_count}
          </p>
          <p className="text-[11px] text-amber-800">
            {meta.due_pending_count > 0
              ? `${meta.due_pending_count} due for dispatch`
              : 'All scheduled ahead'}
          </p>
        </div>

        <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-sky-900">
            <span>Queued (Redis)</span>
            <Send className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-sky-950">
            {meta.queued_count}
          </p>
          <p className="text-[11px] text-sky-800">Awaiting worker delivery</p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-emerald-900">
            <span>Sent</span>
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-emerald-950">
            {meta.sent_count}
          </p>
          <p className="text-[11px] text-emerald-800">Delivered via Mail / SMS</p>
        </div>

        <div className="rounded-xl border border-red-200 bg-red-50/70 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-red-900">
            <span>Failed</span>
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-red-950">
            {meta.failed_count}
          </p>
          <p className="text-[11px] text-red-800">Retryable from queue</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-700">
            <span>Cancelled</span>
            <Ban className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <p className="hc-font-mono tabular-nums mt-1 text-2xl font-bold text-slate-900">
            {meta.cancelled_count}
          </p>
          <p className="text-[11px] text-slate-500">Skipped by scheduler</p>
        </div>
      </div>

      {/* Notices & Errors */}
      {notice && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notification"
            className="text-emerald-700 hover:text-emerald-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            aria-label="Dismiss error"
            className="text-red-700 hover:text-red-900"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Toolbar: Type Tabs + Search + Dropdowns + Create Button */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter by reminder type">
            {TYPE_OPTIONS.map((opt) => {
              const active = typeFilter === opt.value
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTypeFilter(opt.value)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-slate-900 text-white'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={dispatchPendingMutation.isPending || meta.pending_count === 0}
              onClick={() => dispatchPendingMutation.mutate()}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-50"
            >
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              {dispatchPendingMutation.isPending
                ? 'Dispatching…'
                : `Send ${meta.pending_count} Pending SMS`}
            </button>

            <button
              type="button"
              onClick={() =>
                queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'reminders'] })
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => {
                setShowCreateForm((prev) => !prev)
                setErrorMsg(null)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {showCreateForm ? 'Close Form' : 'Schedule Reminder'}
            </button>
          </div>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-[1fr_170px_160px]">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <label htmlFor="reminder_search" className="sr-only">
              Search reminders by patient or message
            </label>
            <input
              id="reminder_search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search patient name, phone, email, or message…"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400"
            />
          </div>

          <div>
            <label htmlFor="reminder_status_filter" className="sr-only">
              Filter by status
            </label>
            <select
              id="reminder_status_filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ReminderStatus | 'all')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="reminder_channel_filter" className="sr-only">
              Filter by channel
            </label>
            <select
              id="reminder_channel_filter"
              value={channelFilter}
              onChange={(e) => setChannelFilter(e.target.value as ReminderChannel | 'all')}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800"
            >
              {CHANNEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Create Reminder Form */}
      {showCreateForm && (
        <form
          onSubmit={handleSubmitCreate}
          className="rounded-2xl border border-slate-200 bg-slate-50/80 p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Schedule New Patient Reminder — {clinicName}
              </h2>
              <p className="text-xs text-slate-600">
                Due reminders are dispatched automatically every 5 minutes via Redis queues or immediately with Send Now.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              aria-label="Close reminder form"
              className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="reminder_patient" className="block text-xs font-semibold text-slate-800">
                Patient
              </label>
              <select
                id="reminder_patient"
                required
                value={effectivePatientId}
                onChange={(e) => handlePatientChange(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {patients.length === 0 ? (
                  <option value="">No active patients found</option>
                ) : (
                  patients.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.first_name} {p.last_name} ({p.phone}
                      {p.email ? ` · ${p.email}` : ' · no email'})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label htmlFor="reminder_type" className="block text-xs font-semibold text-slate-800">
                Reminder Type
              </label>
              <select
                id="reminder_type"
                value={reminderType}
                onChange={(e) => handleTypeSelectChange(e.target.value as ReminderType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="appointment_24h">24h Appointment Reminder</option>
                <option value="recall_6m">6-Month Preventive Recall</option>
                <option value="braces_adjustment">Orthodontic Braces Adjustment</option>
              </select>
            </div>

            <div>
              <label htmlFor="reminder_channel" className="block text-xs font-semibold text-slate-800">
                Delivery Channel
              </label>
              <select
                id="reminder_channel"
                value={channel}
                onChange={(e) => setChannel(e.target.value as ReminderChannel)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="email">Email (Laravel Mail / Mailpit)</option>
                <option value="sms">SMS (Pluggable PH SMS Transport)</option>
              </select>
              {missingEmailWarning && (
                <p className="mt-1 text-xs text-amber-800">
                  Note: {selectedPatient.first_name} has no email address on file; Email delivery will fail unless updated or switched to SMS.
                </p>
              )}
            </div>

            <div>
              <label htmlFor="reminder_scheduled_for" className="block text-xs font-semibold text-slate-800">
                Scheduled For
              </label>
              <input
                id="reminder_scheduled_for"
                type="datetime-local"
                required
                value={scheduledFor}
                onChange={(e) => setScheduledFor(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="reminder_appointment" className="block text-xs font-semibold text-slate-800">
                Linked Appointment (optional)
              </label>
              <select
                id="reminder_appointment"
                value={appointmentId}
                onChange={(e) => setAppointmentId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                <option value="">No linked appointment (standalone recall / follow-up)</option>
                {patientAppointments.map((appt) => (
                  <option key={appt.id} value={appt.id}>
                    {formatDateTime(appt.scheduled_start)} · {appt.status.replace('_', ' ')}
                    {appt.chair_label ? ` (${appt.chair_label})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="reminder_message" className="block text-xs font-semibold text-slate-800">
                Custom Message (optional)
              </label>
              <textarea
                id="reminder_message"
                rows={3}
                maxLength={2000}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Leave blank to use NgitiTap's clinic-branded default template for this reminder type."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending || !effectivePatientId}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              {createMutation.isPending ? 'Scheduling…' : 'Create Reminder'}
            </button>
          </div>
        </form>
      )}

      {/* Reminder Queue List */}
      {isLoading ? (
        <SkeletonBlock variant="rows" count={4} label="Loading clinic reminders..." />
      ) : isError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          {error instanceof Error ? error.message : 'Unable to load reminders.'}
        </div>
      ) : reminders.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-10 text-center space-y-3">
          <CalendarClock className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">No reminders match the current filters</p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            Schedule a 24-hour appointment notice, 6-month preventive recall, or orthodontic braces adjustment reminder to start tracking deliveries.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {(search || typeFilter !== 'all' || statusFilter !== 'all' || channelFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('')
                  setTypeFilter('all')
                  setStatusFilter('all')
                  setChannelFilter('all')
                }}
                className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
              >
                Clear Filters
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(true)
                setErrorMsg(null)
              }}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Create First Reminder
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {reminders.map((reminder) => {
            const busy = actioningId === reminder.id && (sendNowMutation.isPending || cancelMutation.isPending)
            const recipient =
              reminder.channel === 'email'
                ? reminder.patient?.email || 'No email on file'
                : reminder.patient?.phone || 'No phone on file'

            return (
              <article
                key={reminder.id}
                className="rounded-xl border border-slate-200 bg-white p-4 transition hover:border-slate-300"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {reminder.patient
                          ? `${reminder.patient.first_name} ${reminder.patient.last_name}`
                          : 'Unknown Patient'}
                      </span>

                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${typeBadgeClasses(reminder.type)}`}
                      >
                        {typeLabel(reminder.type)}
                      </span>

                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold uppercase text-slate-700">
                        {reminder.channel === 'email' ? (
                          <Mail className="h-3 w-3" aria-hidden="true" />
                        ) : (
                          <MessageSquare className="h-3 w-3" aria-hidden="true" />
                        )}
                        {reminder.channel}
                      </span>

                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${statusBadgeClasses(reminder.status)}`}
                      >
                        {reminder.status}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600">
                      <span className="font-medium text-slate-700">Recipient:</span>{' '}
                      <span className="hc-font-mono tabular-nums">{recipient}</span>
                      {' · '}
                      <span className="font-medium text-slate-700">Scheduled:</span>{' '}
                      <span className="hc-font-mono tabular-nums">
                        {formatDateTime(reminder.scheduled_for)}
                      </span>
                      {reminder.sent_at && (
                        <>
                          {' · '}
                          <span className="font-medium text-emerald-700">Sent:</span>{' '}
                          <span className="hc-font-mono tabular-nums">
                            {formatDateTime(reminder.sent_at)}
                          </span>
                        </>
                      )}
                    </p>

                    {reminder.appointment && (
                      <p className="text-xs text-teal-800">
                        Linked appointment:{' '}
                        <span className="hc-font-mono tabular-nums">
                          {formatDateTime(reminder.appointment.scheduled_start)}
                        </span>
                        {reminder.appointment.chair_label ? ` · ${reminder.appointment.chair_label}` : ''}
                      </p>
                    )}

                    {reminder.message && (
                      <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 border border-slate-100">
                        {reminder.message}
                      </p>
                    )}

                    {reminder.status === 'failed' && reminder.failure_reason && (
                      <p
                        role="alert"
                        className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800 border border-red-200"
                      >
                        <strong>Delivery error:</strong> {reminder.failure_reason}
                      </p>
                    )}
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-2 shrink-0">
                    {canSendNow(reminder) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => sendNowMutation.mutate(reminder.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" aria-hidden="true" />
                        {reminder.status === 'failed' ? 'Retry Now' : 'Send Now'}
                      </button>
                    )}

                    {canCancel(reminder) && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => cancelMutation.mutate(reminder.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                        Cancel
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
