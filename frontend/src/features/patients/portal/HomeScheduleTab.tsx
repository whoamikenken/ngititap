import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Calendar,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileImage,
  Phone,
  ShieldCheck,
  Stethoscope,
  UserRound,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { SkeletonBlock } from '../../../components/SkeletonBlock'
import type { PatientRecord } from '../../../types/api'
import {
  type PatientPortalAppointment,
  type PatientPortalTab,
  cancelPatientPortalAppointment,
  fetchPatientPortalAppointments,
  formatTimeRange,
  humanizeCode,
} from './types'

interface HomeScheduleTabProps {
  token: string
  clinicSlug: string
  clinicName: string
  patient: PatientRecord
  statusBanner?: string | null
  onDismissBanner?: () => void
  onNavigateTab: (tab: PatientPortalTab) => void
}

function AppointmentStatusBadge({ status }: { status: PatientPortalAppointment['status'] }) {
  const styles: Record<PatientPortalAppointment['status'], { bg: string; color: string }> = {
    pending_approval: { bg: 'var(--hc-warning-bg)', color: 'var(--hc-on-warning-bg)' },
    scheduled: { bg: 'var(--hc-primary-container)', color: 'var(--hc-on-primary-container)' },
    checked_in: { bg: 'var(--hc-warning-bg)', color: 'var(--hc-on-warning-bg)' },
    in_chair: { bg: 'var(--hc-secondary-container)', color: 'var(--hc-on-secondary-container)' },
    completed: { bg: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)' },
    cancelled: { bg: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' },
    no_show: { bg: 'var(--hc-surface-high)', color: 'var(--hc-on-muted)' },
  }
  const style = styles[status] ?? styles.scheduled

  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{ backgroundColor: style.bg, color: style.color }}
    >
      {humanizeCode(status)}
    </span>
  )
}

