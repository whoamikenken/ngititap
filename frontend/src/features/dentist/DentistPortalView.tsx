import {
  CalendarDays,
  LayoutDashboard,
  Smile,
  Users,
  Wallet,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { OdontogramChartView } from '../odontogram/OdontogramChartView'
import { NotificationsBell } from '../workspace/NotificationsBell'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import { DentistCommissionsSubView } from './DentistCommissionsSubView'
import { DentistDashboardSubView } from './DentistDashboardSubView'
import { DentistPatientsSubView } from './DentistPatientsSubView'
import { DentistScheduleSubView } from './DentistScheduleSubView'
import { MobileChairsideOdontogram } from './MobileChairsideOdontogram'
import type { DentistPortalTab } from './dentistTypes'

interface DentistNavItem {
  id: DentistPortalTab
  desktopLabel: string
  mobileLabel: string
  icon: typeof LayoutDashboard
}

const DENTIST_NAV_ITEMS: DentistNavItem[] = [
  {
    id: 'dashboard',
    desktopLabel: 'My Dashboard',
    mobileLabel: 'Dashboard',
    icon: LayoutDashboard,
  },
  {
    id: 'schedule',
    desktopLabel: 'My Schedule',
    mobileLabel: 'Schedule',
    icon: CalendarDays,
  },
  {
    id: 'patients',
    desktopLabel: 'My Patients & History',
    mobileLabel: 'Patients',
    icon: Users,
  },
  {
    id: 'odontogram',
    desktopLabel: 'Chairside Odontogram',
    mobileLabel: 'Chart',
    icon: Smile,
  },
  {
    id: 'commissions',
    desktopLabel: 'My Reports & Commission',
    mobileLabel: 'Pay',
    icon: Wallet,
  },
]

export function DentistPortalView({
  token,
  clinicId,
  clinicSlug,
  clinicName,
  role,
  currentUserId,
  currentUserName,
  defaultToothNotation,
}: WorkspaceModuleViewProps) {
  const [activeSubView, setActiveSubView] = useState<DentistPortalTab>('dashboard')
  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null)

  const handleOpenOdontogram = useCallback((patientId: string) => {
    setSelectedPatientId(patientId)
    setActiveSubView('odontogram')
  }, [])

  const handleOpenPatient = useCallback((patientId: string) => {
    setSelectedPatientId(patientId)
    setActiveSubView('patients')
  }, [])

  const activeNavItem =
    DENTIST_NAV_ITEMS.find((item) => item.id === activeSubView) ?? DENTIST_NAV_ITEMS[0]

  return (
    <div className="space-y-5 pb-24 md:pb-6 min-w-0">
      {/* Top Dentist Portal Header: Mobile Title / Desktop Pill Nav + Notifications Bell */}
      <div className="flex items-center justify-between gap-2 min-w-0">
        {/* Mobile Active Section Header (< md) */}
        <div className="flex min-w-0 flex-col md:hidden">
          <span
            className="hc-font-display truncate text-lg font-bold leading-tight"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            {activeNavItem.desktopLabel}
          </span>
          <span className="truncate text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
            {currentUserName} · {clinicName}
          </span>
        </div>

        {/* Desktop Horizontal Rounded-Full Pill Sub-Navigation (md and up) */}
        <nav
          aria-label="Dentist portal navigation"
          className="hidden md:flex min-w-0 flex-1 items-center gap-2 overflow-x-auto hc-scrollbar-none rounded-full border p-1.5"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          {DENTIST_NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activeSubView === item.id
            return (
              <button
                key={item.id}
                type="button"
                data-active={isActive ? 'true' : 'false'}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveSubView(item.id)}
                className="hc-pill-tab inline-flex shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{item.desktopLabel}</span>
              </button>
            )
          })}
        </nav>

        <NotificationsBell token={token} clinicSlug={clinicSlug} className="shrink-0" />
      </div>

      {/* Active Sub-View Content */}
      <div className="min-w-0">
        {activeSubView === 'dashboard' && (
          <DentistDashboardSubView
            token={token}
            clinicSlug={clinicSlug}
            clinicName={clinicName}
            role={role}
            currentUserId={currentUserId}
            currentUserName={currentUserName}
            defaultToothNotation={defaultToothNotation}
            onSwitchSubView={setActiveSubView}
            onOpenOdontogram={handleOpenOdontogram}
            onOpenPatient={handleOpenPatient}
          />
        )}

        {activeSubView === 'schedule' && (
          <DentistScheduleSubView
            token={token}
            clinicSlug={clinicSlug}
            currentUserId={currentUserId}
            onOpenOdontogram={handleOpenOdontogram}
            onOpenPatient={handleOpenPatient}
          />
        )}

        {activeSubView === 'patients' && (
          <DentistPatientsSubView
            token={token}
            clinicSlug={clinicSlug}
            role={role}
            selectedPatientId={selectedPatientId}
            onSelectPatient={setSelectedPatientId}
            onOpenOdontogram={handleOpenOdontogram}
          />
        )}

        {activeSubView === 'odontogram' && (
          <section aria-label="Chairside Odontogram" className="space-y-4 min-w-0">
            <div
              className="rounded-[16px] border p-4 sm:p-5 flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div>
                <h2
                  className="hc-font-display text-2xl font-bold leading-tight"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Chairside Odontogram
                </h2>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Live 5-surface interactive tooth chart with offline-resilient Dexie outbox sync.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveSubView('patients')}
                className="hc-btn-secondary rounded-full px-3.5 py-1.5 text-xs font-bold"
              >
                Switch Patient
              </button>
            </div>

            {/* Thumb-friendly Mobile Chairside Odontogram (< 768px) */}
            <div className="md:hidden">
              <MobileChairsideOdontogram
                token={token}
                clinicId={clinicId}
                clinicSlug={clinicSlug}
                role={role}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                defaultToothNotation={defaultToothNotation}
                initialPatientId={selectedPatientId}
                onSelectPatient={setSelectedPatientId}
              />
            </div>

            {/* Desktop Full 5-Surface Odontogram (>= 768px) */}
            <div className="hidden md:block">
              <OdontogramChartView
                token={token}
                clinicId={clinicId}
                clinicSlug={clinicSlug}
                role={role}
                currentUserId={currentUserId}
                currentUserName={currentUserName}
                defaultToothNotation={defaultToothNotation}
                initialPatientId={selectedPatientId}
                onSelectPatient={setSelectedPatientId}
              />
            </div>
          </section>
        )}

        {activeSubView === 'commissions' && (
          <DentistCommissionsSubView
            token={token}
            clinicSlug={clinicSlug}
            onOpenOdontogram={handleOpenOdontogram}
          />
        )}
      </div>

      {/* Mobile Fixed Bottom 5-Icon Navigation Bar (< md, 390x844) */}
      <nav
        aria-label="Dentist mobile navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t md:hidden"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="mx-auto grid max-w-md grid-cols-5 gap-0.5 px-1.5 py-2">
          {DENTIST_NAV_ITEMS.map((item) => {
            const Icon = item.icon
            const isActive = activeSubView === item.id
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => setActiveSubView(item.id)}
                className="flex flex-col items-center justify-center gap-1 rounded-[12px] py-1.5 text-[11px] font-bold transition-colors"
                style={{
                  backgroundColor: isActive ? 'var(--hc-primary-container)' : 'transparent',
                  color: isActive ? 'var(--hc-on-primary-container)' : 'var(--hc-on-muted)',
                }}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate leading-none">{item.mobileLabel}</span>
              </button>
            )
          })}
        </div>
      </nav>
    </div>
  )
}
