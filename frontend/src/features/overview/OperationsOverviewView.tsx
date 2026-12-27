import { ArrowRight, CalendarDays, ClipboardList, Receipt, Users } from 'lucide-react'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'

export function OperationsOverviewView({
  clinicName,
  clinicSlug,
  role,
  currentUserName,
  defaultToothNotation,
  onNavigateTab,
}: WorkspaceModuleViewProps) {
  return (
    <div className="mt-6 space-y-6">
      <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
        <section
          className="md:col-span-8 rounded-[16px] border p-6 space-y-4"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className="inline-flex items-center rounded-full px-3 py-1 text-xs font-bold"
              style={{
                backgroundColor: 'var(--hc-primary-container)',
                color: 'var(--hc-on-primary-container)',
              }}
            >
              Editorial Studio Operations
            </span>
            <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              {clinicSlug} · {defaultToothNotation.toUpperCase()}
            </span>
          </div>

          <h2
            className="hc-font-display text-2xl font-bold leading-tight"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Welcome back, {currentUserName}
          </h2>
          <p className="text-sm leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
            Live studio KPIs, chair utilization, walk-in queue alerts, and daily collection
            summaries for <strong>{clinicName}</strong> ({role.replace('_', ' ')}) mount in this
            12-column bento overview.
          </p>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => onNavigateTab('patients')}
              className="hc-btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              Open Patient Directory
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('schedule')}
              className="hc-btn-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
            >
              <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
              View Today&apos;s Schedule
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('billing')}
              className="hc-btn-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              Open Billing
            </button>
          </div>
        </section>

        <aside
          className="md:col-span-4 rounded-[16px] border p-6 flex flex-col justify-between gap-4"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="space-y-2">
            <p
              className="text-xs font-bold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Quick Clinical Jump
            </p>
            <h3
              className="hc-font-display text-xl font-semibold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Chairside Modules
            </h3>
            <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
              Switch straight into odontogram charting, treatment phases, or digital consent intake.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => onNavigateTab('odontogram')}
              className="hc-btn-secondary flex items-center justify-between rounded-[10px] px-3.5 py-2.5 text-xs font-bold"
            >
              <span>Launch Odontogram</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('treatments')}
              className="hc-btn-secondary flex items-center justify-between rounded-[10px] px-3.5 py-2.5 text-xs font-bold"
            >
              <span className="inline-flex items-center gap-1.5">
                <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
                Review Treatment Plans
              </span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </aside>
      </div>
    </div>
  )
}
