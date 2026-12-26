import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  CloudUpload,
  Database,
  LogOut,
  Receipt,
  RefreshCw,
  Settings,
  Smile,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { fetchClinicLanding } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { getClinicDb } from '../../lib/dexie'
import { useOutboxSync } from '../../lib/sync'
import { resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { BillingLedgerView } from '../billing/BillingLedgerView'
import { ClinicalWorkspaceView } from '../clinical/ClinicalWorkspaceView'
import { OdontogramChartView } from '../odontogram/OdontogramChartView'
import { PatientDirectoryView } from '../patients/PatientDirectoryView'
import { PatientPortalView } from '../patients/PatientPortalView'
import { RemindersQueueView } from '../reminders/RemindersQueueView'
import { ScheduleQueueView } from '../schedule/ScheduleQueueView'
import { ClinicSettingsView } from '../settings/ClinicSettingsView'

type WorkspaceTab =
  | 'patients'
  | 'schedule'
  | 'odontogram'
  | 'treatments'
  | 'billing'
  | 'reminders'
  | 'settings'

const MODULES: { id: WorkspaceTab; label: string; description: string; icon: typeof CalendarDays }[] = [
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
    id: 'reminders',
    label: 'Reminders',
    description: 'Automated 6-month recall and orthodontic adjustment SMS/email reminders.',
    icon: Bell,
  },
  {
    id: 'settings',
    label: 'Settings / Landing Builder',
    description: 'Owner-only Zone 1 landing builder, clinic tax/notation settings, and staff roster.',
    icon: Settings,
  },
]

/**
 * Zone 3 — Authenticated App Shell Stub (`/app/*`).
 * Displays online/offline status, active clinic & role badge, tenant-isolated Dexie DB name,
 * and Phase-1 MVP module navigation (with live owner-only Landing Builder).
 */
