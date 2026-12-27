import { useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  Clock,
  Smile,
  Stethoscope,
  UserRound,
  Wallet,
} from 'lucide-react'
import type { ClinicRole, ToothNotationSystem } from '../../types/api'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import {
  fetchDentistAppointments,
  fetchDentistOverview,
  fetchMyCommissions,
} from './dentistApi'
import {
  formatBpsPercent,
  formatPhpFromCentavos,
  formatRoleLabel,
  formatTimeRange,
  getAppointmentStatusStyle,
  getCurrentMonthRangeIso,
  getTodayIsoDate,
} from './dentistFormatters'
import type { DentistPortalTab } from './dentistTypes'

interface DentistDashboardSubViewProps {
  token: string
  clinicSlug: string
  clinicName: string
  role: ClinicRole
  currentUserId: string
  currentUserName: string
  defaultToothNotation: ToothNotationSystem
  onSwitchSubView: (tab: DentistPortalTab) => void
  onOpenOdontogram: (patientId: string) => void
  onOpenPatient: (patientId: string) => void
}

export function DentistDashboardSubView({
  token,
  clinicSlug,
  clinicName,
  role,
  currentUserId,
  currentUserName,
  defaultToothNotation,
  onSwitchSubView,
  onOpenOdontogram,
  onOpenPatient,
}: DentistDashboardSubViewProps) {
  const todayIso = getTodayIsoDate()
  const monthRange = getCurrentMonthRangeIso()

  const overviewQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'overview', currentUserId],
    queryFn: () => fetchDentistOverview(token, clinicSlug),
    enabled: Boolean(token && clinicSlug),
  })

  const commissionsQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'my-commissions', currentUserId, monthRange.from, monthRange.to],
    queryFn: () => fetchMyCommissions(token, clinicSlug, monthRange),
    enabled: Boolean(token && clinicSlug),
  })

  const todayQueueQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'appointments', todayIso, 'mine', currentUserId],
    queryFn: () =>
      fetchDentistAppointments(token, clinicSlug, {
        date: todayIso,
        dentistUserId: currentUserId,
      }),
    enabled: Boolean(token && clinicSlug),
  })

  const myToday = overviewQuery.data?.my_today
  const nextAppt = myToday?.next_appointment ?? null
  const practitioner = commissionsQuery.data?.practitioner ?? null
  const todayQueue = todayQueueQuery.data?.data ?? []
  const dashboardError =
    overviewQuery.error ?? commissionsQuery.error ?? todayQueueQuery.error ?? null

  return (
    <div className="space-y-6">
      {dashboardError && (
        <div
          role="alert"
          className="rounded-[12px] border px-4 py-3 text-xs font-bold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            color: 'var(--hc-on-error-bg)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          {dashboardError instanceof Error
            ? dashboardError.message
            : 'Unable to load chairside dashboard data.'}
        </div>
      )}
      {/* Editorial Greeting Banner */}
      <section
        className="rounded-[16px] border p-5 sm:p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              color: 'var(--hc-on-primary-container)',
            }}
          >
            <Stethoscope className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            Dentist Chairside Portal
          </span>
          <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            {clinicName} · {formatRoleLabel(role)} · {defaultToothNotation.toUpperCase()}
          </span>
        </div>

        <div className="space-y-1">
          <h1
            className="hc-font-display text-3xl sm:text-4xl font-bold leading-tight tracking-tight"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Good day, {currentUserName}
          </h1>
          <h2
            className="text-sm font-semibold"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Chairside Workbench — Today&apos;s personal queue, instant 5-surface FDI charting, and
            live commission pulse.
          </h2>
        </div>

        {/* Personal KPI Cards */}
        <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
          <div
            className="rounded-[14px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--hc-on-muted)' }}>
                Today&apos;s Chairs
              </span>
              <CalendarDays className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
            </div>
            <p
              className="hc-font-mono text-2xl font-bold tabular-nums"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {overviewQuery.isLoading ? '—' : (myToday?.assigned_appointments_count ?? 0)}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Assigned active visits today
            </p>
          </div>

          <div
            className="rounded-[14px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--hc-on-muted)' }}>
                Month Completed
              </span>
              <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-success)' }} aria-hidden="true" />
            </div>
            <p
              className="hc-font-mono text-2xl font-bold tabular-nums"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {overviewQuery.isLoading ? '—' : (myToday?.month_completed_count ?? 0)}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Completed visits this month
            </p>
          </div>

          <div
            className="rounded-[14px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-bold uppercase tracking-wide"
                style={{ color: 'var(--hc-on-primary-container)' }}
              >
                Month Commission
              </span>
              <Wallet
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--hc-on-primary-container)' }}
                aria-hidden="true"
              />
            </div>
            <p
              className="hc-font-mono text-2xl font-bold tabular-nums"
              style={{ color: 'var(--hc-on-primary-container)' }}
            >
              {commissionsQuery.isLoading
                ? '—'
                : formatPhpFromCentavos(practitioner?.commission_centavos ?? 0)}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-primary-container)' }}>
              {practitioner
                ? `${formatBpsPercent(practitioner.commission_rate_bps)} rate · Gross ${formatPhpFromCentavos(practitioner.gross_collections_centavos)}`
                : 'Current month payout estimate'}
            </p>
          </div>
        </div>
      </section>

      {/* Next Patient in Chair Hero Card */}
      <section
        aria-label="Next Patient in Chair"
        className="rounded-[16px] border p-5 sm:p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span
              className="inline-flex h-8 w-8 items-center justify-center rounded-full"
              style={{
                backgroundColor: 'var(--hc-primary-container)',
                color: 'var(--hc-on-primary-container)',
              }}
            >
              <UserRound className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <h3
                className="hc-font-display text-xl font-bold leading-snug"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Next Patient in Chair
              </h3>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Jump straight into 5-surface FDI charting or review SOAP history
              </p>
            </div>
          </div>

          {nextAppt && (
            <span
              className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold"
              style={{
                backgroundColor: getAppointmentStatusStyle(nextAppt.status).bg,
                color: getAppointmentStatusStyle(nextAppt.status).fg,
              }}
            >
              {getAppointmentStatusStyle(nextAppt.status).label}
            </span>
          )}
        </div>

        {nextAppt ? (
          <div className="space-y-3">
            {nextAppt.life_threatening_allergies &&
              nextAppt.life_threatening_allergies.length > 0 && (
                <AllergyAlertBanner allergies={nextAppt.life_threatening_allergies} compact />
              )}
            <div
              className="rounded-[14px] border p-4 sm:p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
            <div className="min-w-0 space-y-1.5">
              <p
                className="hc-font-display text-2xl font-bold truncate"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {nextAppt.patient_name ?? 'Assigned Patient'}
              </p>
              <div
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <span className="hc-font-mono inline-flex items-center gap-1 tabular-nums">
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {formatTimeRange(nextAppt.scheduled_start, nextAppt.scheduled_end)}
                </span>
                {nextAppt.chair_label && (
                  <span className="font-semibold">{nextAppt.chair_label}</span>
                )}
                <span className="uppercase tracking-wide font-semibold">
                  {nextAppt.visit_type === 'walk_in' ? 'Walk-In' : 'Scheduled'}
                </span>
              </div>
              {nextAppt.notes && (
                <p className="text-sm" style={{ color: 'var(--hc-on-surface)' }}>
                  {nextAppt.notes}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onOpenOdontogram(nextAppt.patient_id)}
                className="hc-btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-xs font-bold"
              >
                <Smile className="h-4 w-4 shrink-0" aria-hidden="true" />
                Start Chairside Odontogram
              </button>
              <button
                type="button"
                onClick={() => onOpenPatient(nextAppt.patient_id)}
                className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-xs font-bold"
              >
                Patient History
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
            </div>
            </div>
          </div>
        ) : (
          <div
            className="rounded-[14px] border border-dashed p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="space-y-1">
              <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                No active patient queued in your chair right now
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Check your full schedule or open the clinic queue to pick up a walk-in patient.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSwitchSubView('schedule')}
              className="hc-btn-secondary inline-flex items-center gap-1.5 self-start sm:self-auto rounded-full px-4 py-2 text-xs font-bold"
            >
              Open My Schedule
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        )}
      </section>

      {/* Today's Personal Queue Preview */}
      <section
        aria-label="Today's Personal Queue"
        className="rounded-[16px] border p-5 sm:p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3
              className="hc-font-display text-xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Today&apos;s Personal Queue
            </h3>
            <p className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              {todayIso} · {todayQueue.length} assigned visit{todayQueue.length === 1 ? '' : 's'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSwitchSubView('schedule')}
            className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold"
          >
            Full Schedule
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {todayQueueQuery.isLoading ? (
          <p className="text-sm py-4" style={{ color: 'var(--hc-on-muted)' }}>
            Loading today&apos;s assigned appointments…
          </p>
        ) : todayQueue.length === 0 ? (
          <p className="text-sm py-4" style={{ color: 'var(--hc-on-muted)' }}>
            No appointments assigned to you for {todayIso}.
          </p>
        ) : (
          <div className="space-y-2.5">
            {todayQueue.slice(0, 5).map((appt) => {
              const badge = getAppointmentStatusStyle(appt.status)
              const patientName = appt.patient
                ? `${appt.patient.first_name} ${appt.patient.last_name}`.trim()
                : 'Patient'
              const allergies = appt.patient?.life_threatening_allergies ?? []

              return (
                <div
                  key={appt.id}
                  className="rounded-[12px] border p-3.5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="hc-font-mono text-xs font-bold tabular-nums"
                        style={{ color: 'var(--hc-primary)' }}
                      >
                        {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                      </span>
                      <span
                        className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                        style={{ backgroundColor: badge.bg, color: badge.fg }}
                      >
                        {badge.label}
                      </span>
                      {appt.chair_label && (
                        <span className="text-xs font-medium" style={{ color: 'var(--hc-on-muted)' }}>
                          {appt.chair_label}
                        </span>
                      )}
                    </div>
                    <p className="text-sm font-bold truncate" style={{ color: 'var(--hc-on-surface)' }}>
                      {patientName}
                    </p>
                    {allergies.length > 0 && <AllergyAlertBanner allergies={allergies} compact />}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenOdontogram(appt.patient_id)}
                      className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                    >
                      <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                      Odontogram
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
