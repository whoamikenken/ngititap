import { ArrowRight, Package } from 'lucide-react'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'

export function InventoryLabView({
  clinicName,
  clinicSlug,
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
              backgroundColor: 'var(--hc-warning-bg)',
              color: 'var(--hc-on-warning-bg)',
            }}
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Inventory &amp; Dental Lab Tracking
          </span>
          <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            {clinicSlug}
          </span>
        </div>

        <h2 className="hc-font-display text-2xl font-bold" style={{ color: 'var(--hc-on-surface)' }}>
          Consumables, Low-Stock Alerts &amp; Prosthetic Lab Cases
        </h2>
        <p className="max-w-2xl text-sm leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
          Track composite resins, anesthetic cartridges, sterilization pouches, and external dental
          lab cases (crowns, aligners, dentures) for <strong>{clinicName}</strong>.
        </p>

        <button
          type="button"
          onClick={() => onNavigateTab('overview')}
          className="hc-btn-secondary inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-bold"
        >
          Back to Operations Overview
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </section>
    </div>
  )
}
