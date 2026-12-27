import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, CheckCircle2, Clock, Play, Smile, UserCheck } from 'lucide-react'
import { useState } from 'react'
import type { AppointmentStatus } from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import {
  fetchDentistAppointments,
  transitionDentistAppointmentStatus,
} from './dentistApi'
import {
  formatTimeRange,
  getAppointmentStatusStyle,
  getTodayIsoDate,
} from './dentistFormatters'

interface DentistScheduleSubViewProps {
  token: string
  clinicSlug: string
  currentUserId: string
  onOpenOdontogram: (patientId: string) => void
  onOpenPatient: (patientId: string) => void
}

type ScheduleScope = 'mine' | 'clinic'

export function DentistScheduleSubView({
  token,
  clinicSlug,
  currentUserId,
  onOpenOdontogram,
  onOpenPatient,
}: DentistScheduleSubViewProps) {
  const queryClient = useQueryClient()
  const [selectedDate, setSelectedDate] = useState<string>(() => getTodayIsoDate())
  const [scope, setScope] = useState<ScheduleScope>('mine')
  const [statusFeedback, setStatusFeedback] = useState<string | null>(null)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  const appointmentsQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'appointments', selectedDate, scope, currentUserId],
    queryFn: () =>
      fetchDentistAppointments(token, clinicSlug, {
        date: selectedDate,
        dentistUserId: scope === 'mine' ? currentUserId : null,
      }),
    enabled: Boolean(token && clinicSlug),
  })

  const transitionMutation = useMutation({
    mutationFn: ({
      appointmentId,
      status,
    }: {
      appointmentId: string
      status: AppointmentStatus
    }) => transitionDentistAppointmentStatus(token, clinicSlug, appointmentId, status),
    onSuccess: (result) => {
      setErrorBanner(null)
      setStatusFeedback(result.message || 'Appointment status updated.')
      void queryClient.invalidateQueries({ queryKey: ['dentist', clinicSlug] })
    },
    onError: (err: Error) => {
      setStatusFeedback(null)
      setErrorBanner(err.message || 'Unable to update appointment status.')
    },
  })

  const appointments = appointmentsQuery.data?.data ?? []
  const meta = appointmentsQuery.data?.meta

  return (
    <div className="space-y-5">
      {/* Header & Filters */}
      <section
        className="rounded-[16px] border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              className="hc-font-display text-2xl sm:text-3xl font-bold leading-tight"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              My Chair Schedule
            </h2>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Transition patients chairside and launch their 5-surface FDI odontogram in one tap.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
              <span>Date</span>
              <input
                type="date"
                aria-label="Schedule date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="hc-font-mono rounded-[10px] border px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => setSelectedDate(getTodayIsoDate())}
              className="hc-btn-secondary rounded-full px-3 py-1.5 text-xs font-bold"
            >
              Today
            </button>
          </div>
        </div>

        {/* Scope Toggle & Summary Counters */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div
            role="group"
            aria-label="Appointment scope filter"
            className="inline-flex items-center gap-1.5"
          >
            <button
              type="button"
              data-active={scope === 'mine' ? 'true' : 'false'}
              onClick={() => setScope('mine')}
              className="hc-pill-tab rounded-full border px-3.5 py-1.5 text-xs font-bold"
            >
              My Appointments
            </button>
            <button
              type="button"
              data-active={scope === 'clinic' ? 'true' : 'false'}
              onClick={() => setScope('clinic')}
              className="hc-pill-tab rounded-full border px-3.5 py-1.5 text-xs font-bold"
            >
              All Clinic Appointments
            </button>
          </div>

          {meta && (
            <div className="flex flex-wrap items-center gap-3 hc-font-mono text-xs tabular-nums" style={{ color: 'var(--hc-on-muted)' }}>
              <span>Total: {meta.total}</span>
              <span>In Chair: {meta.in_chair_count}</span>
              <span>Completed: {meta.completed_count}</span>
            </div>
          )}
        </div>
      </section>

      {appointmentsQuery.isError && (
        <div
          role="alert"
          className="rounded-[12px] border px-4 py-2.5 text-xs font-bold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          {appointmentsQuery.error instanceof Error
            ? appointmentsQuery.error.message
            : 'Unable to load schedule appointments.'}
        </div>
      )}

      {statusFeedback && (
        <div
          role="status"
          className="rounded-[12px] border px-4 py-2.5 text-xs font-bold"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            color: 'var(--hc-on-success-bg)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          {statusFeedback}
        </div>
      )}

      {errorBanner && (
        <div
          role="alert"
          className="rounded-[12px] border px-4 py-2.5 text-xs font-bold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          {errorBanner}
        </div>
      )}

      {/* Appointments List */}
      <section aria-label="Scheduled appointments" className="space-y-3">
        {appointmentsQuery.isLoading ? (
          <div
            className="rounded-[16px] border p-6 text-sm"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-muted)',
            }}
          >
            Loading appointments for {selectedDate}…
          </div>
        ) : appointments.length === 0 ? (
          <div
            className="rounded-[16px] border p-6 text-center space-y-2"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <CalendarDays
              className="mx-auto h-6 w-6"
              style={{ color: 'var(--hc-on-muted)' }}
              aria-hidden="true"
            />
            <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              No appointments found for {selectedDate}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              {scope === 'mine'
                ? 'Switch to All Clinic Appointments or pick another date.'
                : 'No clinic visits scheduled for this date.'}
            </p>
          </div>
        ) : (
          appointments.map((appt) => {
            const badge = getAppointmentStatusStyle(appt.status)
            const patientName = appt.patient
              ? `${appt.patient.first_name} ${appt.patient.last_name}`.trim()
              : 'Patient'
            const allergies = appt.patient?.life_threatening_allergies ?? []
            const isUpdating =
              transitionMutation.isPending &&
              transitionMutation.variables?.appointmentId === appt.id

            return (
              <article
                key={appt.id}
                className="rounded-[16px] border p-4 sm:p-5 space-y-3"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="hc-font-mono inline-flex items-center gap-1 text-xs font-bold tabular-nums"
                        style={{ color: 'var(--hc-primary)' }}
                      >
                        <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                      </span>
                      <span
                        className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: badge.bg, color: badge.fg }}
                      >
                        {badge.label}
                      </span>
                      {appt.chair_label && (
                        <span
                          className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            backgroundColor: 'var(--hc-surface-mid)',
                            color: 'var(--hc-on-surface)',
                          }}
                        >
                          {appt.chair_label}
                        </span>
                      )}
                      {appt.visit_type === 'walk_in' && (
                        <span
                          className="rounded-full px-2 py-0.5 text-[11px] font-bold uppercase"
                          style={{
                            backgroundColor: 'var(--hc-tertiary-container)',
                            color: 'var(--hc-tertiary)',
                          }}
                        >
                          Walk-In
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenPatient(appt.patient_id)}
                        className="hc-font-display text-xl font-bold text-left hover:underline"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {patientName}
                      </button>
                      {appt.dentist?.name && (
                        <span className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                          Provider: {appt.dentist.name}
                        </span>
                      )}
                    </div>

                    {appt.notes && (
                      <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
                        {appt.notes}
                      </p>
                    )}

                    {allergies.length > 0 && (
                      <div className="pt-1">
                        <AllergyAlertBanner allergies={allergies} compact />
                      </div>
                    )}
                  </div>

                  {/* Quick Chairside Transitions + Odontogram Shortcut */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {appt.status === 'scheduled' && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() =>
                          transitionMutation.mutate({
                            appointmentId: appt.id,
                            status: 'checked_in',
                          })
                        }
                        className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        Check In
                      </button>
                    )}

                    {(appt.status === 'scheduled' || appt.status === 'checked_in') && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() =>
                          transitionMutation.mutate({
                            appointmentId: appt.id,
                            status: 'in_chair',
                          })
                        }
                        className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <Play className="h-3.5 w-3.5" aria-hidden="true" />
                        In Chair
                      </button>
                    )}

                    {appt.status === 'in_chair' && (
                      <button
                        type="button"
                        disabled={isUpdating}
                        onClick={() =>
                          transitionMutation.mutate({
                            appointmentId: appt.id,
                            status: 'completed',
                          })
                        }
                        className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-50"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Complete
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onOpenOdontogram(appt.patient_id)}
                      className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                    >
                      <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Odontogram
                    </button>
                  </div>
                </div>
              </article>
            )
          })
        )}
      </section>
    </div>
  )
}
