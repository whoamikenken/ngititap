import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FlaskConical,
  Package,
  Receipt,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
  Wallet,
} from 'lucide-react'
import type { WorkspaceModuleViewProps, WorkspaceTab } from '../workspace/workspaceTypes'
import {
  fetchDashboardOverview,
  formatActionLabel,
  formatAuditTimestamp,
  formatPhpCentavos,
  formatPlanTier,
  formatTimeRange,
  type OverviewUpcomingAppointment,
} from './overviewApi'

interface StatusStyle {
  label: string
  bg: string
  fg: string
}

function getAppointmentStatusStyle(status: OverviewUpcomingAppointment['status']): StatusStyle {
  switch (status) {
    case 'in_chair':
      return {
        label: 'In Chair',
        bg: 'var(--hc-primary-container)',
        fg: 'var(--hc-on-primary-container)',
      }
    case 'checked_in':
      return {
        label: 'Checked In',
        bg: 'var(--hc-warning-bg)',
        fg: 'var(--hc-on-warning-bg)',
      }
    case 'completed':
      return {
        label: 'Completed',
        bg: 'var(--hc-success-bg)',
        fg: 'var(--hc-on-success-bg)',
      }
    case 'cancelled':
    case 'no_show':
      return {
        label: status === 'no_show' ? 'No Show' : 'Cancelled',
        bg: 'var(--hc-error-bg)',
        fg: 'var(--hc-on-error-bg)',
      }
    default:
      return {
        label: 'Scheduled',
        bg: 'var(--hc-secondary-container)',
        fg: 'var(--hc-on-secondary-container)',
      }
  }
}

interface QuickJumpItem {
  tab: WorkspaceTab
  title: string
  subtitle: string
  icon: typeof Users
}

const QUICK_JUMP_ITEMS: QuickJumpItem[] = [
  {
    tab: 'patients',
    title: 'Patients',
    subtitle: 'Directory, demographics & allergies',
    icon: Users,
  },
  {
    tab: 'odontogram',
    title: 'Odontogram',
    subtitle: '5-surface FDI tooth charting',
    icon: Sparkles,
  },
  {
    tab: 'billing',
    title: 'Billing',
    subtitle: 'BIR VAT & SC/PWD ledger',
    icon: Receipt,
  },
  {
    tab: 'inventory',
    title: 'Inventory & Lab',
    subtitle: 'Stock levels & dental lab cases',
    icon: Package,
  },
  {
    tab: 'consents',
    title: 'Digital Consent',
    subtitle: 'RA 10173 sealed PDF intake',
    icon: ShieldCheck,
  },
]

