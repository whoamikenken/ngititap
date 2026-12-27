import { ArrowRight, CalendarDays, ClipboardList, Smile, Stethoscope } from 'lucide-react'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'

export function DentistPortalView({
  clinicName,
  clinicSlug,
  role,
  currentUserName,
  defaultToothNotation,
  onNavigateTab,
}: WorkspaceModuleViewProps) {
  return (
    <div className="space-y-6">
      <section
        className="rounded-[16px] border p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              color: 'var(--hc-on-primary-container)',
            }}
          >
            <Stethoscope className="h-3.5 w-3.5" aria-hidden="true" />
            Dentist Chairside Portal
          </span>
          <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            {clinicSlug} · {role.replace('_', ' ')} · {defaultToothNotation.toUpperCase()}
          </span>
        </div>

        <div className="space-y-1.5">
          <h1
            className="hc-font-display text-3xl font-bold leading-tight"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Chairside Workbench — {currentUserName}
          </h1>
          <p className="text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            Dedicated clinical cockpit for <strong>{clinicName}</strong> featuring today&apos;s
            assigned chair queue, quick FDI odontogram launch, SOAP notes, and commission tracker.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 pt-2 sm:grid-cols-3">
          <button
            type="button"
            onClick={() => onNavigateTab('schedule')}
            className="hc-btn-secondary flex items-center justify-between rounded-[12px] px-4 py-3 text-left text-xs font-bold"
          >
            <span className="inline-flex items-center gap-2">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Today&apos;s Chair Queue
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('odontogram')}
            className="hc-btn-secondary flex items-center justify-between rounded-[12px] px-4 py-3 text-left text-xs font-bold"
          >
            <span className="inline-flex items-center gap-2">
              <Smile className="h-4 w-4" aria-hidden="true" />
              Open Odontogram
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigateTab('treatments')}
            className="hc-btn-secondary flex items-center justify-between rounded-[12px] px-4 py-3 text-left text-xs font-bold"
          >
            <span className="inline-flex items-center gap-2">
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              Treatment Plans &amp; SOAP
            </span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  )
}
