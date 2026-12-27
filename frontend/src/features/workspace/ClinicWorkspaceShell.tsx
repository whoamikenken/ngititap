import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Building2,
  CalendarDays,
  ClipboardList,
  CloudUpload,
  ExternalLink,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Package,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings,
  Smile,
  Stethoscope,
  Sun,
  Users,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react'
import { type FormEvent, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import {
  ApiRequestError,
  createAppointment,
  createWalkInPatient,
  fetchClinicLanding,
  fetchPatients,
} from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { getClinicDb } from '../../lib/dexie'
import { enqueueWalkInPatient, isOfflineNetworkError, useOutboxSync } from '../../lib/sync'
import { resolveClinicLogoSrc, resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useWorkspaceTheme } from '../../lib/workspaceTheme'
import type { AppointmentVisitType, ClinicRole, CreateWalkInPatientPayload } from '../../types/api'
import { fetchDashboardOverview } from '../overview/overviewApi'
import { FooterLiveClock } from './FooterLiveClock'
import { NotificationsBell } from './NotificationsBell'
import { OfflineConflictDrawer } from './OfflineConflictDrawer'
import type { PortalMode, WorkspaceModuleViewProps, WorkspaceTab } from './workspaceTypes'

const BillingLedgerView = lazy(() =>
  import('../billing/BillingLedgerView').then((m) => ({ default: m.BillingLedgerView })),
)
const ClinicalWorkspaceView = lazy(() =>
  import('../clinical/ClinicalWorkspaceView').then((m) => ({ default: m.ClinicalWorkspaceView })),
)
const DigitalConsentIntakeView = lazy(() =>
  import('../consents/DigitalConsentIntakeView').then((m) => ({
    default: m.DigitalConsentIntakeView,
  })),
)
const DentistPortalView = lazy(() =>
  import('../dentist/DentistPortalView').then((m) => ({ default: m.DentistPortalView })),
)
const InventoryLabView = lazy(() =>
  import('../inventory/InventoryLabView').then((m) => ({ default: m.InventoryLabView })),
)
const OdontogramChartView = lazy(() =>
  import('../odontogram/OdontogramChartView').then((m) => ({ default: m.OdontogramChartView })),
)
const OperationsOverviewView = lazy(() =>
  import('../overview/OperationsOverviewView').then((m) => ({
    default: m.OperationsOverviewView,
  })),
)
const PatientDirectoryView = lazy(() =>
  import('../patients/PatientDirectoryView').then((m) => ({ default: m.PatientDirectoryView })),
)
const PatientPortalView = lazy(() =>
  import('../patients/PatientPortalView').then((m) => ({ default: m.PatientPortalView })),
)
const RemindersQueueView = lazy(() =>
  import('../reminders/RemindersQueueView').then((m) => ({ default: m.RemindersQueueView })),
)
const ReportsCommissionsView = lazy(() =>
  import('../reports/ReportsCommissionsView').then((m) => ({
    default: m.ReportsCommissionsView,
  })),
)
const DentistsRosterView = lazy(() =>
  import('../roster/DentistsRosterView').then((m) => ({ default: m.DentistsRosterView })),
)
const ScheduleQueueView = lazy(() =>
  import('../schedule/ScheduleQueueView').then((m) => ({ default: m.ScheduleQueueView })),
)
const ClinicSettingsView = lazy(() =>
  import('../settings/ClinicSettingsView').then((m) => ({ default: m.ClinicSettingsView })),
)

function ModuleSkeletonFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="hc-card space-y-4 p-6"
      style={{ borderColor: 'var(--hc-outline)' }}
    >
      <div className="space-y-2">
        <div
          className="h-5 w-48 animate-pulse rounded-[8px]"
          style={{ backgroundColor: 'var(--hc-surface-mid)' }}
        />
        <div
          className="h-3.5 w-80 max-w-full animate-pulse rounded-[6px]"
          style={{ backgroundColor: 'var(--hc-surface-low)' }}
        />
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <div
          className="h-24 animate-pulse rounded-[12px]"
          style={{ backgroundColor: 'var(--hc-surface-low)' }}
        />
        <div
          className="h-24 animate-pulse rounded-[12px]"
          style={{ backgroundColor: 'var(--hc-surface-low)' }}
        />
        <div
          className="h-24 animate-pulse rounded-[12px]"
          style={{ backgroundColor: 'var(--hc-surface-low)' }}
        />
      </div>
      <span className="sr-only">Loading workspace module…</span>
    </div>
  )
}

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
    description: 'Studio KPIs, chair utilization, patient flow board, and daily collections.',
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

function getUserInitials(name: string): string {
  const cleaned = name
    .replace(/^(Dr\.|Mr\.|Ms\.|Mrs\.)\s+/i, '')
    .replace(/,\s*(DMD|DDS|MD).*$/i, '')
    .trim()
  const parts = cleaned.split(/\s+/).filter(Boolean)
  if (parts.length === 0) return 'ST'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

function formatHeaderDate(): string {
  return new Date().toLocaleDateString('en-PH', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  })
}

