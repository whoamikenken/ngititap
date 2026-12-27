import { Building2, ClipboardList, Palette, ShieldAlert, ShieldCheck, Users } from 'lucide-react'
import { useState } from 'react'
import type { ClinicRole, ClinicSettingsRecord } from '../../types/api'
import { AuditLogPanel } from './AuditLogPanel'
import { ClinicProfilePanel } from './ClinicProfilePanel'
import { LandingBuilderPanel } from './LandingBuilderPanel'
import { ProcedureCatalogPanel } from './ProcedureCatalogPanel'
import { StaffRosterPanel } from './StaffRosterPanel'

type SettingsSubPanel = 'landing' | 'profile' | 'procedures' | 'staff' | 'audit'

interface ClinicSettingsViewProps {
  token: string
  clinicSlug: string
  role: ClinicRole
  currentUserId: string
  onClinicUpdated?: (clinic: ClinicSettingsRecord) => void
}

const SUB_PANELS: { id: SettingsSubPanel; label: string; icon: typeof Palette }[] = [
  { id: 'landing', label: 'Landing Page Builder', icon: Palette },
  { id: 'profile', label: 'Clinic Profile Settings', icon: Building2 },
  { id: 'procedures', label: 'Procedures & Fees', icon: ClipboardList },
  { id: 'staff', label: 'Staff Roster & Invites', icon: Users },
  { id: 'audit', label: 'Audit Trail & Compliance', icon: ShieldCheck },
]

export function ClinicSettingsView({
  token,
  clinicSlug,
  role,
  currentUserId,
  onClinicUpdated,
}: ClinicSettingsViewProps) {
  const [activeSubPanel, setActiveSubPanel] = useState<SettingsSubPanel>('landing')

  if (role !== 'owner') {
    return (
      <div className="mt-6 max-w-xl rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950 flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">Clinic Owner Access Required</p>
          <p className="text-amber-900">
            Only clinic <strong>owners</strong> can customize the Zone 1 landing page, update clinic
            tax and tooth notation settings, or manage the clinic staff roster.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="mt-5 space-y-6">
      {/* Sub-panel navigation */}
      <div
        role="tablist"
        aria-label="Clinic settings sections"
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-3"
      >
        {SUB_PANELS.map((panel) => {
          const Icon = panel.icon
          const isActive = activeSubPanel === panel.id
          return (
            <button
              key={panel.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setActiveSubPanel(panel.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                isActive
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200/80'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {panel.label}
            </button>
          )
        })}
      </div>

      {activeSubPanel === 'landing' && (
        <LandingBuilderPanel token={token} clinicSlug={clinicSlug} />
      )}

      {activeSubPanel === 'profile' && (
        <ClinicProfilePanel
          token={token}
          clinicSlug={clinicSlug}
          onClinicUpdated={onClinicUpdated}
        />
      )}

      {activeSubPanel === 'procedures' && (
        <ProcedureCatalogPanel token={token} clinicSlug={clinicSlug} />
      )}

      {activeSubPanel === 'staff' && (
        <StaffRosterPanel
          token={token}
          clinicSlug={clinicSlug}
          currentUserId={currentUserId}
        />
      )}

      {activeSubPanel === 'audit' && (
        <AuditLogPanel token={token} clinicSlug={clinicSlug} />
      )}
    </div>
  )
}
