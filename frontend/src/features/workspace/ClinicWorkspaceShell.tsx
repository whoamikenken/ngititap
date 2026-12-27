import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  CloudUpload,
  Database,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Receipt,
  RefreshCw,
  Settings,
  Smile,
  Stethoscope,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { fetchClinicLanding } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { getClinicDb } from '../../lib/dexie'
import { useOutboxSync } from '../../lib/sync'
import { resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useWorkspaceTheme } from '../../lib/workspaceTheme'
import type { ClinicRole } from '../../types/api'
import { BillingLedgerView } from '../billing/BillingLedgerView'
import { ClinicalWorkspaceView } from '../clinical/ClinicalWorkspaceView'
import { DigitalConsentIntakeView } from '../consents/DigitalConsentIntakeView'
import { DentistPortalView } from '../dentist/DentistPortalView'
import { InventoryLabView } from '../inventory/InventoryLabView'
import { OdontogramChartView } from '../odontogram/OdontogramChartView'
import { OperationsOverviewView } from '../overview/OperationsOverviewView'
import { PatientDirectoryView } from '../patients/PatientDirectoryView'
import { PatientPortalView } from '../patients/PatientPortalView'
import { RemindersQueueView } from '../reminders/RemindersQueueView'
import { ReportsCommissionsView } from '../reports/ReportsCommissionsView'
import { DentistsRosterView } from '../roster/DentistsRosterView'
import { ScheduleQueueView } from '../schedule/ScheduleQueueView'
import { ClinicSettingsView } from '../settings/ClinicSettingsView'
import type { PortalMode, WorkspaceModuleViewProps, WorkspaceTab } from './workspaceTypes'

interface WorkspaceModuleDef {
  id: WorkspaceTab
  label: string
  description: string
  icon: typeof CalendarDays
  ownerOnly?: boolean
  hideForReceptionist?: boolean
}

const MODULES: WorkspaceModuleDef[] = [
  {
    id: 'overview',
    label: 'Operations Overview',
    description: 'Studio KPIs, chair utilization, walk-in queue pulse, and daily collections.',
    icon: LayoutDashboard,
  },
  {
    id: 'patients',
    label: 'Patients & Charts',
    description: 'Walk-in & portal patient directory, persistent allergy alerts, and RA 9484 archiving.',
    icon: Users,
  },
  {
    id: 'schedule',
    label: 'Schedule & Queue',
    description: 'Chairside appointments, walk-in queue, and dentist slot availability.',
    icon: CalendarDays,
  },
  {
    id: 'odontogram',
    label: '5-Surface FDI Odontogram',
    description: 'Interactive FDI / Universal / Palmer tooth charting with offline Dexie outbox.',
    icon: Smile,
  },
  {
    id: 'treatments',
    label: 'Treatment Plans',
    description: 'Phased dental treatment plans, consent PDFs, and clinical SOAP notes.',
    icon: ClipboardList,
  },
  {
    id: 'billing',
    label: 'Billing Ledger & SC/PWD Math',
    description: 'Philippine BIR VAT/Non-VAT invoicing, 20% Senior/PWD discount math, and installments.',
    icon: Receipt,
  },
  {
    id: 'inventory',
    label: 'Inventory & Lab Tracking',
    description: 'Clinical consumables stock levels, low-stock alerts, and external prosthetic lab cases.',
    icon: Package,
  },
  {
    id: 'reports',
    label: 'Reports & Commissions',
    description: 'Revenue analytics, BIR VAT/SC/PWD summaries, and associate dentist commission statements.',
    icon: BarChart3,
    hideForReceptionist: true,
  },
  {
    id: 'consents',
    label: 'Digital Consent & Intake',
    description: 'RA 10173 privacy consents, digital procedure authorizations, and sealed PDF verification.',
    icon: FileCheck2,
  },
  {
    id: 'reminders',
    label: 'Reminders',
    description: 'Automated 6-month recall and orthodontic adjustment SMS/email reminders.',
    icon: Bell,
  },
  {
    id: 'roster',
    label: 'Dentists & Roster',
    description: 'Clinic providers, PRC licenses, specialties, chair schedules, and associate profiles.',
    icon: Stethoscope,
  },
  {
    id: 'settings',
    label: 'Settings / Landing Builder',
    description: 'Owner-only Zone 1 landing builder, clinic tax/notation settings, and staff roster.',
    icon: Settings,
    ownerOnly: true,
  },
]

