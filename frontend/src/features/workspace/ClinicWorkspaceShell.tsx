import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  Database,
  LogOut,
  Receipt,
  Settings,
  Smile,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { fetchClinicLanding, updateClinicLandingConfig } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { getClinicDb } from '../../lib/dexie'
import { resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import type { AllowedClinicFont } from '../../types/api'
import { BillingLedgerView } from '../billing/BillingLedgerView'
import { OdontogramChartView } from '../odontogram/OdontogramChartView'
import { PatientDirectoryView } from '../patients/PatientDirectoryView'
import { PatientPortalView } from '../patients/PatientPortalView'
import { RemindersQueueView } from '../reminders/RemindersQueueView'
import { ScheduleQueueView } from '../schedule/ScheduleQueueView'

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
    description: 'Owner-only Zone 1 theme tokens, hero copy, and cache invalidation.',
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
  const queryClient = useQueryClient()
  const { isAuthenticated, user, token, memberships, logout } = useAuth()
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

  // Owner Landing Builder overrides (null = use latest server value)
  const [heroTitleDraft, setHeroTitleDraft] = useState<string | null>(null)
  const [heroSubtitleDraft, setHeroSubtitleDraft] = useState<string | null>(null)
  const [primaryHexDraft, setPrimaryHexDraft] = useState<string | null>(null)
  const [accentHexDraft, setAccentHexDraft] = useState<string | null>(null)
  const [fontChoiceDraft, setFontChoiceDraft] = useState<AllowedClinicFont | null>(null)
  const [saveNotice, setSaveNotice] = useState<string | null>(null)

  const heroTitle = heroTitleDraft ?? landingData?.landing.hero_title ?? ''
  const heroSubtitle = heroSubtitleDraft ?? landingData?.landing.hero_subtitle ?? ''
  const primaryHex = primaryHexDraft ?? landingData?.landing.theme_tokens.primary ?? '#0F766E'
  const accentHex = accentHexDraft ?? landingData?.landing.theme_tokens.accent ?? '#14B8A6'
  const fontChoice = fontChoiceDraft ?? landingData?.landing.theme_tokens.font ?? 'plus-jakarta'

  const updateLandingMutation = useMutation({
    mutationFn: () => {
      if (!token) throw new Error('Missing auth token')
      return updateClinicLandingConfig(token, activeClinicSlug, {
        hero_title: heroTitle,
        hero_subtitle: heroSubtitle,
        theme_tokens: {
          primary: primaryHex,
          accent: accentHex,
          font: fontChoice,
        },
      })
    },
    onSuccess: () => {
      setSaveNotice('Landing page updated and clinic cache busted!')
      queryClient.invalidateQueries({ queryKey: ['clinic', activeClinicSlug, 'landing'] })
    },
    onError: (err) => {
      setSaveNotice(err instanceof Error ? err.message : 'Failed to update landing config.')
    },
  })

  if (!isAuthenticated || !user) {
    return <Navigate to={withTenantPath('/login', clinicSlug)} replace />
  }

  async function handleLogout() {
    await logout()
    navigate(withTenantPath('/', activeClinicSlug), { replace: true })
  }

  function handleSaveLanding(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaveNotice(null)
    updateLandingMutation.mutate()
  }

  const currentModule = MODULES.find((m) => m.id === activeTab) ?? MODULES[0]
  const isOwner = activeMembership?.role === 'owner'
  const isPatientRole = activeMembership?.role === 'patient'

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
                  {activeMembership?.clinic_name ?? activeClinicSlug}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-700">
                  <Building2 className="h-3 w-3" aria-hidden="true" />
                  {activeMembership?.role.replace('_', ' ') ?? 'member'}
                </span>
              </div>
              <p className="text-xs text-slate-500">{user.name} · {user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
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
              clinicName={activeMembership.clinic_name}
            />
          ) : activeTab === 'reminders' && token && activeClinicId && activeMembership ? (
            <RemindersQueueView
              token={token}
              clinicSlug={activeClinicSlug}
              clinicName={activeMembership.clinic_name}
            />
          ) : activeTab === 'settings' ? (
            <div className="mt-6 max-w-xl">
              {!isOwner ? (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  Only clinic <strong>owners</strong> can customize the Zone 1 clinic landing page.
                </div>
              ) : (
                <form onSubmit={handleSaveLanding} className="space-y-4">
                  {saveNotice && (
                    <div className="rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-sm text-teal-900">
                      {saveNotice}
                    </div>
                  )}

                  <div>
                    <label htmlFor="hero_title" className="block text-sm font-medium text-slate-800">
                      Hero Headline
                    </label>
                    <input
                      id="hero_title"
                      type="text"
                      value={heroTitle}
                      onChange={(e) => setHeroTitleDraft(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>

                  <div>
                    <label htmlFor="hero_subtitle" className="block text-sm font-medium text-slate-800">
                      Hero Subtitle
                    </label>
                    <textarea
                      id="hero_subtitle"
                      rows={3}
                      value={heroSubtitle}
                      onChange={(e) => setHeroSubtitleDraft(e.target.value)}
                      className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm"
                    />
                  </div>

                  <div className="grid gap-4 sm:grid-cols-3">
                    <div>
                      <label htmlFor="primary_color" className="block text-sm font-medium text-slate-800">
                        Primary Color
                      </label>
                      <input
                        id="primary_color"
                        type="color"
                        value={primaryHex}
                        onChange={(e) => setPrimaryHexDraft(e.target.value.toUpperCase())}
                        className="mt-1.5 h-10 w-full cursor-pointer rounded-lg border border-slate-300 p-1"
                      />
                    </div>

                    <div>
                      <label htmlFor="accent_color" className="block text-sm font-medium text-slate-800">
                        Accent Color
                      </label>
                      <input
                        id="accent_color"
                        type="color"
                        value={accentHex}
                        onChange={(e) => setAccentHexDraft(e.target.value.toUpperCase())}
                        className="mt-1.5 h-10 w-full cursor-pointer rounded-lg border border-slate-300 p-1"
                      />
                    </div>

                    <div>
                      <label htmlFor="font_token" className="block text-sm font-medium text-slate-800">
                        Font Family
                      </label>
                      <select
                        id="font_token"
                        value={fontChoice}
                        onChange={(e) => setFontChoiceDraft(e.target.value as AllowedClinicFont)}
                        className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        <option value="plus-jakarta">Plus Jakarta Sans</option>
                        <option value="inter">Inter</option>
                        <option value="dm-sans">DM Sans</option>
                        <option value="lora">Lora</option>
                      </select>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={updateLandingMutation.isPending}
                    className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {updateLandingMutation.isPending ? 'Saving…' : 'Save & Bust Clinic Cache'}
                  </button>
                </form>
              )}
            </div>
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