export function HomeScheduleTab({
  token,
  clinicSlug,
  clinicName,
  patient,
  statusBanner,
  onDismissBanner,
  onNavigateTab,
}: HomeScheduleTabProps) {
  const queryClient = useQueryClient()
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null)
  const [cancellingId, setCancellingId] = useState<string | null>(null)

  const appointmentsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'patient', 'me', 'appointments'],
    queryFn: () => fetchPatientPortalAppointments(token, clinicSlug),
  })

  const cancelMutation = useMutation({
    mutationFn: (appointmentId: string) =>
      cancelPatientPortalAppointment(token, clinicSlug, appointmentId),
    onMutate: (appointmentId) => {
      setCancellingId(appointmentId)
      setCancelError(null)
      setCancelSuccess(null)
    },
    onSuccess: (res) => {
      setCancelSuccess(res.message || 'Appointment cancelled.')
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patient', 'me', 'appointments'],
      })
    },
    onError: (err) => {
      setCancelError(err instanceof Error ? err.message : 'Unable to cancel appointment.')
    },
    onSettled: () => {
      setCancellingId(null)
    },
  })

  const upcoming = appointmentsQuery.data?.upcoming ?? []
  const past = appointmentsQuery.data?.past ?? []
  const nextAppointment = upcoming[0] ?? null
  const latestConsent = patient.consents[0] ?? null

  return (
    <div className="space-y-6">
      {statusBanner && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            color: 'var(--hc-on-success-bg)',
          }}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            {statusBanner}
          </span>
          {onDismissBanner && (
            <button
              type="button"
              onClick={onDismissBanner}
              className="text-xs font-semibold underline opacity-80 hover:opacity-100"
            >
              Dismiss
            </button>
          )}
        </div>
      )}

      {cancelSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            color: 'var(--hc-on-success-bg)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          {cancelSuccess}
        </div>
      )}

      {cancelError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {cancelError}
        </div>
      )}

      {/* Editorial Welcome & Consent Compliance Card */}
      <section className="hc-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <p
              className="text-xs font-semibold uppercase tracking-[0.14em]"
              style={{ color: 'var(--hc-secondary)' }}
            >
              Welcome back to {clinicName}
            </p>
            <h2
              className="hc-font-display mt-1 text-2xl font-semibold tracking-tight"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Good day, {patient.first_name}
            </h2>
            <p className="mt-1 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Manage your upcoming visits, review your treatment plan, and access your secure
              clinical records.
            </p>
          </div>

          <div className="shrink-0">
            {latestConsent ? (
              <div
                className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-success-bg)',
                  color: 'var(--hc-on-success-bg)',
                }}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>RA 10173 Consent ({latestConsent.consent_version}) recorded</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onNavigateTab('consents')}
                className="inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-warning-bg)',
                  color: 'var(--hc-on-warning-bg)',
                }}
              >
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Complete RA 10173 Consent</span>
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Next Upcoming Appointment Highlight */}
      <section
        aria-label="Next upcoming appointment"
        className="rounded-2xl p-5 sm:p-6"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          border: '1px solid var(--hc-outline)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <p
            className="text-xs font-semibold uppercase tracking-[0.14em]"
            style={{ color: 'var(--hc-primary)' }}
          >
            Next Upcoming Visit
          </p>
          {nextAppointment && <AppointmentStatusBadge status={nextAppointment.status} />}
        </div>

        {appointmentsQuery.isLoading ? (
          <SkeletonBlock
            variant="block"
            itemHeightClassName="h-24"
            className="mt-3"
            label="Loading your schedule…"
          />
        ) : nextAppointment ? (
          <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-1.5 min-w-0">
              <p
                className="hc-font-mono text-base font-semibold sm:text-lg"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {formatTimeRange(nextAppointment.scheduled_start, nextAppointment.scheduled_end)}
              </p>
              <p
                className="flex items-center gap-2 text-sm"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <Stethoscope className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {nextAppointment.dentist?.name ?? 'Clinic Dental Team'}
                  {nextAppointment.dentist?.specialty
                    ? ` · ${nextAppointment.dentist.specialty}`
                    : ''}
                </span>
              </p>
              {nextAppointment.chair_label && (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Chair: <strong className="hc-font-mono">{nextAppointment.chair_label}</strong>
                </p>
              )}
              {nextAppointment.notes && (
                <p className="text-sm italic" style={{ color: 'var(--hc-on-muted)' }}>
                  “{nextAppointment.notes}”
                </p>
              )}
            </div>

            {nextAppointment.can_cancel && (
              <button
                type="button"
                disabled={cancelMutation.isPending && cancellingId === nextAppointment.id}
                onClick={() => cancelMutation.mutate(nextAppointment.id)}
                className="hc-btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                {cancelMutation.isPending && cancellingId === nextAppointment.id
                  ? 'Cancelling…'
                  : 'Cancel Visit'}
              </button>
            )}
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              You have no upcoming dental visits scheduled yet.
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('book')}
              className="hc-btn-primary inline-flex shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold"
            >
              <CalendarPlus className="h-4 w-4" aria-hidden="true" />
              Book a Visit
            </button>
          </div>
        )}
      </section>

      {/* Quick Action Cards */}
      <section aria-label="Quick actions" className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigateTab('book')}
          className="hc-card group flex items-start gap-3 p-4 text-left transition-colors hover:opacity-95"
        >
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              color: 'var(--hc-on-primary-container)',
            }}
          >
            <CalendarPlus className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span
              className="block text-sm font-semibold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Book a Visit
            </span>
            <span className="mt-0.5 block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Pick a date, time slot &amp; dentist
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('files')}
          className="hc-card group flex items-start gap-3 p-4 text-left transition-colors hover:opacity-95"
        >
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--hc-secondary-container)',
              color: 'var(--hc-on-secondary-container)',
            }}
          >
            <FileImage className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span
              className="block text-sm font-semibold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              View X-Rays
            </span>
            <span className="mt-0.5 block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              5-min secure links &amp; sealed PDFs
            </span>
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateTab('treatments')}
          className="hc-card group flex items-start gap-3 p-4 text-left transition-colors hover:opacity-95"
        >
          <span
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
            style={{
              backgroundColor: 'var(--hc-tertiary-container)',
              color: 'var(--hc-tertiary)',
            }}
          >
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span
              className="block text-sm font-semibold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Treatment History
            </span>
            <span className="mt-0.5 block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Phased care plans &amp; tooth chart
            </span>
          </span>
        </button>
      </section>

      {/* Upcoming & Past Appointments */}
      <section className="grid gap-4 lg:grid-cols-2">
        <div className="hc-card p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3
              className="hc-font-display flex items-center gap-2 text-lg font-semibold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              <Calendar className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} />
              Upcoming Appointments ({upcoming.length})
            </h3>
          </div>

          {appointmentsQuery.isError ? (
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Unable to load appointments right now.
            </p>
          ) : upcoming.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              No upcoming visits on your calendar.
            </p>
          ) : (
            <ul className="space-y-3">
              {upcoming.map((appt) => (
                <li
                  key={appt.id}
                  className="rounded-xl p-3.5 space-y-2"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    border: '1px solid var(--hc-outline)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="hc-font-mono text-xs font-semibold"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                    </span>
                    <AppointmentStatusBadge status={appt.status} />
                  </div>
                  <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    {appt.dentist?.name ?? 'Any available dentist'}
                    {appt.notes ? ` · ${appt.notes}` : ''}
                  </p>
                  {appt.can_cancel && (
                    <div className="pt-1">
                      <button
                        type="button"
                        disabled={cancelMutation.isPending && cancellingId === appt.id}
                        onClick={() => cancelMutation.mutate(appt.id)}
                        className="text-xs font-semibold underline disabled:opacity-60"
                        style={{ color: 'var(--hc-error)' }}
                      >
                        {cancelMutation.isPending && cancellingId === appt.id
                          ? 'Cancelling…'
                          : 'Cancel appointment'}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="hc-card p-5 space-y-3">
          <h3
            className="hc-font-display flex items-center gap-2 text-lg font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <Clock className="h-4 w-4" style={{ color: 'var(--hc-secondary)' }} />
            Past &amp; Cancelled Visits ({past.length})
          </h3>

          {past.length === 0 ? (
            <p className="text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Your completed and past visits will appear here.
            </p>
          ) : (
            <ul className="space-y-3">
              {past.map((appt) => (
                <li
                  key={appt.id}
                  className="rounded-xl p-3.5 space-y-1.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    border: '1px solid var(--hc-outline)',
                  }}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="hc-font-mono text-xs font-medium"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                    </span>
                    <AppointmentStatusBadge status={appt.status} />
                  </div>
                  <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    {appt.dentist?.name ?? 'Clinic Dental Team'}
                    {appt.notes ? ` · ${appt.notes}` : ''}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Patient Demographics & Contact Snapshot */}
      <section className="grid gap-4 sm:grid-cols-2">
        <div className="hc-card p-4 space-y-2 text-sm">
          <p
            className="font-semibold flex items-center gap-1.5"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <UserRound className="h-4 w-4" style={{ color: 'var(--hc-secondary)' }} />
            Demographics
          </p>
          <p style={{ color: 'var(--hc-on-muted)' }}>
            Birthdate:{' '}
            <strong className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
              {patient.birthdate ?? '—'}
            </strong>
          </p>
          <p className="capitalize" style={{ color: 'var(--hc-on-muted)' }}>
            Sex:{' '}
            <strong style={{ color: 'var(--hc-on-surface)' }}>
              {patient.sex.replaceAll('_', ' ')}
            </strong>
          </p>
          {patient.guardian_name && (
            <p style={{ color: 'var(--hc-on-muted)' }}>
              Guardian:{' '}
              <strong style={{ color: 'var(--hc-on-surface)' }}>{patient.guardian_name}</strong>
            </p>
          )}
        </div>

        <div className="hc-card p-4 space-y-2 text-sm">
          <div className="flex items-center justify-between gap-2">
            <p
              className="font-semibold flex items-center gap-1.5"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              <Phone className="h-4 w-4" style={{ color: 'var(--hc-secondary)' }} />
              Contact Details
            </p>
            <button
              type="button"
              onClick={() => onNavigateTab('profile')}
              className="text-xs font-semibold underline"
              style={{ color: 'var(--hc-primary)' }}
            >
              Edit Profile
            </button>
          </div>
          <p style={{ color: 'var(--hc-on-muted)' }}>
            Mobile:{' '}
            <strong className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
              {patient.phone}
            </strong>
          </p>
          <p style={{ color: 'var(--hc-on-muted)' }}>
            Email:{' '}
            <strong style={{ color: 'var(--hc-on-surface)' }}>{patient.email ?? '—'}</strong>
          </p>
        </div>
      </section>
    </div>
  )
}