function getAuthorizedModules(role: ClinicRole | null | undefined): WorkspaceModuleDef[] {
  if (!role || role === 'owner') {
    return MODULES
  }

  return MODULES.filter((mod) => {
    if (mod.ownerOnly) {
      return false
    }
    if (role === 'receptionist' && mod.hideForReceptionist) {
      return false
    }
    return true
  })
}

/**
 * Zone 3 — Authenticated Studio Ivory & Cobalt ("Hybrid Cobalt") Workspace Shell (`/app/*`).
 * Strictly scoped inside `.hc-workspace-scope` with Light/Dark mode persistence,
 * Portal Mode Switcher, and full-width horizontal pill module navigation.
 */
export function ClinicWorkspaceShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { isAuthenticated, user, token, memberships, setSession, logout } = useAuth()
  const { theme, isDark, toggleTheme } = useWorkspaceTheme()
  const clinicSlug = resolveClinicSlug(location.search)

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview')
  const [portalModeOverride, setPortalModeOverride] = useState<PortalMode | null>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [selectedChartPatientId, setSelectedChartPatientId] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)
  const [dexieStatus, setDexieStatus] = useState<string>('Initializing…')

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const activeMembership =
    memberships.find((m) => m.clinic_slug === clinicSlug) ?? memberships[0] ?? null

  const activeClinicId = activeMembership?.clinic_id ?? null
  const activeClinicSlug = activeMembership?.clinic_slug ?? clinicSlug
  const activeRole: ClinicRole | null = activeMembership?.role ?? null
  const isPatientRole = activeRole === 'patient'
  const isClinicalProviderRole =
    activeRole === 'associate_dentist' || activeRole === 'hygienist'
  const canSwitchPortal = activeRole === 'owner' || isClinicalProviderRole

  const defaultPortalMode: PortalMode = isClinicalProviderRole ? 'dentist' : 'admin'
  const portalMode: PortalMode = canSwitchPortal
    ? (portalModeOverride ?? defaultPortalMode)
    : 'admin'

  const visibleModules = useMemo(() => getAuthorizedModules(activeRole), [activeRole])

  const effectiveTab: WorkspaceTab = visibleModules.some((m) => m.id === activeTab)
    ? activeTab
    : (visibleModules[0]?.id ?? 'overview')

  const outboxSync = useOutboxSync(
    !isPatientRole ? activeClinicId : null,
    !isPatientRole ? activeClinicSlug : null,
    !isPatientRole ? token : null,
  )

  // Initialize strictly tenant-isolated Dexie IndexedDB (`ngititap_${clinicId}`)
  useEffect(() => {
    if (!activeClinicId) return
    let cancelled = false
    const db = getClinicDb(activeClinicId)
    db.clinicMeta
      .put({
        key: 'last_opened_slug',
        value: activeClinicSlug,
        updatedAt: new Date().toISOString(),
      })
      .then(() => {
        if (!cancelled) {
          setDexieStatus(`ngititap_${activeClinicId.slice(0, 8)}… (ready)`)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDexieStatus('IndexedDB unavailable')
        }
      })

    return () => {
      cancelled = true
    }
  }, [activeClinicId, activeClinicSlug])

  const { data: landingData } = useQuery({
    queryKey: ['clinic', activeClinicSlug, 'landing'],
    queryFn: () => fetchClinicLanding(activeClinicSlug),
    enabled: Boolean(activeClinicSlug),
  })

  const handleNavigateTab = useCallback(
    (tab: WorkspaceTab) => {
      const targetAllowed = visibleModules.some((m) => m.id === tab)
      setActiveTab(targetAllowed ? tab : (visibleModules[0]?.id ?? 'overview'))
      if (canSwitchPortal) {
        setPortalModeOverride('admin')
      }
      setMobileNavOpen(false)
    },
    [canSwitchPortal, visibleModules],
  )

  const handleOpenPatientChart = useCallback(
    (patientId: string, targetTab: 'odontogram' | 'treatments' = 'odontogram') => {
      setSelectedChartPatientId(patientId)
      setActiveTab(targetTab)
      if (canSwitchPortal) {
        setPortalModeOverride('admin')
      }
      setMobileNavOpen(false)
    },
    [canSwitchPortal],
  )

  const currentModule =
    visibleModules.find((m) => m.id === effectiveTab) ?? visibleModules[0] ?? MODULES[0]
  const resolvedClinicName =
    landingData?.clinic.name ?? activeMembership?.clinic_name ?? activeClinicSlug
  const workspaceTabTitle = isPatientRole
    ? `Patient Portal — ${resolvedClinicName}`
    : portalMode === 'dentist'
      ? `Dentist Portal — ${resolvedClinicName}`
      : `${currentModule.label} — ${resolvedClinicName}`

  useDocumentTitle(isAuthenticated && user ? workspaceTabTitle : undefined)

  if (!isAuthenticated || !user) {
    return <Navigate to={withTenantPath('/login', clinicSlug)} replace />
  }

  async function handleLogout() {
    await logout()
    navigate(withTenantPath('/', activeClinicSlug), { replace: true })
  }

  const defaultToothNotation = landingData?.clinic.default_tooth_notation ?? 'fdi'

  const sharedViewProps: WorkspaceModuleViewProps | null =
    token && activeClinicId && activeMembership
      ? {
          token,
          clinicId: activeClinicId,
          clinicSlug: activeClinicSlug,
          clinicName: resolvedClinicName,
          role: activeMembership.role,
          currentUserId: user.id,
          currentUserName: user.name,
          defaultToothNotation,
          onNavigateTab: handleNavigateTab,
          onOpenPatientChart: handleOpenPatientChart,
        }
      : null

  const showHorizontalNav = !isPatientRole && portalMode === 'admin'

  return (
    <div
      className="hc-workspace-scope min-h-screen flex flex-col"
      data-workspace-theme={theme}
    >
      {/* Full-Width Sticky Studio Top Header */}
      <header
        className="sticky top-0 z-30 border-b"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {/* Clinic Identity & User Pill */}
          <div className="flex min-w-0 items-center gap-3">
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-xs font-bold tracking-wide"
              style={{
                backgroundColor: 'var(--hc-primary)',
                color: 'var(--hc-on-primary)',
              }}
            >
              NT
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="hc-font-display truncate text-lg font-bold leading-tight"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {resolvedClinicName}
                </span>
                <span
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold capitalize"
                  style={{
                    backgroundColor: 'var(--hc-primary-container)',
                    color: 'var(--hc-on-primary-container)',
                  }}
                >
                  <Building2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {activeMembership?.role.replace('_', ' ') ?? 'member'}
                </span>
              </div>
              <p className="truncate text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                {user.name} · {user.email}
              </p>
            </div>
          </div>

          {/* Right Controls: Portal Switcher, Theme Toggle, Connectivity, Outbox, Links */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Portal Mode Switcher (Owner & Clinical Providers) */}
            {canSwitchPortal && (
              <div
                role="group"
                aria-label="Workspace portal mode"
                className="inline-flex items-center rounded-full border p-0.5"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <button
                  type="button"
                  onClick={() => setPortalModeOverride('admin')}
                  aria-pressed={portalMode === 'admin'}
                  className="rounded-full px-3 py-1 text-xs font-bold transition-colors"
                  style={
                    portalMode === 'admin'
                      ? {
                          backgroundColor: 'var(--hc-primary)',
                          color: 'var(--hc-on-primary)',
                        }
                      : {
                          color: 'var(--hc-on-muted)',
                        }
                  }
                >
                  {activeRole === 'owner' ? 'Admin Studio' : 'Clinic Modules'}
                </button>
                <button
                  type="button"
                  onClick={() => setPortalModeOverride('dentist')}
                  aria-pressed={portalMode === 'dentist'}
                  className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition-colors"
                  style={
                    portalMode === 'dentist'
                      ? {
                          backgroundColor: 'var(--hc-primary)',
                          color: 'var(--hc-on-primary)',
                        }
                      : {
                          color: 'var(--hc-on-muted)',
                        }
                  }
                >
                  <Stethoscope className="h-3 w-3" aria-hidden="true" />
                  Dentist Portal
                </button>
              </div>
            )}

            {/* Light / Dark Mode Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
            >
              {isDark ? (
                <>
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>

            {/* Online / Offline Connectivity Badge */}
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
              style={
                isOnline
                  ? {
                      backgroundColor: 'var(--hc-success-bg)',
                      color: 'var(--hc-on-success-bg)',
                    }
                  : {
                      backgroundColor: 'var(--hc-warning-bg)',
                      color: 'var(--hc-on-warning-bg)',
                    }
              }
            >
              {isOnline ? (
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {isOnline ? 'Online' : 'Offline Mode'}
            </span>

            {/* Tenant-Isolated Offline Outbox Status Badge + Manual Sync Now */}
            {!isPatientRole && (
              <div className="inline-flex items-center gap-1.5">
                <span
                  aria-live="polite"
                  title={
                    outboxSync.failedCount > 0 && outboxSync.lastError
                      ? outboxSync.lastError
                      : outboxSync.lastSyncedAt
                        ? `Last synced ${new Date(outboxSync.lastSyncedAt).toLocaleTimeString()}`
                        : 'Local tenant Dexie outbox queue'
                  }
                  className="hc-font-mono inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
                  style={
                    outboxSync.failedCount > 0
                      ? {
                          backgroundColor: 'var(--hc-error-bg)',
                          color: 'var(--hc-on-error-bg)',
                        }
                      : outboxSync.pendingCount > 0
                        ? {
                            backgroundColor: 'var(--hc-warning-bg)',
                            color: 'var(--hc-on-warning-bg)',
                          }
                        : {
                            backgroundColor: 'var(--hc-surface-mid)',
                            color: 'var(--hc-on-muted)',
                          }
                  }
                >
                  {outboxSync.failedCount > 0 ? (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <CloudUpload className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {outboxSync.failedCount > 0
                    ? `${outboxSync.pendingCount > 0 ? `${outboxSync.pendingCount} pending · ` : ''}${outboxSync.failedCount} failed`
                    : `${outboxSync.pendingCount} pending`}
                </span>

                <button
                  type="button"
                  disabled={!isOnline || outboxSync.isSyncing}
                  onClick={() => void outboxSync.syncNow()}
                  title={
                    !isOnline
                      ? 'Reconnect to the internet to sync queued changes'
                      : 'Flush queued offline outbox mutations now'
                  }
                  className={`inline-flex items-center gap-1.5 rounded-[10px] px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
                    outboxSync.totalCount > 0 ? '' : 'hc-btn-secondary'
                  }`}
                  style={
                    outboxSync.totalCount > 0
                      ? {
                          backgroundColor: 'var(--hc-warning)',
                          color: 'var(--hc-on-warning)',
                        }
                      : undefined
                  }
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${outboxSync.isSyncing ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  {outboxSync.isSyncing ? 'Syncing…' : 'Sync Now'}
                </button>
              </div>
            )}

            <Link
              to={withTenantPath('/', activeClinicSlug)}
              className="hc-btn-secondary rounded-[10px] px-3 py-1.5 text-xs font-bold"
            >
              View Public Page
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 text-xs font-bold"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>

        {/* Full-Width Horizontal Pill Module Navigation Bar */}
        {showHorizontalNav && (
          <div
            className="border-t"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="mx-auto flex w-full max-w-[1440px] items-center gap-2 px-4 py-2.5 sm:px-6">
              {/* Compact Mobile Drawer Trigger (visible on < sm screens) */}
              <button
                type="button"
                onClick={() => setMobileNavOpen((prev) => !prev)}
                aria-expanded={mobileNavOpen}
                aria-controls="workspace-mobile-drawer"
                aria-label={mobileNavOpen ? 'Close module menu' : 'Open module menu'}
                className="hc-btn-secondary inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold sm:hidden"
              >
                {mobileNavOpen ? (
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Menu className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                Modules
              </button>

              <nav
                aria-label="Clinic Workspace Modules"
                className="hc-scrollbar-none flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-0.5"
              >
                {visibleModules.map((mod) => {
                  const Icon = mod.icon
                  const isActive = mod.id === effectiveTab
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      data-active={isActive ? 'true' : 'false'}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => handleNavigateTab(mod.id)}
                      className="hc-pill-tab inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold focus-visible:outline-none focus-visible:ring-2"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{mod.label}</span>
                    </button>
                  )
                })}
              </nav>
            </div>

            {/* Mobile Expanded Drawer (mounted only when open so button queries remain unique) */}
            {mobileNavOpen && (
              <div
                id="workspace-mobile-drawer"
                className="border-t px-4 py-3 sm:hidden"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="grid grid-cols-2 gap-2">
                  {visibleModules.map((mod) => {
                    const Icon = mod.icon
                    const isActive = mod.id === effectiveTab
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        data-active={isActive ? 'true' : 'false'}
                        onClick={() => handleNavigateTab(mod.id)}
                        className="hc-pill-tab flex items-center gap-2 rounded-[10px] border px-3 py-2 text-left text-xs font-bold"
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{mod.label}</span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Main Full-Width 12-Column Bento Canvas */}
      {isPatientRole && token ? (
        <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6">
          <div className="hc-card p-6">
            <PatientPortalView
              token={token}
              clinicSlug={activeClinicSlug}
              clinicName={resolvedClinicName}
            />
          </div>
        </main>
      ) : portalMode === 'dentist' && sharedViewProps ? (
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
          <DentistPortalView {...sharedViewProps} />
        </main>
      ) : (
        <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6">
          <div className="hc-card p-5 sm:p-6">
            <div
              className="flex flex-wrap items-end justify-between gap-3 border-b pb-4"
              style={{ borderColor: 'var(--hc-outline)' }}
            >
              <div>
                <h1
                  className="hc-font-display text-2xl font-bold leading-tight sm:text-3xl"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {currentModule.label}
                </h1>
                <p className="mt-1 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
                  {currentModule.description}
                </p>
              </div>
              <span
                className="hc-font-mono rounded-full px-3 py-1 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  color: 'var(--hc-on-muted)',
                }}
              >
                {activeClinicSlug} · {defaultToothNotation.toUpperCase()}
              </span>
            </div>

            {effectiveTab === 'overview' && sharedViewProps ? (
              <OperationsOverviewView {...sharedViewProps} />
            ) : effectiveTab === 'patients' && token && activeClinicId && activeMembership ? (
              <PatientDirectoryView
                token={token}
                clinicId={activeClinicId}
                clinicSlug={activeClinicSlug}
                role={activeMembership.role}
                onOpenOdontogram={(patientId) => handleOpenPatientChart(patientId, 'odontogram')}
                onOpenClinical={(patientId) => handleOpenPatientChart(patientId, 'treatments')}
              />
            ) : effectiveTab === 'odontogram' && token && activeClinicId && activeMembership ? (
              <OdontogramChartView
                token={token}
                clinicId={activeClinicId}
                clinicSlug={activeClinicSlug}
                role={activeMembership.role}
                currentUserId={user.id}
                currentUserName={user.name}
                defaultToothNotation={defaultToothNotation}
                initialPatientId={selectedChartPatientId}
                onSelectPatient={setSelectedChartPatientId}
              />
            ) : effectiveTab === 'treatments' && token && activeClinicId && activeMembership ? (
              <ClinicalWorkspaceView
                token={token}
                clinicSlug={activeClinicSlug}
                role={activeMembership.role}
                initialPatientId={selectedChartPatientId}
                onSelectPatient={setSelectedChartPatientId}
              />
            ) : effectiveTab === 'schedule' && token && activeClinicId ? (
              <ScheduleQueueView
                token={token}
                clinicId={activeClinicId}
                clinicSlug={activeClinicSlug}
              />
            ) : effectiveTab === 'billing' && token && activeClinicId && activeMembership ? (
              <BillingLedgerView
                token={token}
                clinicSlug={activeClinicSlug}
                clinicName={resolvedClinicName}
              />
            ) : effectiveTab === 'inventory' && sharedViewProps ? (
              <InventoryLabView {...sharedViewProps} />
            ) : effectiveTab === 'reports' && sharedViewProps ? (
              <ReportsCommissionsView {...sharedViewProps} />
            ) : effectiveTab === 'consents' && sharedViewProps ? (
              <DigitalConsentIntakeView {...sharedViewProps} />
            ) : effectiveTab === 'reminders' && token && activeClinicId && activeMembership ? (
              <RemindersQueueView
                token={token}
                clinicSlug={activeClinicSlug}
                clinicName={resolvedClinicName}
              />
            ) : effectiveTab === 'roster' && sharedViewProps ? (
              <DentistsRosterView {...sharedViewProps} />
            ) : effectiveTab === 'settings' && token && activeMembership ? (
              <ClinicSettingsView
                token={token}
                clinicSlug={activeClinicSlug}
                role={activeMembership.role}
                currentUserId={user.id}
                onClinicUpdated={(updatedClinic) => {
                  if (updatedClinic.name !== activeMembership.clinic_name) {
                    setSession({
                      token,
                      user,
                      memberships: memberships.map((m) =>
                        m.clinic_id === updatedClinic.id
                          ? { ...m, clinic_name: updatedClinic.name }
                          : m,
                      ),
                    })
                  }
                }}
              />
            ) : (
              <div
                className="mt-6 rounded-[14px] border border-dashed p-8 text-center space-y-2"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                  Studio Workspace Initializing
                </p>
                <p className="mx-auto max-w-md text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  The <strong>{currentModule.label}</strong> module is backed by PostgreSQL RLS (
                  <span className="hc-font-mono">
                    clinic_id = {activeClinicId ?? 'resolved'}
                  </span>
                  ) and tenant-isolated Dexie storage.
                </p>
              </div>
            )}
          </div>
        </main>
      )}

      {/* Compact Tenant-Isolated Dexie Storage Footer Strip */}
      <footer
        className="mt-auto border-t"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2.5 text-xs sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              <Database
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--hc-primary)' }}
                aria-hidden="true"
              />
              Tenant IndexedDB Isolation
            </span>
            <span className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
              {dexieStatus}
            </span>
            {!isPatientRole && (
              <span className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                · Outbox: <strong className="hc-font-mono">{outboxSync.pendingCount}</strong>{' '}
                pending
                {outboxSync.failedCount > 0 ? (
                  <span style={{ color: 'var(--hc-error)' }}>
                    {' '}
                    · <strong className="hc-font-mono">{outboxSync.failedCount}</strong> failed
                  </span>
                ) : null}
                {outboxSync.lastSyncedAt
                  ? ` · Last synced ${new Date(outboxSync.lastSyncedAt).toLocaleTimeString()}`
                  : ''}
              </span>
            )}
          </div>
          <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
            API clinical responses bypass Service Worker Cache Storage (
            <span className="hc-font-mono">NetworkOnly</span>).
          </p>
        </div>
      </footer>
    </div>
  )
}