export function ClinicWorkspaceShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const { isAuthenticated, user, token, memberships, setSession, logout } = useAuth()
  const clinicSlug = resolveClinicSlug(location.search)

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('patients')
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
  const isPatientRole = activeMembership?.role === 'patient'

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

  if (!isAuthenticated || !user) {
    return <Navigate to={withTenantPath('/login', clinicSlug)} replace />
  }

  async function handleLogout() {
    await logout()
    navigate(withTenantPath('/', activeClinicSlug), { replace: true })
  }

  const currentModule = MODULES.find((m) => m.id === activeTab) ?? MODULES[0]
  const resolvedClinicName =
    landingData?.clinic.name ?? activeMembership?.clinic_name ?? activeClinicSlug

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-xs font-bold text-white">
              NT
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-slate-900">
                  {resolvedClinicName}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-700">
                  <Building2 className="h-3 w-3" aria-hidden="true" />
                  {activeMembership?.role.replace('_', ' ') ?? 'member'}
                </span>
              </div>
              <p className="text-xs text-slate-500">{user.name} · {user.email}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* Online / Offline Connectivity Badge */}
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${
                isOnline
                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                  : 'bg-amber-50 text-amber-800 ring-1 ring-amber-300'
              }`}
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
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                    outboxSync.failedCount > 0
                      ? 'bg-red-50 text-red-700 ring-1 ring-red-200'
                      : outboxSync.pendingCount > 0
                        ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-300'
                        : 'bg-slate-100 text-slate-600 ring-1 ring-slate-200'
                  }`}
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
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                    outboxSync.totalCount > 0
                      ? 'bg-amber-500 text-white hover:bg-amber-600'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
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
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              View Public Page
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace Grid */}
      {isPatientRole && token ? (
        <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6">
          <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
            <PatientPortalView
              token={token}
              clinicSlug={activeClinicSlug}
              clinicName={activeMembership?.clinic_name ?? activeClinicSlug}
            />
          </div>
        </main>
      ) : (
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[260px_1fr]">
        <aside className="space-y-4">
          <nav aria-label="Phase-1 MVP Modules" className="rounded-2xl border border-slate-200 bg-white p-2 shadow-xs">
            {MODULES.map((mod) => {
              const Icon = mod.icon
              const isActive = mod.id === activeTab
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => setActiveTab(mod.id)}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm font-medium transition ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{mod.label}</span>
                </button>
              )
            })}
          </nav>

          {/* Tenant-Isolated Offline Storage Indicator */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 text-xs text-slate-600 space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-slate-800">
              <Database className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
              Tenant IndexedDB Isolation
            </div>
            <p className="font-mono text-[11px] text-slate-500 break-all">{dexieStatus}</p>
            <p className="text-[11px] text-slate-600">
              Outbox: <strong>{outboxSync.pendingCount}</strong> pending
              {outboxSync.failedCount > 0 ? (
                <span className="text-red-700"> · <strong>{outboxSync.failedCount}</strong> failed</span>
              ) : null}
              {outboxSync.lastSyncedAt
                ? ` · Last synced ${new Date(outboxSync.lastSyncedAt).toLocaleTimeString()}`
                : ''}
            </p>
            <p className="text-[11px] text-slate-500">
              API clinical responses bypass Service Worker Cache Storage (`NetworkOnly`).
            </p>
          </div>
        </aside>

        <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
          <div className="border-b border-slate-100 pb-4">
            <h1 className="text-xl font-bold text-slate-900">{currentModule.label}</h1>
            <p className="mt-1 text-sm text-slate-600">{currentModule.description}</p>
          </div>

          {activeTab === 'patients' && token && activeClinicId && activeMembership ? (
            <PatientDirectoryView
              token={token}
              clinicId={activeClinicId}
              clinicSlug={activeClinicSlug}
              role={activeMembership.role}
              onOpenOdontogram={(patientId) => {
                setSelectedChartPatientId(patientId)
                setActiveTab('odontogram')
              }}
              onOpenClinical={(patientId) => {
                setSelectedChartPatientId(patientId)
                setActiveTab('treatments')
              }}
            />
          ) : activeTab === 'odontogram' && token && activeClinicId && activeMembership ? (
            <OdontogramChartView
              token={token}
              clinicId={activeClinicId}
              clinicSlug={activeClinicSlug}
              role={activeMembership.role}
              currentUserId={user.id}
              currentUserName={user.name}
              defaultToothNotation={landingData?.clinic.default_tooth_notation ?? 'fdi'}
              initialPatientId={selectedChartPatientId}
              onSelectPatient={setSelectedChartPatientId}
            />
          ) : activeTab === 'treatments' && token && activeClinicId && activeMembership ? (
            <ClinicalWorkspaceView
              token={token}
              clinicSlug={activeClinicSlug}
              role={activeMembership.role}
              initialPatientId={selectedChartPatientId}
              onSelectPatient={setSelectedChartPatientId}
            />
          ) : activeTab === 'schedule' && token && activeClinicId ? (
            <ScheduleQueueView
              token={token}
              clinicId={activeClinicId}
              clinicSlug={activeClinicSlug}
            />
          ) : activeTab === 'billing' && token && activeClinicId && activeMembership ? (
            <BillingLedgerView
              token={token}
              clinicSlug={activeClinicSlug}
              clinicName={resolvedClinicName}
            />
          ) : activeTab === 'reminders' && token && activeClinicId && activeMembership ? (
            <RemindersQueueView
              token={token}
              clinicSlug={activeClinicSlug}
              clinicName={resolvedClinicName}
            />
          ) : activeTab === 'settings' && token && activeMembership ? (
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
            <div className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Phase-1 Foundation Shell Ready
              </p>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                The <strong>{currentModule.label}</strong> module will mount here in the next vertical
                slice, backed by PostgreSQL RLS (`clinic_id = {activeClinicId ?? 'resolved'}`) and
                tenant-isolated Dexie storage.
              </p>
            </div>
          )}
        </main>
      </div>
      )}
    </div>
  )
}