function toLocalDateInput(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

/**
 * Zone 3 — Authenticated Studio Ivory & Cobalt ("Hybrid Cobalt") Workspace Shell (`/app/*`).
 * Strictly scoped inside `.hc-workspace-scope` with Stitch's persistent 256px left navigation
 * sidebar on desktop, Light/Dark mode persistence, Portal Mode Switcher, and responsive mobile drawer.
 */
export function ClinicWorkspaceShell() {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { isAuthenticated, user, token, memberships, setSession, logout } = useAuth()
  const { theme, isDark, toggleTheme } = useWorkspaceTheme()
  const clinicSlug = resolveClinicSlug(location.search)

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview')
  const [portalModeOverride, setPortalModeOverride] = useState<PortalMode | null>(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [selectedChartPatientId, setSelectedChartPatientId] = useState<string | null>(null)
  const [globalSearchInput, setGlobalSearchInput] = useState('')
  const [activePatientSearch, setActivePatientSearch] = useState('')
  const [newApptModalOpen, setNewApptModalOpen] = useState(false)
  const [quickPatientId, setQuickPatientId] = useState('')
  const [quickDate, setQuickDate] = useState(toLocalDateInput)
  const [quickStartTime, setQuickStartTime] = useState('10:00')
  const [quickDurationMins, setQuickDurationMins] = useState(45)
  const [quickVisitType, setQuickVisitType] = useState<AppointmentVisitType>('appointment')
  const [quickChairLabel, setQuickChairLabel] = useState('Chair 1')
  const [quickNotes, setQuickNotes] = useState('')
  const [quickError, setQuickError] = useState<string | null>(null)
  const [quickNotice, setQuickNotice] = useState<string | null>(null)
  const [quickWalkInOpen, setQuickWalkInOpen] = useState(false)
  const [conflictDrawerOpen, setConflictDrawerOpen] = useState(false)
  const [walkInFirstName, setWalkInFirstName] = useState('')
  const [walkInLastName, setWalkInLastName] = useState('')
  const [walkInBirthdate, setWalkInBirthdate] = useState('')
  const [walkInSex, setWalkInSex] = useState<'female' | 'male' | 'other' | 'prefer_not_to_say'>(
    'female',
  )
  const [walkInPhone, setWalkInPhone] = useState('')
  const [walkInGuardian, setWalkInGuardian] = useState('')
  const [walkInAllergies, setWalkInAllergies] = useState('')
  const [walkInError, setWalkInError] = useState<string | null>(null)
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine)

  useEffect(() => {
    if (!newApptModalOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setNewApptModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [newApptModalOpen])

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
  const canSwitchPortal = isClinicalProviderRole

  const defaultPortalMode: PortalMode = isClinicalProviderRole ? 'dentist' : 'admin'
  const portalMode: PortalMode = canSwitchPortal
    ? (portalModeOverride ?? defaultPortalMode)
    : 'admin'

  const visibleModules = useMemo(() => getAuthorizedModules(activeRole), [activeRole])

  const effectiveTab: WorkspaceTab = visibleModules.some((m) => m.id === activeTab)
    ? activeTab
    : (visibleModules[0]?.id ?? 'overview')

  const isAdminSidebarMode = !isPatientRole && portalMode === 'admin'

  const outboxSync = useOutboxSync(
    !isPatientRole ? activeClinicId : null,
    !isPatientRole ? activeClinicSlug : null,
    !isPatientRole ? token : null,
  )

  // Initialize strictly tenant-isolated Dexie IndexedDB (`ngititap_${clinicId}`)
  useEffect(() => {
    if (!activeClinicId) return
    const db = getClinicDb(activeClinicId)
    void db.clinicMeta
      .put({
        key: 'last_opened_slug',
        value: activeClinicSlug,
        updatedAt: new Date().toISOString(),
      })
      .catch(() => {
        // Ignore IndexedDB unavailability in restricted private browsing modes
      })
  }, [activeClinicId, activeClinicSlug])

  const { data: landingData } = useQuery({
    queryKey: ['clinic', activeClinicSlug, 'landing'],
    queryFn: () => fetchClinicLanding(activeClinicSlug),
    enabled: Boolean(activeClinicSlug),
  })

  // Shared overview query for live sidebar numeric count badges (deduplicated with OperationsOverviewView)
  const { data: overviewData } = useQuery({
    queryKey: ['clinic', activeClinicSlug, 'dashboard', 'overview'],
    queryFn: () => fetchDashboardOverview(token as string, activeClinicSlug),
    enabled: Boolean(token && activeClinicSlug && isAdminSidebarMode),
    staleTime: 60_000,
  })

  // Patients list for quick-booking modal
  const { data: quickPatientsData } = useQuery({
    queryKey: ['clinic', activeClinicSlug, 'patients', 'quick-book'],
    queryFn: () => fetchPatients(token as string, activeClinicSlug, { archived: 'exclude' }),
    enabled: Boolean(token && activeClinicSlug && newApptModalOpen),
    staleTime: 60_000,
  })

  const createQuickWalkInMutation = useMutation({
    mutationFn: async () => {
      if (!token || !activeClinicId) {
        throw new Error('Clinic session is not ready.')
      }
      const first = walkInFirstName.trim()
      const last = walkInLastName.trim()
      if (!first || !last || !walkInBirthdate) {
        throw new Error('First name, last name, and birthdate are required.')
      }
      const allergies = walkInAllergies
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
      const payload: CreateWalkInPatientPayload = {
        first_name: first,
        last_name: last,
        birthdate: walkInBirthdate,
        sex: walkInSex,
        phone: walkInPhone.trim() || null,
        guardian_name: walkInGuardian.trim() || null,
        life_threatening_allergies: allergies,
      }

      try {
        const res = await createWalkInPatient(token, activeClinicSlug, payload)
        return { queuedOffline: false as const, patient: res.patient }
      } catch (err) {
        if (isOfflineNetworkError(err)) {
          await enqueueWalkInPatient(activeClinicId, payload)
          return { queuedOffline: true as const, patient: null }
        }
        throw err
      }
    },
    onSuccess: async (result) => {
      setWalkInError(null)
      setQuickError(null)
      setQuickWalkInOpen(false)
      setWalkInFirstName('')
      setWalkInLastName('')
      setWalkInBirthdate('')
      setWalkInPhone('')
      setWalkInGuardian('')
      setWalkInAllergies('')
      setQuickVisitType('walk_in')

      if (result.queuedOffline) {
        setQuickNotice(
          'Offline: Walk-in patient queued in Dexie outbox. Click Sync Now when back online to book their slot.',
        )
        return
      }

      await queryClient.invalidateQueries({
        queryKey: ['clinic', activeClinicSlug, 'patients'],
      })
      if (result.patient?.id) {
        setQuickPatientId(result.patient.id)
      }
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const fieldMessages = Object.values(err.errors).flat().filter(Boolean)
        setWalkInError(
          fieldMessages.length > 0 ? `${err.message} ${fieldMessages.join(' ')}` : err.message,
        )
      } else {
        setWalkInError(err instanceof Error ? err.message : 'Unable to register walk-in patient.')
      }
    },
  })

  const createQuickAppointmentMutation = useMutation({
    mutationFn: async () => {
      if (!token || !quickPatientId) {
        throw new Error('Please select a patient first.')
      }
      const start = new Date(`${quickDate}T${quickStartTime}:00`)
      if (Number.isNaN(start.getTime())) {
        throw new Error('Please enter a valid appointment date and start time.')
      }
      const end = new Date(start.getTime() + quickDurationMins * 60_000)
      return createAppointment(token, activeClinicSlug, {
        patient_id: quickPatientId,
        scheduled_start: start.toISOString(),
        scheduled_end: end.toISOString(),
        visit_type: quickVisitType,
        chair_label: quickChairLabel.trim() || null,
        notes: quickNotes.trim() || null,
      })
    },
    onSuccess: () => {
      setQuickError(null)
      setQuickNotice('Appointment booked successfully.')
      setNewApptModalOpen(false)
      setQuickPatientId('')
      setQuickNotes('')
      void queryClient.invalidateQueries({
        queryKey: ['clinic', activeClinicSlug, 'dashboard', 'overview'],
      })
      void queryClient.invalidateQueries({
        queryKey: ['clinic', activeClinicSlug, 'appointments'],
      })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const fieldMessages = Object.values(err.errors).flat().filter(Boolean)
        setQuickError(
          fieldMessages.length > 0 ? `${err.message} ${fieldMessages.join(' ')}` : err.message,
        )
      } else {
        setQuickError(err instanceof Error ? err.message : 'Unable to book appointment.')
      }
    },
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

  const handleGlobalSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = globalSearchInput.trim()
    setActivePatientSearch(trimmed)
    handleNavigateTab('patients')
  }

  const handleQuickBookingSubmit = (e: FormEvent) => {
    e.preventDefault()
    setQuickError(null)
    createQuickAppointmentMutation.mutate()
  }

  const currentModule =
    visibleModules.find((m) => m.id === effectiveTab) ?? visibleModules[0] ?? MODULES[0]
  const resolvedClinicName =
    landingData?.clinic.name ?? activeMembership?.clinic_name ?? activeClinicSlug
  const workspaceTabTitle = isPatientRole
    ? `Patient Portal — ${resolvedClinicName}`
    : portalMode === 'dentist'
      ? `Dentist Portal — ${resolvedClinicName}`
      : `${currentModule.label} — ${resolvedClinicName}`

  const clinicLogoSrc = landingData
    ? resolveClinicLogoSrc(
        landingData.landing.theme_tokens?.template ?? 'classic',
        landingData.clinic.logo_url,
      )
    : null

  useDocumentTitle(isAuthenticated && user ? workspaceTabTitle : undefined, clinicLogoSrc)

  if (!isAuthenticated || !user) {
    return <Navigate to={withTenantPath('/login', clinicSlug)} replace />
  }

  async function handleLogout() {
    await logout()
    navigate(withTenantPath('/', activeClinicSlug), { replace: true })
  }

  const defaultToothNotation = landingData?.clinic.default_tooth_notation ?? 'fdi'
  const userInitials = getUserInitials(user.name)
  const formattedRole = activeMembership?.role.replace('_', ' ') ?? 'member'
  const headerDateLabel = formatHeaderDate()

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
          onOpenNewAppointment: () => {
            setQuickError(null)
            setQuickNotice(null)
            setNewApptModalOpen(true)
          },
        }
      : null

  function getSidebarBadge(tabId: WorkspaceTab): {
    text: string
    tone: 'plain' | 'primary' | 'warning'
  } | null {
    if (!overviewData) return null
    const counts = overviewData.sidebar_counts
    switch (tabId) {
      case 'patients': {
        const count = counts?.patients_count ?? overviewData.patients.active_count
        return {
          text: count.toLocaleString('en-PH'),
          tone: 'plain',
        }
      }
      case 'schedule': {
        const activeQueue =
          counts?.active_queue_count ??
          overviewData.today.checked_in_count + overviewData.today.in_chair_count
        const count = activeQueue > 0 ? activeQueue : overviewData.today.appointments_total
        return count > 0 ? { text: String(count), tone: 'primary' } : null
      }
      case 'reminders': {
        const count = counts?.pending_reminders_count ?? overviewData.reminders.pending_count
        return count > 0 ? { text: String(count), tone: 'warning' } : null
      }
      case 'inventory': {
        const count = counts?.low_stock_count ?? overviewData.inventory.low_stock_count
        return count > 0 ? { text: String(count), tone: 'warning' } : null
      }
      case 'consents': {
        const count =
          counts?.pending_consents_count ?? overviewData.consents.patients_missing_consent_count
        return count > 0 ? { text: String(count), tone: 'warning' } : null
      }
      default:
        return null
    }
  }

  // Patient Portal & Dentist Portal keep their dedicated compact top-bar + mobile bottom nav shell
  if (!isAdminSidebarMode) {
    return (
      <div
        className="hc-workspace-scope min-h-screen flex flex-col"
        data-workspace-theme={theme}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[10px] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-offset-2"
          style={{
            backgroundColor: 'var(--hc-primary)',
            color: 'var(--hc-on-primary)',
          }}
        >
          Skip to main content
        </a>
        <header
          className="sticky top-0 z-30 border-b"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 items-center gap-3">
              {clinicLogoSrc ? (
                <img
                  src={clinicLogoSrc}
                  alt={`${resolvedClinicName} logo`}
                  width={36}
                  height={36}
                  loading="eager"
                  decoding="async"
                  className="h-9 w-9 shrink-0 rounded-[10px] border object-cover"
                  style={{ borderColor: 'var(--hc-outline)' }}
                />
              ) : (
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                  style={{
                    backgroundColor: 'var(--hc-primary)',
                    color: 'var(--hc-on-primary)',
                  }}
                >
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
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
                    {formattedRole}
                  </span>
                </div>
                <p className="truncate text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {user.name} · {user.email}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                    aria-pressed={false}
                    className="rounded-full px-3 py-1 text-xs font-bold transition-colors"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    Clinic Modules
                  </button>
                  <button
                    type="button"
                    onClick={() => setPortalModeOverride('dentist')}
                    aria-pressed={true}
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition-colors"
                    style={{
                      backgroundColor: 'var(--hc-primary)',
                      color: 'var(--hc-on-primary)',
                    }}
                  >
                    <Stethoscope className="h-3 w-3" aria-hidden="true" />
                    Dentist Portal
                  </button>
                </div>
              )}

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
        </header>

        {isPatientRole && token ? (
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 focus:outline-none"
          >
            <div className="hc-card p-6">
              <Suspense fallback={<ModuleSkeletonFallback />}>
                <PatientPortalView
                  token={token}
                  clinicSlug={activeClinicSlug}
                  clinicName={resolvedClinicName}
                />
              </Suspense>
            </div>
          </main>
        ) : sharedViewProps ? (
          <main
            id="main-content"
            tabIndex={-1}
            className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 focus:outline-none"
          >
            <Suspense fallback={<ModuleSkeletonFallback />}>
              <DentistPortalView {...sharedViewProps} />
            </Suspense>
          </main>
        ) : null}

        <footer
          className="mt-auto border-t pb-20 md:pb-0"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="mx-auto flex w-full max-w-[1440px] flex-wrap items-center justify-end gap-x-6 gap-y-1.5 px-4 py-2.5 text-xs sm:px-6">
            <FooterLiveClock />
          </div>
        </footer>
      </div>
    )
  }

  // Admin Studio — Stitch Persistent 256px Left Sidebar Shell
  return (
    <div
      className="hc-workspace-scope min-h-screen flex bg-[var(--hc-surface)]"
      data-workspace-theme={theme}
    >
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[10px] focus:px-4 focus:py-2 focus:text-sm focus:font-bold focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-offset-2"
        style={{
          backgroundColor: 'var(--hc-primary)',
          color: 'var(--hc-on-primary)',
        }}
      >
        Skip to main content
      </a>

      {/* Mobile Drawer Backdrop (< 1024px) */}
      {mobileNavOpen && (
        <button
          type="button"
          aria-label="Close navigation backdrop"
          onClick={() => setMobileNavOpen(false)}
          className="fixed inset-0 z-40 bg-black/45 lg:hidden"
        />
      )}

      {/* Persistent 256px Left Navigation Sidebar (Desktop sticky, Mobile slide-over drawer) */}
      <aside
        id="workspace-sidebar-drawer"
        aria-label="Clinic Workspace Sidebar"
        className={`${
          mobileNavOpen
            ? 'fixed inset-y-0 left-0 z-50 flex w-64 shrink-0 flex-col justify-between overflow-y-auto border-r p-4 shadow-2xl lg:sticky lg:top-0 lg:z-30 lg:h-screen lg:shadow-none'
            : 'hidden lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-screen lg:w-64 lg:shrink-0 lg:flex-col lg:justify-between lg:overflow-y-auto lg:border-r lg:p-4'
        }`}
        style={{
          backgroundColor: 'var(--hc-sidebar)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-col gap-5">
          {/* Top Clinic Brand Header */}
          <div className="flex items-center justify-between gap-2 px-1 py-1">
            <div className="flex min-w-0 items-center gap-2.5">
              {clinicLogoSrc ? (
                <img
                  src={clinicLogoSrc}
                  alt={`${resolvedClinicName} logo`}
                  width={36}
                  height={36}
                  className="h-9 w-9 shrink-0 rounded-[10px] border bg-white object-cover"
                  style={{ borderColor: 'var(--hc-outline)' }}
                />
              ) : (
                <div
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px]"
                  style={{
                    backgroundColor: 'var(--hc-primary)',
                    color: 'var(--hc-on-primary)',
                  }}
                >
                  <Stethoscope className="h-5 w-5" aria-hidden="true" />
                </div>
              )}
              <div className="min-w-0">
                <p
                  className="truncate text-[15px] font-bold leading-tight"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {resolvedClinicName}
                </p>
                <p className="truncate text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Active Clinic · Dental Studio
                </p>
              </div>
            </div>
            {mobileNavOpen && (
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close module menu"
                className="rounded-[10px] p-1.5 lg:hidden"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Vertical 12-Module Navigation */}
          <nav aria-label="Clinic Workspace Modules" className="flex flex-col gap-1">
            {visibleModules.map((mod) => {
              const Icon = mod.icon
              const isActive = mod.id === effectiveTab
              const badge = getSidebarBadge(mod.id)

              return (
                <button
                  key={mod.id}
                  type="button"
                  aria-label={mod.label}
                  title={badge ? `${mod.label} (${badge.text})` : mod.label}
                  data-active={isActive ? 'true' : 'false'}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => handleNavigateTab(mod.id)}
                  className="hc-sidebar-item flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[13px] font-bold focus-visible:outline-none focus-visible:ring-2"
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon
                      className="h-4 w-4 shrink-0"
                      style={{
                        color: isActive ? 'var(--hc-on-primary)' : 'var(--hc-primary)',
                      }}
                      aria-hidden="true"
                    />
                    <span className="truncate">{mod.label}</span>
                  </span>
                  {badge && (
                    <span
                      aria-hidden="true"
                      className={
                        badge.tone === 'plain'
                          ? 'hc-font-mono shrink-0 text-xs font-medium'
                          : 'hc-font-mono inline-flex shrink-0 items-center justify-center rounded-full px-2 py-0.5 text-[11px] font-bold'
                      }
                      style={
                        isActive
                          ? {
                              backgroundColor: 'color-mix(in srgb, var(--hc-on-primary) 20%, transparent)',
                              color: 'var(--hc-on-primary)',
                            }
                          : badge.tone === 'primary'
                            ? {
                                backgroundColor: 'var(--hc-primary-container)',
                                color: 'var(--hc-on-primary-container)',
                              }
                            : badge.tone === 'warning'
                              ? {
                                  backgroundColor: 'var(--hc-warning-bg)',
                                  color: 'var(--hc-on-warning-bg)',
                                }
                              : {
                                  color: 'var(--hc-on-muted)',
                                }
                      }
                    >
                      {badge.text}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        {/* Sidebar Bottom Footer */}
        <div
          className="mt-5 flex flex-col gap-2.5 border-t pt-4"
          style={{ borderColor: 'var(--hc-outline)' }}
        >
          {/* Full-width Light / Dark Mode Switch */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={isDark}
            className="flex w-full items-center justify-between gap-2 rounded-[10px] border px-3 py-2 text-xs font-bold transition-colors hover:bg-[var(--hc-surface-low)]"
            style={{
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-muted)',
            }}
          >
            <span className="flex items-center gap-2">
              {isDark ? (
                <Sun className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
              ) : (
                <Moon className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
              )}
              <span>{isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}</span>
            </span>
          </button>

          {/* Portal Mode Switcher (Owner & Clinical Providers) */}
          {canSwitchPortal && (
            <div
              role="group"
              aria-label="Workspace portal mode"
              className="grid grid-cols-2 gap-1 rounded-[10px] border p-1"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <button
                type="button"
                onClick={() => setPortalModeOverride('admin')}
                aria-pressed={true}
                className="rounded-[8px] px-2 py-1.5 text-[11px] font-bold transition-colors"
                style={{
                  backgroundColor: 'var(--hc-primary)',
                  color: 'var(--hc-on-primary)',
                }}
              >
                Clinic Modules
              </button>
              <button
                type="button"
                onClick={() => setPortalModeOverride('dentist')}
                aria-pressed={false}
                className="inline-flex items-center justify-center gap-1 rounded-[8px] px-2 py-1.5 text-[11px] font-bold transition-colors hover:bg-[var(--hc-surface-mid)]"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <Stethoscope className="h-3 w-3 shrink-0" aria-hidden="true" />
                Dentist Portal
              </button>
            </div>
          )}

          {/* Connectivity & Dexie Outbox Sync Now */}
          <div
            className="flex flex-col gap-1.5 rounded-[10px] border p-2.5"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-1.5">
              <span
                className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold"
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
                  <Wifi className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <WifiOff className="h-3 w-3" aria-hidden="true" />
                )}
                {isOnline ? 'Online' : 'Offline Mode'}
              </span>

              <button
                type="button"
                onClick={() => setConflictDrawerOpen(true)}
                aria-label="Inspect offline sync queue and conflicts"
                aria-live="polite"
                title={
                  outboxSync.failedCount > 0 && outboxSync.lastError
                    ? `${outboxSync.lastError} (click to resolve)`
                    : outboxSync.lastSyncedAt
                      ? `Last synced ${new Date(outboxSync.lastSyncedAt).toLocaleTimeString()} (click to inspect queue)`
                      : 'Click to inspect local tenant Dexie outbox queue'
                }
                className="hc-font-mono inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium hover:underline cursor-pointer"
                style={{
                  color:
                    outboxSync.failedCount > 0
                      ? 'var(--hc-error)'
                      : outboxSync.pendingCount > 0
                        ? 'var(--hc-warning)'
                        : 'var(--hc-on-muted)',
                }}
              >
                {outboxSync.failedCount > 0 ? (
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                ) : (
                  <CloudUpload className="h-3 w-3" aria-hidden="true" />
                )}
                {outboxSync.failedCount > 0
                  ? `${outboxSync.pendingCount > 0 ? `${outboxSync.pendingCount}p · ` : ''}${outboxSync.failedCount} failed`
                  : `${outboxSync.pendingCount} pending`}
              </button>
            </div>

            <button
              type="button"
              disabled={!isOnline || outboxSync.isSyncing}
              onClick={() => void outboxSync.syncNow()}
              title={
                !isOnline
                  ? 'Reconnect to the internet to sync queued changes'
                  : 'Flush queued offline outbox mutations now'
              }
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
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

          {/* Public Page Link */}
          <Link
            to={withTenantPath('/', activeClinicSlug)}
            className="hc-btn-secondary inline-flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-xs font-bold"
          >
            <span>View Public Page</span>
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>

          {/* Staff Avatar + Name + Role + Sign Out */}
          <div className="flex items-center justify-between gap-2 px-1 pt-1">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold"
                style={{
                  backgroundColor: 'var(--hc-primary-container)',
                  color: 'var(--hc-on-primary-container)',
                }}
              >
                {userInitials}
              </div>
              <div className="min-w-0">
                <p
                  className="truncate text-[13px] font-bold leading-tight"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {user.name}
                </p>
                <p
                  className="truncate text-[11px] capitalize"
                  style={{ color: 'var(--hc-on-muted)' }}
                >
                  {formattedRole}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Sign Out"
              title="Sign Out"
              className="hc-btn-secondary inline-flex shrink-0 items-center gap-1 rounded-[10px] px-2.5 py-1.5 text-xs font-bold"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="sr-only">Sign Out</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace Column */}
      <main id="main-content" tabIndex={-1} className="flex min-w-0 flex-1 flex-col focus:outline-none">
        {/* Stitch Top Page Header */}
        <header
          className="sticky top-0 z-20 border-b px-4 py-3.5 sm:px-6"
          style={{
            backgroundColor: 'var(--hc-sidebar)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {/* Mobile Sidebar Drawer Button (< 1024px) */}
              <button
                type="button"
                onClick={() => setMobileNavOpen((prev) => !prev)}
                aria-expanded={mobileNavOpen}
                aria-controls="workspace-sidebar-drawer"
                aria-label={mobileNavOpen ? 'Close module menu' : 'Open module menu'}
                className="hc-btn-secondary inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] lg:hidden"
              >
                {mobileNavOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Menu className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <div className="min-w-0">
                <h1
                  className="hc-font-display truncate text-[26px] font-semibold leading-[32px]"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  {currentModule.label}
                </h1>
                <p className="truncate text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {resolvedClinicName} · {headerDateLabel}
                </p>
              </div>
            </div>

            {/* Right Quick Actions: Global Search + Notifications Bell + Open Landing Builder + New Appointment */}
            <div className="flex flex-wrap items-center gap-2">
              <form onSubmit={handleGlobalSearchSubmit} className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--hc-on-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={globalSearchInput}
                  onChange={(e) => setGlobalSearchInput(e.target.value)}
                  placeholder="Search patient or chart #"
                  aria-label="Search patient or chart number"
                  className="w-52 rounded-[10px] border py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 sm:w-64"
                  style={{
                    backgroundColor: 'var(--hc-surface)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </form>

              {token && (
                <NotificationsBell token={token} clinicSlug={activeClinicSlug} />
              )}

              {activeRole === 'owner' && (
                <button
                  type="button"
                  onClick={() => handleNavigateTab('settings')}
                  className="hc-btn-secondary hidden items-center justify-center rounded-[10px] px-3.5 py-2 text-[13px] font-bold md:inline-flex"
                >
                  Open Landing Builder
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setQuickError(null)
                  setQuickNotice(null)
                  setNewApptModalOpen(true)
                }}
                className="hc-btn-primary inline-flex items-center justify-center gap-1.5 rounded-[10px] px-3.5 py-2 text-[13px] font-bold"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>New Appointment</span>
              </button>
            </div>
          </div>
        </header>

        {/* Quick Booking Success Toast */}
        {quickNotice && (
          <div className="px-4 pt-4 sm:px-6">
            <div
              role="status"
              className="flex items-center justify-between gap-3 rounded-[10px] border px-4 py-2.5 text-xs font-bold"
              style={{
                backgroundColor: 'var(--hc-success-bg)',
                borderColor: 'var(--hc-success)',
                color: 'var(--hc-on-success-bg)',
              }}
            >
              <span>{quickNotice}</span>
              <button
                type="button"
                onClick={() => setQuickNotice(null)}
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {/* Active Module Canvas */}
        <div className="flex-1 p-4 sm:p-6">
          <Suspense fallback={<ModuleSkeletonFallback />}>
            {effectiveTab === 'overview' && sharedViewProps ? (
              <OperationsOverviewView {...sharedViewProps} />
            ) : effectiveTab === 'patients' && token && activeClinicId && activeMembership ? (
              <div className="hc-card p-5 sm:p-6 space-y-4">
                {activePatientSearch && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border px-3.5 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-primary-container)',
                      borderColor: 'var(--hc-primary)',
                      color: 'var(--hc-on-primary-container)',
                    }}
                  >
                    <span>
                      Global search filter: <strong className="hc-font-mono">{activePatientSearch}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setActivePatientSearch('')
                        setGlobalSearchInput('')
                      }}
                      className="font-bold underline"
                    >
                      Clear
                    </button>
                  </div>
                )}
                <PatientDirectoryView
                  token={token}
                  clinicId={activeClinicId}
                  clinicSlug={activeClinicSlug}
                  role={activeMembership.role}
                  initialSearch={activePatientSearch}
                  onSearchChange={(val) => {
                    setActivePatientSearch(val)
                    setGlobalSearchInput(val)
                  }}
                  onOpenOdontogram={(patientId) => handleOpenPatientChart(patientId, 'odontogram')}
                  onOpenClinical={(patientId) => handleOpenPatientChart(patientId, 'treatments')}
                />
              </div>
            ) : effectiveTab === 'odontogram' && token && activeClinicId && activeMembership ? (
              <div className="hc-card p-5 sm:p-6">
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
              </div>
            ) : effectiveTab === 'treatments' && token && activeClinicId && activeMembership ? (
              <div className="hc-card p-5 sm:p-6">
                <ClinicalWorkspaceView
                  token={token}
                  clinicSlug={activeClinicSlug}
                  role={activeMembership.role}
                  initialPatientId={selectedChartPatientId}
                  onSelectPatient={setSelectedChartPatientId}
                />
              </div>
            ) : effectiveTab === 'schedule' && token && activeClinicId ? (
              <div className="hc-card p-5 sm:p-6">
                <ScheduleQueueView
                  token={token}
                  clinicId={activeClinicId}
                  clinicSlug={activeClinicSlug}
                />
              </div>
            ) : effectiveTab === 'billing' && token && activeClinicId && activeMembership ? (
              <div className="hc-card p-5 sm:p-6">
                <BillingLedgerView
                  token={token}
                  clinicSlug={activeClinicSlug}
                  clinicName={resolvedClinicName}
                />
              </div>
            ) : effectiveTab === 'inventory' && sharedViewProps ? (
              <div className="hc-card p-5 sm:p-6">
                <InventoryLabView {...sharedViewProps} />
              </div>
            ) : effectiveTab === 'reports' && sharedViewProps ? (
              <div className="hc-card p-5 sm:p-6">
                <ReportsCommissionsView {...sharedViewProps} />
              </div>
            ) : effectiveTab === 'consents' && sharedViewProps ? (
              <div className="hc-card p-5 sm:p-6">
                <DigitalConsentIntakeView {...sharedViewProps} />
              </div>
            ) : effectiveTab === 'reminders' && token && activeClinicId && activeMembership ? (
              <div className="hc-card p-5 sm:p-6">
                <RemindersQueueView
                  token={token}
                  clinicSlug={activeClinicSlug}
                  clinicName={resolvedClinicName}
                />
              </div>
            ) : effectiveTab === 'roster' && sharedViewProps ? (
              <div className="hc-card p-5 sm:p-6">
                <DentistsRosterView {...sharedViewProps} />
              </div>
            ) : effectiveTab === 'settings' && token && activeMembership ? (
              <div className="hc-card p-5 sm:p-6">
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
              </div>
            ) : (
              <div
                className="rounded-[14px] border border-dashed p-8 text-center space-y-2"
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
                  <span className="hc-font-mono">clinic_id = {activeClinicId ?? 'resolved'}</span>)
                  and tenant-isolated Dexie storage.
                </p>
              </div>
            )}
          </Suspense>
        </div>

        {/* Compact Tenant-Isolated Dexie Storage Footer Strip */}
        <footer
          className="mt-auto border-t"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 px-4 py-2.5 text-xs sm:px-6">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setConflictDrawerOpen(true)}
                className="text-[11px] hover:underline cursor-pointer"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Outbox: <strong className="hc-font-mono">{outboxSync.pendingCount}</strong>{' '}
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
              </button>
            </div>
            <FooterLiveClock />
          </div>
        </footer>
      </main>

      {conflictDrawerOpen && activeClinicId && token && (
        <OfflineConflictDrawer
          isOpen={conflictDrawerOpen}
          onClose={() => setConflictDrawerOpen(false)}
          clinicId={activeClinicId}
          clinicSlug={activeClinicSlug}
          token={token}
          isOnline={isOnline}
        />
      )}

      {/* Quick-Booking New Appointment Modal */}
      {newApptModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quick-appt-modal-title"
        >
          <div
            className="w-full max-w-md rounded-[14px] border p-5 shadow-xl space-y-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <h2
                id="quick-appt-modal-title"
                className="hc-font-display text-xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                New Appointment
              </h2>
              <button
                type="button"
                onClick={() => setNewApptModalOpen(false)}
                aria-label="Close new appointment modal"
                className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors hover:bg-[var(--hc-surface-low)]"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {quickError && (
              <div
                role="alert"
                className="rounded-[10px] border px-3 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  borderColor: 'var(--hc-error)',
                  color: 'var(--hc-on-error-bg)',
                }}
              >
                {quickError}
              </div>
            )}

            <form onSubmit={handleQuickBookingSubmit} className="space-y-3">
              <div className="space-y-1">
                <label
                  htmlFor="quick-appt-patient-select"
                  className="block text-xs font-bold"
                  style={{ color: 'var(--hc-on-muted)' }}
                >
                  Patient
                </label>
                <div className="flex items-center gap-2">
                  <select
                    id="quick-appt-patient-select"
                    required
                    value={quickPatientId}
                    onChange={(e) => setQuickPatientId(e.target.value)}
                    className="min-w-0 flex-1 rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    <option value="">Select patient…</option>
                    {(quickPatientsData?.data ?? []).map((pt) => (
                      <option key={pt.id} value={pt.id}>
                        {pt.first_name} {pt.last_name}{' '}
                        {pt.phone ? `(${pt.phone})` : '(Walk-in · No phone)'}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      setWalkInError(null)
                      setQuickWalkInOpen((prev) => !prev)
                    }}
                    aria-label="Register new walk-in patient"
                    aria-expanded={quickWalkInOpen}
                    title="Register new walk-in patient (no phone or internet required)"
                    className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[10px] border font-bold transition-colors"
                    style={{
                      backgroundColor: quickWalkInOpen
                        ? 'var(--hc-primary)'
                        : 'var(--hc-surface-low)',
                      borderColor: quickWalkInOpen ? 'var(--hc-primary)' : 'var(--hc-outline)',
                      color: quickWalkInOpen ? 'var(--hc-on-primary)' : 'var(--hc-primary)',
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {quickWalkInOpen && (
                <div
                  className="rounded-[10px] border p-3 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      Quick Walk-In Patient Registration
                    </p>
                    <button
                      type="button"
                      onClick={() => setQuickWalkInOpen(false)}
                      className="text-[11px] font-semibold underline"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      Close
                    </button>
                  </div>

                  {walkInError && (
                    <div
                      role="alert"
                      className="rounded-[8px] border px-2.5 py-1.5 text-[11px] font-semibold"
                      style={{
                        backgroundColor: 'var(--hc-error-bg)',
                        borderColor: 'var(--hc-error)',
                        color: 'var(--hc-on-error-bg)',
                      }}
                    >
                      {walkInError}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="walk-in-first-name"
                        className="block text-[11px] font-bold"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        First name *
                      </label>
                      <input
                        id="walk-in-first-name"
                        type="text"
                        value={walkInFirstName}
                        onChange={(e) => setWalkInFirstName(e.target.value)}
                        placeholder="First name *"
                        className="w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="walk-in-last-name"
                        className="block text-[11px] font-bold"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Last name *
                      </label>
                      <input
                        id="walk-in-last-name"
                        type="text"
                        value={walkInLastName}
                        onChange={(e) => setWalkInLastName(e.target.value)}
                        placeholder="Last name *"
                        className="w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="walk-in-birthdate"
                        className="block text-[11px] font-bold"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Birthdate *
                      </label>
                      <input
                        id="walk-in-birthdate"
                        type="date"
                        value={walkInBirthdate}
                        onChange={(e) => setWalkInBirthdate(e.target.value)}
                        className="hc-font-mono w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="walk-in-sex"
                        className="block text-[11px] font-bold"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Sex
                      </label>
                      <select
                        id="walk-in-sex"
                        value={walkInSex}
                        onChange={(e) =>
                          setWalkInSex(
                            e.target.value as 'female' | 'male' | 'other' | 'prefer_not_to_say',
                          )
                        }
                        className="w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      >
                        <option value="female">Female</option>
                        <option value="male">Male</option>
                        <option value="other">Other</option>
                        <option value="prefer_not_to_say">Prefer not to say</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div className="space-y-1">
                      <label
                        htmlFor="walk-in-phone"
                        className="block text-[11px] font-bold"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Mobile (optional)
                      </label>
                      <input
                        id="walk-in-phone"
                        type="tel"
                        value={walkInPhone}
                        onChange={(e) => setWalkInPhone(e.target.value)}
                        placeholder="Mobile (optional)"
                        className="hc-font-mono w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </div>
                    <div className="space-y-1">
                      <label
                        htmlFor="walk-in-guardian"
                        className="block text-[11px] font-bold"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Guardian (optional)
                      </label>
                      <input
                        id="walk-in-guardian"
                        type="text"
                        value={walkInGuardian}
                        onChange={(e) => setWalkInGuardian(e.target.value)}
                        placeholder="Guardian (optional)"
                        className="w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label
                      htmlFor="walk-in-allergies"
                      className="block text-[11px] font-bold"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      Life-threatening allergies (optional)
                    </label>
                    <input
                      id="walk-in-allergies"
                      type="text"
                      value={walkInAllergies}
                      onChange={(e) => setWalkInAllergies(e.target.value)}
                      placeholder="Life-threatening allergies (optional, comma-separated)"
                      className="w-full rounded-[8px] border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={createQuickWalkInMutation.isPending}
                      onClick={() => createQuickWalkInMutation.mutate()}
                      className="inline-flex items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-xs font-bold transition-colors disabled:opacity-60"
                      style={{
                        backgroundColor: 'var(--hc-primary)',
                        color: 'var(--hc-on-primary)',
                      }}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {createQuickWalkInMutation.isPending
                        ? 'Registering…'
                        : 'Register & Select Patient'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                    Date
                  </span>
                  <input
                    type="date"
                    required
                    value={quickDate}
                    onChange={(e) => setQuickDate(e.target.value)}
                    className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                    Start Time
                  </span>
                  <input
                    type="time"
                    required
                    value={quickStartTime}
                    onChange={(e) => setQuickStartTime(e.target.value)}
                    className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                    Duration
                  </span>
                  <select
                    value={quickDurationMins}
                    onChange={(e) => setQuickDurationMins(Number(e.target.value))}
                    className="w-full rounded-[10px] border px-2.5 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>60 min</option>
                    <option value={90}>90 min</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                    Visit Type
                  </span>
                  <select
                    value={quickVisitType}
                    onChange={(e) => setQuickVisitType(e.target.value as AppointmentVisitType)}
                    className="w-full rounded-[10px] border px-2.5 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    <option value="appointment">Scheduled</option>
                    <option value="walk_in">Walk-in</option>
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                    Chair
                  </span>
                  <input
                    type="text"
                    value={quickChairLabel}
                    onChange={(e) => setQuickChairLabel(e.target.value)}
                    placeholder="Chair 1"
                    className="w-full rounded-[10px] border px-2.5 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                  Chief Complaint / Notes
                </span>
                <input
                  type="text"
                  value={quickNotes}
                  onChange={(e) => setQuickNotes(e.target.value)}
                  placeholder="e.g. Oral prophylaxis, crown prep"
                  className="w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setNewApptModalOpen(false)}
                  className="hc-btn-secondary rounded-[10px] px-4 py-2 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createQuickAppointmentMutation.isPending}
                  className="hc-btn-primary rounded-[10px] px-4 py-2 text-xs font-bold disabled:opacity-50"
                >
                  {createQuickAppointmentMutation.isPending ? 'Booking…' : 'Book Appointment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
