import { useQuery } from '@tanstack/react-query'
import { ClipboardList, Shield, Smile } from 'lucide-react'
import { SkeletonBlock } from '../../../components/SkeletonBlock'
import {
  type PatientTreatmentPlan,
  fetchPatientPortalTreatments,
  formatDateTimeShort,
  formatPhpCentavos,
  humanizeCode,
} from './types'

interface TreatmentHistoryTabProps {
  token: string
  clinicSlug: string
}

function PlanStatusBadge({ status }: { status: PatientTreatmentPlan['status'] }) {
  const styles: Record<PatientTreatmentPlan['status'], { bg: string; color: string }> = {
    draft: { bg: 'var(--hc-surface-high)', color: 'var(--hc-on-muted)' },
    proposed: { bg: 'var(--hc-warning-bg)', color: 'var(--hc-on-warning-bg)' },
    approved: { bg: 'var(--hc-primary-container)', color: 'var(--hc-on-primary-container)' },
    in_progress: { bg: 'var(--hc-secondary-container)', color: 'var(--hc-on-secondary-container)' },
    completed: { bg: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)' },
    cancelled: { bg: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' },
  }
  const style = styles[status] ?? styles.draft

  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide"
      style={{ backgroundColor: style.bg, color: style.color }}
    >
      {humanizeCode(status)}
    </span>
  )
}

