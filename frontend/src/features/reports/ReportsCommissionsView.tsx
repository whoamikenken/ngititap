import { ArrowRight, BarChart3 } from 'lucide-react'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'

export function ReportsCommissionsView({
  clinicName,
  clinicSlug,
  role,
  onNavigateTab,
}: WorkspaceModuleViewProps) {
  return (
    <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-12">
      <section
        className="md:col-span-12 rounded-[16px] border p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
            style={{
              backgroundColor: 'var(--hc-success-bg)',
              color: 'var(--hc-on-success-bg)',
            }}
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Reports &amp; Dentist Commissions
          </span>
          <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            {clinicSlug} · {role}
          </span>
        </div>

        <h2 className="hc-font-display text-2xl font-bold" style={{ color: 'var(--hc-on-surface)' }}>
          Revenue Analytics, BIR Collections &amp; Provider Payouts
        </h2>
        <p className="max-w-2xl text-sm leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
          Monthly collections, SC/PWD discount summaries, payment method breakdowns, and associate
          dentist commission statements for <strong>{clinicName}</strong> will render here.
        </p>

        <button
          type="button"
          onClick={() => onNavigateTab('billing')}
          className="hc-btn-primary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
        >
          Open Billing Ledger
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </section>
    </div>
  )
}
