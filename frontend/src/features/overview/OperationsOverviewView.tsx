import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowRight,
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FlaskConical,
  GripVertical,
  Package,
  RefreshCw,
  ShieldAlert,
  Stethoscope,
  Wallet,
} from 'lucide-react'
import { type DragEvent, useMemo, useState } from 'react'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import {
  fetchDashboardOverview,
  formatActionLabel,
  formatAuditTimestamp,
  formatPhpCentavos,
  formatPlanTier,
  formatTimeRange,
  transitionOverviewAppointmentStatus,
  type OverviewUpcomingAppointment,
} from './overviewApi'

type FlowStage = 'waiting' | 'in_chair' | 'completed'

const STAGE_TARGET_STATUS: Record<FlowStage, OverviewUpcomingAppointment['status']> = {
  waiting: 'checked_in',
  in_chair: 'in_chair',
  completed: 'completed',
}

const STAGE_LABELS: Record<FlowStage, string> = {
  waiting: 'Waiting / Checked-In',
  in_chair: 'In Chair',
  completed: 'Completed',
}

function mapStatusToStage(status: OverviewUpcomingAppointment['status']): FlowStage | null {
  if (status === 'scheduled' || status === 'checked_in') return 'waiting'
  if (status === 'in_chair') return 'in_chair'
  if (status === 'completed') return 'completed'
  return null
}

function getNextStage(stage: FlowStage): { label: string; target: FlowStage } | null {
  if (stage === 'waiting') return { label: 'Move to Chair', target: 'in_chair' }
  if (stage === 'in_chair') return { label: 'Mark Done', target: 'completed' }
  return null
}

const PREVIEW_TEETH = [
  {
    code: '16',
    label: 'Crown Prep',
    labelColor: 'var(--hc-warning)',
    leftFill: 'var(--hc-primary)',
    centerFill: 'var(--hc-warning)',
    rightFill: 'var(--hc-surface-mid)',
  },
  {
    code: '11',
    label: 'Sound',
    labelColor: 'var(--hc-on-muted)',
    leftFill: 'var(--hc-surface-mid)',
    centerFill: 'var(--hc-surface-mid)',
    rightFill: 'var(--hc-surface-mid)',
  },
  {
    code: '26',
    label: 'Composite',
    labelColor: 'var(--hc-primary)',
    leftFill: 'var(--hc-surface-mid)',
    centerFill: 'var(--hc-primary)',
    rightFill: 'var(--hc-primary)',
  },
  {
    code: '36',
    label: 'MOD Caries',
    labelColor: 'var(--hc-error)',
    leftFill: 'var(--hc-error-bg)',
    centerFill: 'var(--hc-error)',
    rightFill: 'var(--hc-surface-mid)',
  },
] as const