export function TreatmentHistoryTab({ token, clinicSlug }: TreatmentHistoryTabProps) {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patient', 'me', 'treatments'],
    queryFn: () => fetchPatientPortalTreatments(token, clinicSlug),
  })

  if (isLoading) {
    return (
      <SkeletonBlock
        variant="cards"
        count={3}
        label="Loading your treatment plans and tooth history…"
      />
    )
  }

  if (isError || !data) {
    return (
      <div
        role="alert"
        className="rounded-2xl p-4 text-sm"
        style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
      >
        {error instanceof Error ? error.message : 'Unable to load treatment history.'}
      </div>
    )
  }

  const { treatment_plans: plans, odontogram_summary: odontogram, meta } = data
  const conditionEntries = Object.entries(odontogram.condition_counts)

  return (
    <div className="space-y-6">
      {/* Header & Summary KPIs */}
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="hc-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Treatment Plans
          </p>
          <p className="hc-font-mono mt-1 text-2xl font-bold" style={{ color: 'var(--hc-on-surface)' }}>
            {meta.total_plans}
          </p>
        </div>

        <div className="hc-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Total Estimated Care
          </p>
          <p className="hc-font-mono mt-1 text-xl font-bold" style={{ color: 'var(--hc-primary)' }}>
            {formatPhpCentavos(meta.total_estimated_centavos)}
          </p>
        </div>

        <div className="hc-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
            Charted Teeth ({odontogram.default_tooth_notation.toUpperCase()})
          </p>
          <p className="hc-font-mono mt-1 text-2xl font-bold" style={{ color: 'var(--hc-on-surface)' }}>
            {odontogram.teeth_charted_count}
          </p>
        </div>
      </section>

      {/* Phased Treatment Plans */}
      <section className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2
            className="hc-font-display flex items-center gap-2 text-xl font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <ClipboardList className="h-5 w-5" style={{ color: 'var(--hc-primary)' }} />
            Phased Treatment Plans
          </h2>
        </div>

        {plans.length === 0 ? (
          <div className="hc-card p-6 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            No treatment plans have been shared on your chart yet.
          </div>
        ) : (
          <div className="space-y-4">
            {plans.map((plan) => (
              <article key={plan.id} className="hc-card p-5 space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        className="hc-font-display text-lg font-semibold"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {plan.title}
                      </h3>
                      <PlanStatusBadge status={plan.status} />
                    </div>
                    <p className="mt-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      {plan.created_by_name ? `Prepared by ${plan.created_by_name}` : 'Clinic Care Plan'}
                      {plan.approved_at ? ` · Approved ${formatDateTimeShort(plan.approved_at)}` : ''}
                    </p>
                    {plan.notes && (
                      <p className="mt-2 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
                        {plan.notes}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0 text-left sm:text-right">
                    <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                      Estimated Total
                    </p>
                    <p className="hc-font-mono text-base font-bold" style={{ color: 'var(--hc-primary)' }}>
                      {formatPhpCentavos(plan.total_estimated_centavos)}
                    </p>
                  </div>
                </div>

                {/* Phase Summaries */}
                {plan.phase_summaries.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {plan.phase_summaries.map((phase) => (
                      <span
                        key={phase.phase_number}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                        style={{
                          backgroundColor: 'var(--hc-surface-mid)',
                          color: 'var(--hc-on-surface)',
                        }}
                      >
                        <span>Phase {phase.phase_number}</span>
                        <span className="hc-font-mono font-semibold">
                          {formatPhpCentavos(phase.estimated_cost_centavos)}
                        </span>
                      </span>
                    ))}
                  </div>
                )}

                {/* Procedures Table / Cards */}
                {plan.items.length > 0 && (
                  <ul className="space-y-2">
                    {plan.items.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-col gap-2 rounded-xl p-3 sm:flex-row sm:items-center sm:justify-between"
                        style={{
                          backgroundColor: 'var(--hc-surface-low)',
                          border: '1px solid var(--hc-outline)',
                        }}
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className="rounded-md px-2 py-0.5 text-[11px] font-semibold"
                              style={{
                                backgroundColor: 'var(--hc-secondary-container)',
                                color: 'var(--hc-on-secondary-container)',
                              }}
                            >
                              Phase {item.phase_number}
                            </span>
                            {item.tooth_fdi !== null && (
                              <span
                                className="hc-font-mono rounded-md px-2 py-0.5 text-[11px] font-bold"
                                style={{
                                  backgroundColor: 'var(--hc-primary-container)',
                                  color: 'var(--hc-on-primary-container)',
                                }}
                              >
                                FDI #{item.tooth_fdi}
                              </span>
                            )}
                            {item.procedure_code && (
                              <span
                                className="hc-font-mono text-[11px]"
                                style={{ color: 'var(--hc-on-muted)' }}
                              >
                                {item.procedure_code}
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                            {item.description}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-3 sm:justify-end shrink-0">
                          <span
                            className="rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase"
                            style={{
                              backgroundColor: 'var(--hc-surface-high)',
                              color: 'var(--hc-on-muted)',
                            }}
                          >
                            {humanizeCode(item.status)}
                          </span>
                          <span
                            className="hc-font-mono text-sm font-semibold"
                            style={{ color: 'var(--hc-on-surface)' }}
                          >
                            {formatPhpCentavos(item.estimated_cost_centavos)}
                          </span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Read-Only Odontogram Tooth History */}
      <section className="hc-card p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2
            className="hc-font-display flex items-center gap-2 text-xl font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <Smile className="h-5 w-5" style={{ color: 'var(--hc-secondary)' }} />
            Odontogram Tooth History
          </h2>
          <span
            className="inline-flex items-center gap-1.5 text-xs"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            <Shield className="h-3.5 w-3.5" aria-hidden="true" />
            Read-only clinical summary
          </span>
        </div>

        {conditionEntries.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {conditionEntries.map(([code, count]) => (
              <span
                key={code}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  border: '1px solid var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                <span>{humanizeCode(code)}</span>
                <strong className="hc-font-mono">{count}</strong>
              </span>
            ))}
          </div>
        )}

        {odontogram.entries.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            No odontogram tooth findings recorded yet.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {odontogram.entries.map((entry) => (
              <li
                key={entry.id}
                className="flex flex-col gap-2 rounded-xl p-3.5 sm:flex-row sm:items-center sm:justify-between"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  border: '1px solid var(--hc-outline)',
                }}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="hc-font-mono rounded-md px-2 py-0.5 text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--hc-primary-container)',
                        color: 'var(--hc-on-primary-container)',
                      }}
                    >
                      Tooth #{entry.display_tooth}
                    </span>
                    <span
                      className="text-xs font-semibold uppercase tracking-wide"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      {humanizeCode(entry.condition_code)}
                    </span>
                    <span className="text-xs capitalize" style={{ color: 'var(--hc-on-muted)' }}>
                      · {entry.surface} surface
                    </span>
                  </div>
                  {entry.notes && (
                    <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      {entry.notes}
                    </p>
                  )}
                </div>

                <div className="shrink-0 text-left sm:text-right">
                  <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                    {formatDateTimeShort(entry.recorded_at)}
                  </p>
                  {entry.recorded_by_name && (
                    <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {entry.recorded_by_name}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
