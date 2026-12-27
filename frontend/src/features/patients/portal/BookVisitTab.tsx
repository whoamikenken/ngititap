import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, CalendarPlus, Clock, Stethoscope } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { ApiRequestError } from '../../../lib/api'
import { bookPatientPortalAppointment, fetchClinicDentists } from './types'

interface BookVisitTabProps {
  token: string
  clinicSlug: string
  clinicName: string
  onBooked: (confirmationMessage: string) => void
}

const PRESET_TIME_SLOTS = [
  { value: '09:00', label: '09:00 AM' },
  { value: '10:00', label: '10:00 AM' },
  { value: '11:00', label: '11:00 AM' },
  { value: '13:00', label: '01:00 PM' },
  { value: '14:00', label: '02:00 PM' },
  { value: '15:00', label: '03:00 PM' },
  { value: '16:00', label: '04:00 PM' },
  { value: '17:00', label: '05:00 PM' },
] as const

const SLOT_DURATION_MINUTES = 45

function defaultTomorrowDate(): string {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
  const year = tomorrow.getFullYear()
  const month = String(tomorrow.getMonth() + 1).padStart(2, '0')
  const day = String(tomorrow.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function buildIsoSlot(dateStr: string, timeStr: string): { startIso: string; endIso: string } | null {
  if (!dateStr || !timeStr) return null
  const start = new Date(`${dateStr}T${timeStr}:00`)
  if (Number.isNaN(start.getTime())) return null
  const end = new Date(start.getTime() + SLOT_DURATION_MINUTES * 60 * 1000)
  return {
    startIso: start.toISOString(),
    endIso: end.toISOString(),
  }
}

export function BookVisitTab({ token, clinicSlug, clinicName, onBooked }: BookVisitTabProps) {
  const queryClient = useQueryClient()
  const [date, setDate] = useState<string>(() => defaultTomorrowDate())
  const [timeSlot, setTimeSlot] = useState<string>('10:00')
  const [dentistUserId, setDentistUserId] = useState<string>('')
  const [notes, setNotes] = useState<string>('')
  const [formError, setFormError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})

  const dentistsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'dentists'],
    queryFn: () => fetchClinicDentists(token, clinicSlug),
  })

  const slotPreview = useMemo(() => buildIsoSlot(date, timeSlot), [date, timeSlot])

  const bookMutation = useMutation({
    mutationFn: () => {
      const slot = buildIsoSlot(date, timeSlot)
      if (!slot) {
        throw new Error('Please choose a valid appointment date and time slot.')
      }
      return bookPatientPortalAppointment(token, clinicSlug, {
        scheduled_start: slot.startIso,
        scheduled_end: slot.endIso,
        dentist_user_id: dentistUserId || null,
        notes: notes.trim() || null,
      })
    },
    onMutate: () => {
      setFormError(null)
      setFieldErrors({})
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patient', 'me', 'appointments'],
      })
      onBooked(res.message || 'Appointment booked successfully.')
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setFormError(err.message)
        setFieldErrors(err.errors)
      } else {
        setFormError(err instanceof Error ? err.message : 'Unable to book your appointment.')
      }
    },
  })

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    bookMutation.mutate()
  }

  const dentists = dentistsQuery.data?.data ?? []

  return (
    <form onSubmit={handleSubmit} className="hc-card p-5 sm:p-6 space-y-6">
      <div>
        <p
          className="text-xs font-semibold uppercase tracking-[0.14em]"
          style={{ color: 'var(--hc-secondary)' }}
        >
          Self-Service Booking · {clinicName}
        </p>
        <h2
          className="hc-font-display mt-1 text-2xl font-semibold"
          style={{ color: 'var(--hc-on-surface)' }}
        >
          Book a Dental Visit
        </h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
          Select your preferred date, 45-minute appointment slot, and dentist. You can cancel
          scheduled visits anytime from Home &amp; Schedule.
        </p>
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-2xl p-4 text-sm space-y-1"
          style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
        >
          <p className="flex items-center gap-2 font-semibold">
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {formError}
          </p>
          {Object.entries(fieldErrors).map(([field, messages]) => (
            <p key={field} className="text-xs pl-6">
              {messages.join(' ')}
            </p>
          ))}
        </div>
      )}

      <div className="grid gap-5 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="book-visit-date"
            className="block text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Preferred Date
          </label>
          <input
            id="book-visit-date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="hc-font-mono w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="book-visit-dentist"
            className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
            Preferred Dentist
          </label>
          <select
            id="book-visit-dentist"
            value={dentistUserId}
            onChange={(e) => setDentistUserId(e.target.value)}
            className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <option value="">Any available dentist</option>
            {dentists.map((dentist) => (
              <option key={dentist.user_id} value={dentist.user_id}>
                {dentist.name}
                {dentist.specialty ? ` — ${dentist.specialty}` : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Time Slot Selector */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor="book-visit-time"
            className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Time Slot ({SLOT_DURATION_MINUTES} mins)
          </label>
          <input
            id="book-visit-time"
            type="time"
            required
            value={timeSlot}
            onChange={(e) => setTimeSlot(e.target.value)}
            className="hc-font-mono rounded-lg border px-2.5 py-1 text-xs"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {PRESET_TIME_SLOTS.map((slot) => (
            <button
              key={slot.value}
              type="button"
              data-active={timeSlot === slot.value ? 'true' : 'false'}
              onClick={() => setTimeSlot(slot.value)}
              className="hc-pill-tab hc-font-mono rounded-xl border px-3 py-2 text-xs font-semibold"
            >
              {slot.label}
            </button>
          ))}
        </div>
      </div>

      {/* Visit Notes */}
      <div className="space-y-1.5">
        <label
          htmlFor="book-visit-notes"
          className="block text-xs font-semibold uppercase tracking-wider"
          style={{ color: 'var(--hc-on-muted)' }}
        >
          Reason for Visit / Notes (Optional)
        </label>
        <textarea
          id="book-visit-notes"
          rows={3}
          maxLength={2000}
          placeholder="e.g., Routine oral prophylaxis, tooth sensitivity on upper right molar…"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          className="w-full rounded-xl border px-3.5 py-2.5 text-sm"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        />
      </div>

      {slotPreview && (
        <div
          className="rounded-xl px-4 py-3 text-xs"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            border: '1px solid var(--hc-outline)',
            color: 'var(--hc-on-muted)',
          }}
        >
          Selected slot:{' '}
          <strong className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
            {date} · {timeSlot} ({SLOT_DURATION_MINUTES} mins)
          </strong>
        </div>
      )}

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={bookMutation.isPending}
          className="hc-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold sm:w-auto disabled:opacity-60"
        >
          <CalendarPlus className="h-4 w-4" aria-hidden="true" />
          {bookMutation.isPending ? 'Booking Visit…' : 'Confirm Appointment'}
        </button>
      </div>
    </form>
  )
}