export function OperationsOverviewView({
  token,
  clinicSlug,
  clinicName,
  role,
  currentUserName,
  defaultToothNotation,
  onNavigateTab,
  onOpenPatientChart,
}: WorkspaceModuleViewProps) {
  const overviewQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'dashboard', 'overview'],
    queryFn: () => fetchDashboardOverview(token, clinicSlug),
    enabled: Boolean(token && clinicSlug),
  })

  const data = overviewQuery.data
  const isPractitioner = role === 'owner' || role === 'associate_dentist' || role === 'hygienist'

  const totalAlertsCount = data
    ? data.inventory.low_stock_count +
      data.lab_cases.overdue_count +
      data.consents.patients_missing_consent_count +
      data.reminders.due_now_count
    : 0

  const patientCap = data?.patients.patient_cap ?? null
  const activePatients = data?.patients.active_count ?? 0
  const capPercent =
    patientCap && patientCap > 0 ? Math.min(100, Math.round((activePatients / patientCap) * 100)) : 0
  const capBarColor =
    capPercent >= 95
      ? 'var(--hc-error)'
      : capPercent >= 75
        ? 'var(--hc-warning)'
        : 'var(--hc-primary)'

  return (
    <div className="mt-6 space-y-6">
      {/* Studio Context Bar */}
      <section
        className="rounded-[16px] border p-5 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider"
              style={{
                backgroundColor: 'var(--hc-primary-container)',
                color: 'var(--hc-on-primary-container)',
              }}
            >
              <Stethoscope className="h-3 w-3" aria-hidden="true" />
              Live Studio Operations
            </span>
            <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              {clinicSlug} · {defaultToothNotation.toUpperCase()}
              {data?.today.date ? ` · ${data.today.date}` : ''}
            </span>
          </div>
          <h2
            className="hc-font-display text-2xl font-bold leading-tight truncate"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Welcome back, {currentUserName}
          </h2>
          <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            Real-time chairside queue, BIR collections, plan capacity, and compliance telemetry for{' '}
            <strong style={{ color: 'var(--hc-on-surface)' }}>{clinicName}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isPractitioner && data?.my_today && (
            <div
              className="rounded-[12px] border px-3.5 py-2 text-xs"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <span style={{ color: 'var(--hc-on-muted)' }}>My Chair Today: </span>
              <strong className="hc-font-mono" style={{ color: 'var(--hc-primary)' }}>
                {data.my_today.assigned_appointments_count}
              </strong>
              <span style={{ color: 'var(--hc-on-muted)' }}>
                {' '}
                · Month Done:{' '}
                <strong className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
                  {data.my_today.month_completed_count}
                </strong>
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => void overviewQuery.refetch()}
            disabled={overviewQuery.isFetching}
            className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${overviewQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </section>

      {/* Error State */}
      {overviewQuery.isError && (
        <div
          role="alert"
          className="rounded-[14px] border p-4 flex flex-wrap items-center justify-between gap-3"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          <div className="flex items-center gap-2.5 text-sm font-medium">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Unable to load live clinic operations overview.{' '}
              {overviewQuery.error instanceof Error ? overviewQuery.error.message : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void overviewQuery.refetch()}
            className="hc-btn-secondary rounded-full px-3 py-1.5 text-xs font-bold"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Top 4 KPI Bento Cards */}
      <section aria-label="Key Performance Indicators" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
        {/* KPI 1: Today's Visits & Walk-In Queue */}
        <article
          className="lg:col-span-3 rounded-[16px] border p-5 flex flex-col justify-between gap-3"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Today&apos;s Visits &amp; Queue
            </p>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-[10px]"
              style={{
                backgroundColor: 'var(--hc-primary-container)',
                color: 'var(--hc-on-primary-container)',
              }}
            >
              <CalendarClock className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-9 w-20 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span
                  className="hc-font-display text-4xl font-bold leading-none"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {data?.today.appointments_total ?? 0}
                </span>
                <span className="text-xs font-semibold" style={{ color: 'var(--hc-on-muted)' }}>
                  visits today
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
                <span
                  className="rounded-full px-2 py-0.5 hc-font-mono"
                  style={{
                    backgroundColor: 'var(--hc-warning-bg)',
                    color: 'var(--hc-on-warning-bg)',
                  }}
                >
                  {data?.today.walk_in_count ?? 0} walk-in
                </span>
                <span
                  className="rounded-full px-2 py-0.5 hc-font-mono"
                  style={{
                    backgroundColor: 'var(--hc-primary-container)',
                    color: 'var(--hc-on-primary-container)',
                  }}
                >
                  {data?.today.in_chair_count ?? 0} in chair
                </span>
                <span
                  className="rounded-full px-2 py-0.5 hc-font-mono"
                  style={{
                    backgroundColor: 'var(--hc-success-bg)',
                    color: 'var(--hc-on-success-bg)',
                  }}
                >
                  {data?.today.completed_count ?? 0} done
                </span>
              </div>
            </>
          )}
        </article>

        {/* KPI 2: Month Collections vs Outstanding AR */}
        <article
          className="lg:col-span-3 rounded-[16px] border p-5 flex flex-col justify-between gap-3"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Month Collections
            </p>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-[10px]"
              style={{
                backgroundColor: 'var(--hc-success-bg)',
                color: 'var(--hc-on-success-bg)',
              }}
            >
              <Wallet className="h-4 w-4" aria-hidden="true" />
            </span>
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-9 w-32 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <div>
                <p
                  className="hc-font-mono text-2xl font-bold leading-tight break-all"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {formatPhpCentavos(data?.financial.month_collected_centavos ?? 0)}
                </p>
                <p className="mt-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Today:{' '}
                  <span className="hc-font-mono font-semibold" style={{ color: 'var(--hc-success)' }}>
                    {formatPhpCentavos(data?.financial.today_collected_centavos ?? 0)}
                  </span>
                </p>
              </div>

              <div
                className="flex items-center justify-between border-t pt-2.5 text-xs"
                style={{ borderColor: 'var(--hc-outline)' }}
              >
                <span style={{ color: 'var(--hc-on-muted)' }}>Outstanding AR</span>
                <span
                  className="hc-font-mono font-bold"
                  style={{
                    color:
                      (data?.financial.outstanding_ar_centavos ?? 0) > 0
                        ? 'var(--hc-warning)'
                        : 'var(--hc-success)',
                  }}
                >
                  {formatPhpCentavos(data?.financial.outstanding_ar_centavos ?? 0)}
                </span>
              </div>
            </>
          )}
        </article>

        {/* KPI 3: Active Patients & Plan Cap Meter */}
        <article
          className="lg:col-span-3 rounded-[16px] border p-5 flex flex-col justify-between gap-3"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Active Patients
            </p>
            <span
              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider"
              style={{
                backgroundColor: 'var(--hc-secondary-container)',
                color: 'var(--hc-on-secondary-container)',
              }}
            >
              {data ? formatPlanTier(data.patients.plan_tier) : 'Plan'}
            </span>
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-9 w-24 rounded bg-slate-200" />
              <div className="h-2.5 w-full rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-1.5">
                <span
                  className="hc-font-display text-4xl font-bold leading-none"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {activePatients}
                </span>
                <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {patientCap ? `/ ${patientCap} cap` : 'active charts'}
                </span>
              </div>

              <div className="space-y-1.5">
                {patientCap ? (
                  <>
                    <div
                      className="h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--hc-surface-high)' }}
                      role="progressbar"
                      aria-label="Patient plan capacity"
                      aria-valuenow={activePatients}
                      aria-valuemin={0}
                      aria-valuemax={patientCap}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${capPercent}%`,
                          backgroundColor: capBarColor,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      <span className="hc-font-mono">{capPercent}% of cap</span>
                      <span>{data?.patients.archived_count ?? 0} archived</span>
                    </div>
                  </>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    Unlimited active patient charts · {data?.patients.archived_count ?? 0} archived
                  </p>
                )}
              </div>
            </>
          )}
        </article>

        {/* KPI 4: Operational Alerts */}
        <article
          className="lg:col-span-3 rounded-[16px] border p-5 flex flex-col justify-between gap-3"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: totalAlertsCount > 0 ? 'var(--hc-warning)' : 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Operational Alerts
            </p>
            <span
              className="flex h-8 w-8 items-center justify-center rounded-[10px]"
              style={{
                backgroundColor:
                  totalAlertsCount > 0 ? 'var(--hc-warning-bg)' : 'var(--hc-success-bg)',
                color:
                  totalAlertsCount > 0 ? 'var(--hc-on-warning-bg)' : 'var(--hc-on-success-bg)',
              }}
            >
              {totalAlertsCount > 0 ? (
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-9 w-16 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span
                  className="hc-font-display text-4xl font-bold leading-none"
                  style={{
                    color: totalAlertsCount > 0 ? 'var(--hc-warning)' : 'var(--hc-success)',
                  }}
                >
                  {totalAlertsCount}
                </span>
                <span className="text-xs font-semibold" style={{ color: 'var(--hc-on-muted)' }}>
                  {totalAlertsCount === 1 ? 'action needed' : 'actions needed'}
                </span>
              </div>

              <p className="text-xs leading-snug" style={{ color: 'var(--hc-on-muted)' }}>
                {data?.inventory.low_stock_count ?? 0} low stock ·{' '}
                {data?.lab_cases.overdue_count ?? 0} overdue lab ·{' '}
                {data?.consents.patients_missing_consent_count ?? 0} missing consent ·{' '}
                {data?.reminders.pending_count ?? 0} pending reminders
              </p>
            </>
          )}
        </article>
      </section>

      {/* Main 12-Column Bento Grid: Left 7 cols + Right 5 cols */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left 7 Columns: Chairside Queue + Quick Module Jump Cards */}
        <div className="lg:col-span-7 space-y-6">
          {/* Today's Chairside Queue & Upcoming Schedule */}
          <section
            className="rounded-[16px] border p-5 space-y-4"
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
                  Today&apos;s Chairside Queue &amp; Upcoming Schedule
                </h3>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Next active appointments and walk-in queue across all clinic chairs
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('schedule')}
                className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold"
              >
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                Open Schedule &amp; Queue
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {overviewQuery.isLoading ? (
              <div className="space-y-2.5 animate-pulse">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-16 rounded-[12px]"
                    style={{ backgroundColor: 'var(--hc-surface-low)' }}
                  />
                ))}
              </div>
            ) : data && data.today.upcoming.length > 0 ? (
              <ul className="space-y-2.5">
                {data.today.upcoming.map((appt) => {
                  const statusStyle = getAppointmentStatusStyle(appt.status)
                  return (
                    <li
                      key={appt.id}
                      className="rounded-[12px] border p-3.5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"
                      style={{
                        backgroundColor: 'var(--hc-surface-low)',
                        borderColor: 'var(--hc-outline)',
                      }}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="hc-font-mono text-xs font-bold"
                            style={{ color: 'var(--hc-primary)' }}
                          >
                            {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: statusStyle.bg,
                              color: statusStyle.fg,
                            }}
                          >
                            {statusStyle.label}
                          </span>
                          {appt.visit_type === 'walk_in' && (
                            <span
                              className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                              style={{
                                backgroundColor: 'var(--hc-tertiary-container)',
                                color: 'var(--hc-tertiary)',
                              }}
                            >
                              Walk-in
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                          <button
                            type="button"
                            onClick={() => onOpenPatientChart(appt.patient_id, 'odontogram')}
                            className="font-bold hover:underline text-left"
                            style={{ color: 'var(--hc-on-surface)' }}
                          >
                            {appt.patient_name ?? 'Unnamed Patient'}
                          </button>
                          <span style={{ color: 'var(--hc-on-muted)' }}>·</span>
                          <span className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                            {appt.dentist_name ?? 'Unassigned provider'}
                            {appt.chair_label ? ` · ${appt.chair_label}` : ''}
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onOpenPatientChart(appt.patient_id, 'odontogram')}
                        className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold self-start sm:self-center shrink-0"
                      >
                        Open Chart
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            ) : (
              <div
                className="rounded-[12px] border border-dashed p-6 text-center space-y-2"
                style={{
                  borderColor: 'var(--hc-outline)',
                  backgroundColor: 'var(--hc-surface-low)',
                }}
              >
                <p className="text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                  No upcoming visits queued for today
                </p>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Book a scheduled visit or check in a walk-in patient from the Schedule &amp; Queue board.
                </p>
              </div>
            )}
          </section>

          {/* Quick Module Jump Cards */}
          <section
            className="rounded-[16px] border p-5 space-y-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div>
              <h3
                className="hc-font-display text-xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Quick Module Jump
              </h3>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Launch core clinical, billing, and compliance workspaces directly
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {QUICK_JUMP_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => onNavigateTab(item.tab)}
                    className="group rounded-[12px] border p-4 text-left transition-colors flex flex-col justify-between gap-3"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="flex h-8 w-8 items-center justify-center rounded-[10px]"
                        style={{
                          backgroundColor: 'var(--hc-primary-container)',
                          color: 'var(--hc-on-primary-container)',
                        }}
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <ArrowRight
                        className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
                        style={{ color: 'var(--hc-on-muted)' }}
                        aria-hidden="true"
                      />
                    </div>
                    <div>
                      <p
                        className="text-sm font-bold"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                        {item.subtitle}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        </div>

        {/* Right 5 Columns: Operational Alerts Panel + Recent Immutable Audit Activity */}
        <div className="lg:col-span-5 space-y-6">
          {/* Operational Alerts Panel */}
          <section
            className="rounded-[16px] border p-5 space-y-3.5"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div>
              <h3
                className="hc-font-display text-xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Operational Alerts Panel
              </h3>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Click any alert to jump straight into the module and resolve it
              </p>
            </div>

            <div className="space-y-2.5">
              {/* Alert 1: Low-Stock Inventory */}
              <button
                type="button"
                onClick={() => onNavigateTab('inventory')}
                className="w-full rounded-[12px] border p-3.5 text-left flex items-center justify-between gap-3 transition-colors"
                style={{
                  backgroundColor:
                    (data?.inventory.low_stock_count ?? 0) > 0
                      ? 'var(--hc-warning-bg)'
                      : 'var(--hc-surface-low)',
                  borderColor:
                    (data?.inventory.low_stock_count ?? 0) > 0
                      ? 'var(--hc-warning)'
                      : 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Package
                    className="h-4 w-4 shrink-0"
                    style={{
                      color:
                        (data?.inventory.low_stock_count ?? 0) > 0
                          ? 'var(--hc-warning)'
                          : 'var(--hc-on-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      Low-Stock Inventory
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.inventory.total_items ?? 0} tracked items in studio
                    </p>
                  </div>
                </div>
                <span
                  className="hc-font-mono text-sm font-bold shrink-0"
                  style={{
                    color:
                      (data?.inventory.low_stock_count ?? 0) > 0
                        ? 'var(--hc-warning)'
                        : 'var(--hc-success)',
                  }}
                >
                  {data?.inventory.low_stock_count ?? 0}
                </span>
              </button>

              {/* Alert 2: Overdue Lab Cases */}
              <button
                type="button"
                onClick={() => onNavigateTab('inventory')}
                className="w-full rounded-[12px] border p-3.5 text-left flex items-center justify-between gap-3 transition-colors"
                style={{
                  backgroundColor:
                    (data?.lab_cases.overdue_count ?? 0) > 0
                      ? 'var(--hc-error-bg)'
                      : 'var(--hc-surface-low)',
                  borderColor:
                    (data?.lab_cases.overdue_count ?? 0) > 0
                      ? 'var(--hc-error)'
                      : 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FlaskConical
                    className="h-4 w-4 shrink-0"
                    style={{
                      color:
                        (data?.lab_cases.overdue_count ?? 0) > 0
                          ? 'var(--hc-error)'
                          : 'var(--hc-on-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      Overdue Dental Lab Cases
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.lab_cases.active_count ?? 0} active prosthetic / aligner cases
                    </p>
                  </div>
                </div>
                <span
                  className="hc-font-mono text-sm font-bold shrink-0"
                  style={{
                    color:
                      (data?.lab_cases.overdue_count ?? 0) > 0
                        ? 'var(--hc-error)'
                        : 'var(--hc-success)',
                  }}
                >
                  {data?.lab_cases.overdue_count ?? 0}
                </span>
              </button>

              {/* Alert 3: Missing RA 10173 Consents */}
              <button
                type="button"
                onClick={() => onNavigateTab('consents')}
                className="w-full rounded-[12px] border p-3.5 text-left flex items-center justify-between gap-3 transition-colors"
                style={{
                  backgroundColor:
                    (data?.consents.patients_missing_consent_count ?? 0) > 0
                      ? 'var(--hc-warning-bg)'
                      : 'var(--hc-surface-low)',
                  borderColor:
                    (data?.consents.patients_missing_consent_count ?? 0) > 0
                      ? 'var(--hc-warning)'
                      : 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <ClipboardCheck
                    className="h-4 w-4 shrink-0"
                    style={{
                      color:
                        (data?.consents.patients_missing_consent_count ?? 0) > 0
                          ? 'var(--hc-warning)'
                          : 'var(--hc-on-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      Missing RA 10173 Consents
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.consents.total_consents ?? 0} sealed consent records on file
                    </p>
                  </div>
                </div>
                <span
                  className="hc-font-mono text-sm font-bold shrink-0"
                  style={{
                    color:
                      (data?.consents.patients_missing_consent_count ?? 0) > 0
                        ? 'var(--hc-warning)'
                        : 'var(--hc-success)',
                  }}
                >
                  {data?.consents.patients_missing_consent_count ?? 0}
                </span>
              </button>

              {/* Alert 4: Pending & Due Reminders */}
              <button
                type="button"
                onClick={() => onNavigateTab('reminders')}
                className="w-full rounded-[12px] border p-3.5 text-left flex items-center justify-between gap-3 transition-colors"
                style={{
                  backgroundColor:
                    (data?.reminders.due_now_count ?? 0) > 0
                      ? 'var(--hc-primary-container)'
                      : 'var(--hc-surface-low)',
                  borderColor:
                    (data?.reminders.due_now_count ?? 0) > 0
                      ? 'var(--hc-primary)'
                      : 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <BellRing
                    className="h-4 w-4 shrink-0"
                    style={{
                      color:
                        (data?.reminders.due_now_count ?? 0) > 0
                          ? 'var(--hc-primary)'
                          : 'var(--hc-on-muted)',
                    }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <p
                      className="text-xs font-bold"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      Pending Patient Reminders
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.reminders.due_now_count ?? 0} due for immediate dispatch
                    </p>
                  </div>
                </div>
                <span
                  className="hc-font-mono text-sm font-bold shrink-0"
                  style={{ color: 'var(--hc-primary)' }}
                >
                  {data?.reminders.pending_count ?? 0}
                </span>
              </button>
            </div>
          </section>

          {/* Recent Immutable Audit Activity */}
          <section
            className="rounded-[16px] border p-5 space-y-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3
                  className="hc-font-display text-xl font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Recent Immutable Audit Activity
                </h3>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Append-only RA 10173 &amp; RA 9484 clinic event trail
                </p>
              </div>
              <Clock className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-on-muted)' }} aria-hidden="true" />
            </div>

            {overviewQuery.isLoading ? (
              <div className="space-y-2.5 animate-pulse">
                {[1, 2, 3, 4].map((row) => (
                  <div
                    key={row}
                    className="h-12 rounded-[10px]"
                    style={{ backgroundColor: 'var(--hc-surface-low)' }}
                  />
                ))}
              </div>
            ) : data && data.recent_activity.length > 0 ? (
              <ol className="space-y-2.5">
                {data.recent_activity.map((event) => (
                  <li
                    key={event.id}
                    className="rounded-[10px] border px-3.5 py-2.5 space-y-1"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span
                        className="inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold"
                        style={{
                          backgroundColor: 'var(--hc-secondary-container)',
                          color: 'var(--hc-on-secondary-container)',
                        }}
                      >
                        {formatActionLabel(event.action)}
                      </span>
                      <span
                        className="hc-font-mono text-[10px]"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        {formatAuditTimestamp(event.created_at)}
                      </span>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--hc-on-surface)' }}>
                      <strong className="font-semibold">{event.actor_name}</strong>{' '}
                      <span style={{ color: 'var(--hc-on-muted)' }}>
                        on {event.auditable_type}
                      </span>
                    </p>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                No audit events recorded yet for this clinic.
              </p>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