export function OperationsOverviewView({
  token,
  clinicSlug,
  clinicName,
  role,
  currentUserName,
  onNavigateTab,
  onOpenPatientChart,
}: WorkspaceModuleViewProps) {
  const queryClient = useQueryClient()
  const [draggedApptId, setDraggedApptId] = useState<string | null>(null)
  const [dragOverStage, setDragOverStage] = useState<FlowStage | null>(null)
  const [stageOverrides, setStageOverrides] = useState<
    Record<string, OverviewUpcomingAppointment['status']>
  >({})
  const [flowError, setFlowError] = useState<string | null>(null)
  const [flowAnnouncement, setFlowAnnouncement] = useState('')

  const overviewQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'dashboard', 'overview'],
    queryFn: () => fetchDashboardOverview(token, clinicSlug),
    enabled: Boolean(token && clinicSlug),
  })

  const transitionMutation = useMutation({
    mutationFn: ({
      appointmentId,
      status,
    }: {
      appointmentId: string
      status: OverviewUpcomingAppointment['status']
    }) => transitionOverviewAppointmentStatus(token, clinicSlug, appointmentId, status),
    onSuccess: () => {
      setFlowError(null)
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'dashboard', 'overview'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'appointments'],
      })
    },
    onError: (err, variables) => {
      setStageOverrides((prev) => {
        const next = { ...prev }
        delete next[variables.appointmentId]
        return next
      })
      setFlowError(
        err instanceof Error ? err.message : 'Unable to update patient chair status.',
      )
    },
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

  const flowColumns = useMemo(() => {
    const waiting: OverviewUpcomingAppointment[] = []
    const inChair: OverviewUpcomingAppointment[] = []
    const completed: OverviewUpcomingAppointment[] = []

    for (const appt of data?.today.upcoming ?? []) {
      const effectiveStatus = stageOverrides[appt.id] ?? appt.status
      const stage = mapStatusToStage(effectiveStatus)
      const card = { ...appt, status: effectiveStatus }
      if (stage === 'waiting') waiting.push(card)
      else if (stage === 'in_chair') inChair.push(card)
      else if (stage === 'completed') completed.push(card)
    }

    return { waiting, in_chair: inChair, completed }
  }, [data?.today.upcoming, stageOverrides])

  const featuredChartPatient =
    flowColumns.in_chair[0] ?? flowColumns.waiting[0] ?? flowColumns.completed[0] ?? null

  function moveAppointmentToStage(appointmentId: string, targetStage: FlowStage) {
    const targetStatus = STAGE_TARGET_STATUS[targetStage]
    const existing = (data?.today.upcoming ?? []).find((a) => a.id === appointmentId)
    if (!existing) return
    const currentEffective = stageOverrides[appointmentId] ?? existing.status
    if (mapStatusToStage(currentEffective) === targetStage) return

    setFlowError(null)
    setStageOverrides((prev) => ({ ...prev, [appointmentId]: targetStatus }))
    setFlowAnnouncement(
      `Moved ${existing.patient_name ?? 'Unnamed Patient'} to ${STAGE_LABELS[targetStage]}.`,
    )
    transitionMutation.mutate({ appointmentId, status: targetStatus })
  }

  function handleDragStart(e: DragEvent<HTMLElement>, appointmentId: string) {
    setDraggedApptId(appointmentId)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', appointmentId)
  }

  function handleDragEnd() {
    setDraggedApptId(null)
    setDragOverStage(null)
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>, stage: FlowStage) {
    e.preventDefault()
    if (dragOverStage !== stage) {
      setDragOverStage(stage)
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>, targetStage: FlowStage) {
    e.preventDefault()
    const droppedId = e.dataTransfer.getData('text/plain') || draggedApptId
    setDragOverStage(null)
    setDraggedApptId(null)
    if (droppedId) {
      moveAppointmentToStage(droppedId, targetStage)
    }
  }

  const stageConfigs: Array<{
    stage: FlowStage
    title: string
    badgeBg: string
    badgeFg: string
    items: OverviewUpcomingAppointment[]
    emptyLabel: string
  }> = [
    {
      stage: 'waiting',
      title: 'Waiting / Checked-In',
      badgeBg: 'var(--hc-warning-bg)',
      badgeFg: 'var(--hc-on-warning-bg)',
      items: flowColumns.waiting,
      emptyLabel: 'No waiting patients',
    },
    {
      stage: 'in_chair',
      title: 'In Chair',
      badgeBg: 'var(--hc-primary-container)',
      badgeFg: 'var(--hc-on-primary-container)',
      items: flowColumns.in_chair,
      emptyLabel: 'No active chairs',
    },
    {
      stage: 'completed',
      title: 'Completed / Ready for Billing',
      badgeBg: 'var(--hc-success-bg)',
      badgeFg: 'var(--hc-on-success-bg)',
      items: flowColumns.completed,
      emptyLabel: 'No completed visits yet',
    },
  ]

  return (
    <div className="space-y-6">
      {/* Compact Studio Context Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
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
          <span className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Welcome back, <strong style={{ color: 'var(--hc-on-surface)' }}>{currentUserName}</strong> ·{' '}
            {clinicName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isPractitioner && data?.my_today && (
            <div
              className="rounded-[10px] border px-3 py-1.5 text-xs"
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
            className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-bold"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${overviewQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
        </div>
      </div>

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
            className="hc-btn-secondary rounded-[10px] px-3 py-1.5 text-xs font-bold"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Top 4-Column KPI Strip */}
      <section
        aria-label="Key Performance Indicators"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 items-stretch"
      >
        {/* KPI 1: Today's Visits & Queue */}
        <article
          className="h-full rounded-[14px] border p-4 flex flex-col justify-between gap-2.5"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Today&apos;s Visits &amp; Queue
            </span>
            <CalendarClock className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-8 w-20 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <p
                className="hc-font-display text-[28px] font-semibold leading-none tabular-nums"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {data?.today.appointments_total ?? 0}
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                {data?.today.in_chair_count ?? 0} in chair · {data?.today.checked_in_count ?? 0} waiting ·{' '}
                {data?.today.completed_count ?? 0} done · {data?.today.walk_in_count ?? 0} walk-in
              </p>
            </>
          )}
        </article>

        {/* KPI 2: Month Collections */}
        <article
          className="h-full rounded-[14px] border p-4 flex flex-col justify-between gap-2.5"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Month Collections
            </span>
            <Wallet className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-success)' }} aria-hidden="true" />
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-8 w-32 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <p
                className="hc-font-mono text-2xl font-bold leading-none break-all"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {formatPhpCentavos(data?.financial.month_collected_centavos ?? 0)}
              </p>
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                <span style={{ color: 'var(--hc-on-muted)' }}>
                  Today:{' '}
                  <strong className="hc-font-mono" style={{ color: 'var(--hc-success)' }}>
                    {formatPhpCentavos(data?.financial.today_collected_centavos ?? 0)}
                  </strong>
                </span>
                <span style={{ color: 'var(--hc-on-muted)' }}>
                  AR:{' '}
                  <strong
                    className="hc-font-mono"
                    style={{
                      color:
                        (data?.financial.outstanding_ar_centavos ?? 0) > 0
                          ? 'var(--hc-warning)'
                          : 'var(--hc-success)',
                    }}
                  >
                    {formatPhpCentavos(data?.financial.outstanding_ar_centavos ?? 0)}
                  </strong>
                </span>
              </div>
            </>
          )}
        </article>

        {/* KPI 3: Active Patients */}
        <article
          className="h-full rounded-[14px] border p-4 flex flex-col justify-between gap-2.5"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Active Patients
            </span>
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
              <div className="h-8 w-24 rounded bg-slate-200" />
              <div className="h-2.5 w-full rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-1.5">
                <span
                  className="hc-font-display text-[28px] font-semibold leading-none tabular-nums"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {activePatients}
                </span>
                <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {patientCap ? `/ ${patientCap} cap` : 'active charts'}
                </span>
              </div>

              {patientCap ? (
                <div className="space-y-1">
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full"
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
                  <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                    {capPercent}% of cap · {data?.patients.archived_count ?? 0} archived
                  </p>
                </div>
              ) : (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Unlimited charts · {data?.patients.archived_count ?? 0} archived
                </p>
              )}
            </>
          )}
        </article>

        {/* KPI 4: Operational Alerts */}
        <article
          className="h-full rounded-[14px] border p-4 flex flex-col justify-between gap-2.5"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: totalAlertsCount > 0 ? 'var(--hc-warning)' : 'var(--hc-outline)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Operational Alerts
            </span>
            {totalAlertsCount > 0 ? (
              <ShieldAlert className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-warning)' }} aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-success)' }} aria-hidden="true" />
            )}
          </div>

          {overviewQuery.isLoading ? (
            <div className="space-y-2 animate-pulse">
              <div className="h-8 w-16 rounded bg-slate-200" />
              <div className="h-4 w-36 rounded bg-slate-200" />
            </div>
          ) : (
            <>
              <div className="flex items-baseline gap-2">
                <span
                  className="hc-font-display text-[28px] font-semibold leading-none tabular-nums"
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
                {data?.consents.patients_missing_consent_count ?? 0} consent
              </p>
            </>
          )}
        </article>
      </section>

      {/* Main 12-Column Stitch Bento Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        {/* Left 7 Columns: Interactive Patient Flow Board + Billing Ledger & SC/PWD Math */}
        <div className="xl:col-span-7 flex flex-col gap-6">
          {/* Interactive 3-Column Patient Flow Board */}
          <section
            aria-label="Patient Flow Board"
            className="rounded-[14px] border p-5 flex flex-col gap-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2
                  className="hc-font-display text-lg font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Patient Flow Board
                </h2>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Drag patient cards across stages to update chair status in real time
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('schedule')}
                className="hc-btn-primary inline-flex items-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-bold"
              >
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                Open Schedule &amp; Queue
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
              {flowAnnouncement}
            </div>

            {flowError && (
              <div
                role="alert"
                className="rounded-[10px] border px-3 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  borderColor: 'var(--hc-error)',
                  color: 'var(--hc-on-error-bg)',
                }}
              >
                {flowError}
              </div>
            )}

            {overviewQuery.isLoading ? (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 animate-pulse">
                {[1, 2, 3].map((col) => (
                  <div
                    key={col}
                    className="h-44 rounded-[10px]"
                    style={{ backgroundColor: 'var(--hc-surface-low)' }}
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3 items-stretch">
                {stageConfigs.map((col) => (
                  <div
                    key={col.stage}
                    className="rounded-[10px] border p-2.5 flex flex-col gap-2.5"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span
                        className="text-[11px] font-bold uppercase tracking-wider"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {col.title}
                      </span>
                      <span
                        className="hc-font-mono rounded-full px-2 py-0.5 text-[11px] font-bold"
                        style={{
                          backgroundColor: col.badgeBg,
                          color: col.badgeFg,
                        }}
                      >
                        {col.items.length}
                      </span>
                    </div>

                    <div
                      data-stage={col.stage}
                      onDragOver={(e) => handleDragOver(e, col.stage)}
                      onDragLeave={() => setDragOverStage(null)}
                      onDrop={(e) => handleDrop(e, col.stage)}
                      className={`hc-drop-zone flex flex-1 flex-col gap-2.5 min-h-[160px] rounded-[8px] p-0.5 transition-colors ${
                        dragOverStage === col.stage ? 'hc-drag-over' : ''
                      }`}
                    >
                      {col.items.length === 0 ? (
                        <div
                          className="flex flex-1 items-center justify-center rounded-[8px] border border-dashed p-3 text-center text-[11px]"
                          style={{
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-on-muted)',
                          }}
                        >
                          {col.emptyLabel}
                        </div>
                      ) : (
                        col.items.map((appt) => {
                          const nextStage = getNextStage(col.stage)
                          const allergies = appt.life_threatening_allergies ?? []
                          return (
                            <article
                              key={appt.id}
                              draggable
                              onDragStart={(e) => handleDragStart(e, appt.id)}
                              onDragEnd={handleDragEnd}
                              className={`hc-patient-card rounded-[10px] border p-2.5 flex flex-col gap-1.5 shadow-sm transition-colors hover:border-[var(--hc-primary)] ${
                                draggedApptId === appt.id ? 'hc-dragging' : ''
                              }`}
                              style={{
                                backgroundColor: 'var(--hc-card)',
                                borderColor: 'var(--hc-outline)',
                              }}
                            >
                              <div className="flex items-center justify-between gap-1">
                                <span
                                  className="hc-font-mono text-[11px] font-bold"
                                  style={{ color: 'var(--hc-primary)' }}
                                >
                                  {formatTimeRange(appt.scheduled_start, appt.scheduled_end)}
                                </span>
                                <GripVertical
                                  className="h-3.5 w-3.5 shrink-0"
                                  style={{ color: 'var(--hc-outline-strong)' }}
                                  aria-hidden="true"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() => onOpenPatientChart(appt.patient_id, 'odontogram')}
                                className="text-left text-sm font-bold leading-snug hover:underline"
                                style={{ color: 'var(--hc-on-surface)' }}
                              >
                                {appt.patient_name ?? 'Unnamed Patient'}
                              </button>

                              {allergies.length > 0 && (
                                <span
                                  role="status"
                                  className="inline-flex items-center gap-1 self-start rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white"
                                >
                                  <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  Allergy: {allergies.join(', ')}
                                </span>
                              )}

                              <p className="text-[11px] truncate" style={{ color: 'var(--hc-on-muted)' }}>
                                {appt.notes || (appt.visit_type === 'walk_in' ? 'Walk-in visit' : 'Scheduled visit')}
                              </p>

                              <div
                                className="flex flex-wrap items-center justify-between gap-1 border-t pt-1.5"
                                style={{ borderColor: 'var(--hc-outline)' }}
                              >
                                <span
                                  className="rounded px-1.5 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor: 'var(--hc-surface-mid)',
                                    color: 'var(--hc-on-muted)',
                                  }}
                                >
                                  {appt.chair_label ?? 'Unassigned'}
                                </span>
                                <span
                                  className="hc-font-mono truncate text-[10px]"
                                  style={{ color: 'var(--hc-on-muted)' }}
                                >
                                  {appt.dentist_name ?? 'Provider'}
                                </span>
                              </div>

                              <select
                                aria-label={`Move ${appt.patient_name ?? 'Unnamed Patient'} to stage`}
                                value={col.stage}
                                disabled={transitionMutation.isPending}
                                onChange={(e) =>
                                  moveAppointmentToStage(appt.id, e.target.value as FlowStage)
                                }
                                className="mt-0.5 w-full rounded-[8px] border px-2 py-1 text-[11px] font-semibold focus:outline-none focus:ring-2 focus:ring-[var(--hc-primary)] disabled:opacity-60"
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

                              {nextStage && (
                                <button
                                  type="button"
                                  disabled={transitionMutation.isPending}
                                  onClick={() => moveAppointmentToStage(appt.id, nextStage.target)}
                                  className="mt-0.5 inline-flex w-full items-center justify-center gap-1 rounded-[8px] border px-2 py-1 text-[11px] font-bold transition-colors hover:bg-[var(--hc-surface-low)]"
                                  style={{
                                    borderColor: 'var(--hc-outline)',
                                    color: 'var(--hc-primary)',
                                  }}
                                >
                                  {nextStage.label}
                                  <ArrowRight className="h-3 w-3" aria-hidden="true" />
                                </button>
                              )}
                            </article>
                          )
                        })
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Compact Summary Card 1: Billing Ledger & SC/PWD Math */}
          <section
            id="billing"
            className="rounded-[14px] border p-5 flex flex-col gap-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2
                  className="hc-font-display text-lg font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Billing Ledger &amp; SC/PWD Math
                </h2>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  BIR-compliant 12% VAT exemption + 20% Senior Citizen / PWD discount breakdown
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div
                className="rounded-[10px] border p-3.5 space-y-2"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--hc-on-muted)' }}>Month Gross Billed</span>
                  <span className="hc-font-mono font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                    {formatPhpCentavos(data?.financial.month_billed_centavos ?? 0)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span style={{ color: 'var(--hc-on-muted)' }}>Month Collected</span>
                  <span className="hc-font-mono font-bold" style={{ color: 'var(--hc-success)' }}>
                    {formatPhpCentavos(data?.financial.month_collected_centavos ?? 0)}
                  </span>
                </div>
                <div
                  className="flex items-center justify-between border-t pt-2 text-xs"
                  style={{ borderColor: 'var(--hc-outline)' }}
                >
                  <span className="font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                    Outstanding AR
                  </span>
                  <span
                    className="hc-font-mono text-sm font-bold"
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
              </div>

              <div className="flex flex-col justify-between gap-3">
                <div
                  className="rounded-[10px] border p-3 text-xs space-y-1"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <p className="font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                    Today&apos;s Net Collections
                  </p>
                  <p className="hc-font-mono text-lg font-bold" style={{ color: 'var(--hc-primary)' }}>
                    {formatPhpCentavos(data?.financial.today_collected_centavos ?? 0)}
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                    Supports Cash, GCash, Maya, Card, Bank &amp; HMO installments.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => onNavigateTab('billing')}
                  className="hc-btn-secondary inline-flex w-full items-center justify-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-bold"
                >
                  Record Payment &amp; Open Billing
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>

          {/* Operational Alerts Panel */}
          <section
            className="rounded-[14px] border p-5 space-y-3.5"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div>
              <h3
                className="hc-font-display text-lg font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Operational Alerts Panel
              </h3>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Click any alert to jump straight into the module and resolve it
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onNavigateTab('inventory')}
                className="w-full rounded-[10px] border p-3 text-left flex items-center justify-between gap-2.5 transition-colors"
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
                <div className="flex items-center gap-2.5 min-w-0">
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
                    <p className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      Low-Stock Inventory
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.inventory.total_items ?? 0} tracked items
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

              <button
                type="button"
                onClick={() => onNavigateTab('inventory')}
                className="w-full rounded-[10px] border p-3 text-left flex items-center justify-between gap-2.5 transition-colors"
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
                <div className="flex items-center gap-2.5 min-w-0">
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
                    <p className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      Overdue Dental Lab Cases
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.lab_cases.active_count ?? 0} active cases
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

              <button
                type="button"
                onClick={() => onNavigateTab('consents')}
                className="w-full rounded-[10px] border p-3 text-left flex items-center justify-between gap-2.5 transition-colors"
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
                <div className="flex items-center gap-2.5 min-w-0">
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
                    <p className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      Missing RA 10173 Consents
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.consents.total_consents ?? 0} sealed on file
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

              <button
                type="button"
                onClick={() => onNavigateTab('reminders')}
                className="w-full rounded-[10px] border p-3 text-left flex items-center justify-between gap-2.5 transition-colors"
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
                <div className="flex items-center gap-2.5 min-w-0">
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
                    <p className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      Pending Patient Reminders
                    </p>
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {data?.reminders.due_now_count ?? 0} due now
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
        </div>

        {/* Right 5 Columns: 5-Surface FDI Odontogram + Treatment Plans + Reminders + Audit Feed */}
        <div className="xl:col-span-5 flex flex-col gap-6">
          {/* Compact Summary Card 2: 5-Surface FDI Odontogram */}
          <section
            id="odontogram"
            className="rounded-[14px] border p-5 flex flex-col gap-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2
                  className="hc-font-display text-lg font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  5-Surface FDI Odontogram
                </h2>
                <p className="truncate text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {featuredChartPatient
                    ? `Active Chart: ${featuredChartPatient.patient_name ?? 'Patient'}`
                    : 'Interactive 5-surface tooth charting & offline outbox'}
                </p>
              </div>
            </div>

            <div
              className="grid grid-cols-4 gap-2 rounded-[10px] border p-3"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              {PREVIEW_TEETH.map((tooth) => (
                <div
                  key={tooth.code}
                  className="flex flex-col items-center gap-1 rounded-[8px] border p-2"
                  style={{
                    backgroundColor: 'var(--hc-card)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <span className="hc-font-mono text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                    {tooth.code}
                  </span>
                  <svg
                    viewBox="0 0 40 40"
                    className="h-9 w-9"
                    aria-label={`Tooth ${tooth.code} 5-surface diagram`}
                  >
                    <polygon
                      points="4,4 36,4 28,12 12,12"
                      fill="var(--hc-surface-mid)"
                      stroke="var(--hc-outline-strong)"
                      strokeWidth="1.2"
                    />
                    <polygon
                      points="4,36 36,36 28,28 12,28"
                      fill="var(--hc-surface-mid)"
                      stroke="var(--hc-outline-strong)"
                      strokeWidth="1.2"
                    />
                    <polygon
                      points="4,4 12,12 12,28 4,36"
                      fill={tooth.leftFill}
                      stroke="var(--hc-outline-strong)"
                      strokeWidth="1.2"
                    />
                    <polygon
                      points="36,4 28,12 28,28 36,36"
                      fill={tooth.rightFill}
                      stroke="var(--hc-outline-strong)"
                      strokeWidth="1.2"
                    />
                    <rect
                      x="12"
                      y="12"
                      width="16"
                      height="16"
                      fill={tooth.centerFill}
                      stroke="var(--hc-outline-strong)"
                      strokeWidth="1.2"
                    />
                  </svg>
                  <span className="truncate text-[11px]" style={{ color: tooth.labelColor }}>
                    {tooth.label}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--hc-primary)' }} />
                  Restored
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--hc-warning)' }} />
                  In Progress
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: 'var(--hc-error)' }} />
                  Caries
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  featuredChartPatient
                    ? onOpenPatientChart(featuredChartPatient.patient_id, 'odontogram')
                    : onNavigateTab('odontogram')
                }
                className="text-xs font-bold hover:underline"
                style={{ color: 'var(--hc-primary)' }}
              >
                Open Full Chart
              </button>
            </div>
          </section>

          {/* Compact Summary Card 3: Treatment Plans */}
          <section
            id="treatment-plans"
            className="rounded-[14px] border p-5 flex flex-col gap-3"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                className="hc-font-display text-lg font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Treatment Plans
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('treatments')}
                className="text-xs font-bold hover:underline"
                style={{ color: 'var(--hc-primary)' }}
              >
                View All Plans
              </button>
            </div>

            <div
              className="rounded-[10px] border p-3.5 flex items-center justify-between gap-3"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div className="flex items-center gap-3 min-w-0">
                <ClipboardList className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                    Phased Care &amp; Clinical SOAP Notes
                  </p>
                  <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                    {data?.lab_cases.active_count ?? 0} active prosthetic/lab cases linked to treatment plans
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateTab('treatments')}
                className="hc-btn-secondary shrink-0 rounded-[8px] px-2.5 py-1.5 text-xs font-bold"
              >
                Open
              </button>
            </div>
          </section>

          {/* Compact Summary Card 4: Reminders & Recall */}
          <section
            id="reminders"
            className="rounded-[14px] border p-5 flex flex-col gap-3"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                className="hc-font-display text-lg font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Reminders &amp; Recall
              </h2>
              <button
                type="button"
                onClick={() => onNavigateTab('reminders')}
                className="hc-btn-secondary rounded-[8px] px-2.5 py-1 text-xs font-bold"
                style={{ color: 'var(--hc-primary)' }}
              >
                Manage Queue
              </button>
            </div>

            <div
              className="rounded-[10px] p-3.5 flex items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--hc-surface-low)' }}
            >
              <div>
                <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                  {data?.reminders.pending_count ?? 0} Pending Recall Reminders
                </p>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {data?.reminders.due_now_count ?? 0} due for immediate SMS/email dispatch
                </p>
              </div>
              <BellRing className="h-5 w-5 shrink-0" style={{ color: 'var(--hc-warning)' }} aria-hidden="true" />
            </div>
          </section>

          {/* Recent Immutable Audit Activity */}
          <section
            className="rounded-[14px] border p-5 space-y-3.5"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3
                  className="hc-font-display text-lg font-bold"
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
              <div className="space-y-2 animate-pulse">
                {[1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="h-12 rounded-[10px]"
                    style={{ backgroundColor: 'var(--hc-surface-low)' }}
                  />
                ))}
              </div>
            ) : data && data.recent_activity.length > 0 ? (
              <ol className="space-y-2">
                {data.recent_activity.map((event) => (
                  <li
                    key={event.id}
                    className="rounded-[10px] border px-3 py-2 space-y-1"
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
                      <span style={{ color: 'var(--hc-on-muted)' }}>on {event.auditable_type}</span>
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
