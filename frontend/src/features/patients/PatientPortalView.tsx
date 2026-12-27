import { useQuery } from '@tanstack/react-query'
import {
  CalendarPlus,
  ClipboardList,
  FileImage,
  Home,
  Pill,
  ShieldCheck,
  UserPen,
} from 'lucide-react'
import { useState } from 'react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { fetchMyPatientProfile } from '../../lib/api'
import { NotificationsBell } from '../workspace/NotificationsBell'
import { AllergyAlertBanner } from './AllergyAlertBanner'
import { BookVisitTab } from './portal/BookVisitTab'
import { DigitalConsentTab } from './portal/DigitalConsentTab'
import { EditProfileTab } from './portal/EditProfileTab'
import { HomeScheduleTab } from './portal/HomeScheduleTab'
import { PostProcedureCareTab } from './portal/PostProcedureCareTab'
import { TreatmentHistoryTab } from './portal/TreatmentHistoryTab'
import { XraysFilesTab } from './portal/XraysFilesTab'
import type { PatientPortalTab } from './portal/types'

interface PatientPortalViewProps {
  token: string
  clinicSlug: string
  clinicName: string
}

interface PortalNavItem {
  id: PatientPortalTab
  desktopLabel: string
  mobileLabel: string
  icon: typeof Home
}

const MOBILE_PORTAL_NAV_ITEMS: PortalNavItem[] = [
  { id: 'home', desktopLabel: 'Home & Schedule', mobileLabel: 'Home', icon: Home },
  {
    id: 'treatments',
    desktopLabel: 'Treatment History & Care',
    mobileLabel: 'Care',
    icon: ClipboardList,
  },
  { id: 'files', desktopLabel: 'X-Rays & Attachments', mobileLabel: 'X-Rays', icon: FileImage },
  { id: 'book', desktopLabel: 'Book a Visit', mobileLabel: 'Book', icon: CalendarPlus },
  { id: 'profile', desktopLabel: 'Edit Profile', mobileLabel: 'Profile', icon: UserPen },
  {
    id: 'consents',
    desktopLabel: 'Digital Consent & Intake',
    mobileLabel: 'Consent',
    icon: ShieldCheck,
  },
]

const DESKTOP_PORTAL_NAV_ITEMS: PortalNavItem[] = [
  MOBILE_PORTAL_NAV_ITEMS[0],
  MOBILE_PORTAL_NAV_ITEMS[1],
  {
    id: 'care_rx',
    desktopLabel: 'Post-Care & Rx',
    mobileLabel: 'Care & Rx',
    icon: Pill,
  },
  ...MOBILE_PORTAL_NAV_ITEMS.slice(2),
]

/**
 * Dedicated 6-Tab Responsive Patient Portal view rendered inside Zone 3 (`/app`)
 * when the signed-in member's role in the active clinic is `patient`.
 */
export function PatientPortalView({ token, clinicSlug, clinicName }: PatientPortalViewProps) {
  const [activeTab, setActiveTab] = useState<PatientPortalTab>('home')
  const [homeBanner, setHomeBanner] = useState<string | null>(null)

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patient', 'me'],
    queryFn: () => fetchMyPatientProfile(token, clinicSlug),
  })

  if (isLoading) {
    return (
      <SkeletonBlock
        variant="cards"
        count={3}
        label="Loading your patient chart…"
      />
    )
  }

  if (isError || !data) {
    return (
      <div
        role="alert"
        className="rounded-2xl p-4 text-sm"
        style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
      >
        {error instanceof Error ? error.message : 'Unable to load your patient profile.'}
      </div>
    )
  }

  const { patient } = data

  const handleBooked = (confirmationMessage: string) => {
    setHomeBanner(confirmationMessage)
    setActiveTab('home')
  }

  return (
    <div className="min-w-0 space-y-6 pb-24 md:pb-6 overflow-x-hidden">
      {/* Studio Ivory & Cobalt Portal Header */}
      <div
        className="flex items-start justify-between gap-3 pb-4"
        style={{ borderBottom: '1px solid var(--hc-outline)' }}
      >
        <div className="min-w-0">
          <p
            className="text-xs font-semibold uppercase tracking-[0.14em]"
            style={{ color: 'var(--hc-primary)' }}
          >
            Patient Portal · {clinicName}
          </p>
          <h1
            className="hc-font-display mt-1 text-2xl font-semibold tracking-tight sm:text-3xl"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            {patient.first_name} {patient.last_name}
          </h1>
          <p className="hc-font-mono mt-0.5 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            {patient.phone}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <NotificationsBell token={token} clinicSlug={clinicSlug} />
        </div>
      </div>

      {/* Persistent High-Contrast Red Allergy Alert Banner across all tabs */}
      <AllergyAlertBanner allergies={patient.life_threatening_allergies} />

      {/* Mobile Quick-Access Pill for Post-Procedure Care & Rx (< md) */}
      <div className="flex items-center justify-between gap-2 md:hidden">
        <button
          type="button"
          data-active={activeTab === 'care_rx' ? 'true' : 'false'}
          aria-current={activeTab === 'care_rx' ? 'page' : undefined}
          onClick={() => setActiveTab('care_rx')}
          className="inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-semibold transition-colors"
          style={{
            backgroundColor:
              activeTab === 'care_rx'
                ? 'var(--hc-primary)'
                : 'var(--hc-primary-container)',
            borderColor: 'var(--hc-primary)',
            color:
              activeTab === 'care_rx'
                ? 'var(--hc-on-primary)'
                : 'var(--hc-on-primary-container)',
          }}
        >
          <Pill className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Post-Care &amp; Rx</span>
        </button>
      </div>

      {/* Desktop Pill Navigation (md and up) */}
      <nav
        aria-label="Patient Portal Navigation"
        className="hidden md:flex md:flex-wrap md:items-center md:gap-2"
      >
        {DESKTOP_PORTAL_NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const isActive = activeTab === item.id
          return (
            <button
              key={item.id}
              type="button"
              data-active={isActive ? 'true' : 'false'}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold"
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.desktopLabel}</span>
            </button>
          )
        })}
      </nav>

      {/* Active Tab Content */}
      <div className="min-w-0">
        {activeTab === 'home' && (
          <HomeScheduleTab
            token={token}
            clinicSlug={clinicSlug}
            clinicName={clinicName}
            patient={patient}
            statusBanner={homeBanner}
            onDismissBanner={() => setHomeBanner(null)}
            onNavigateTab={setActiveTab}
          />
        )}

        {activeTab === 'treatments' && (
          <TreatmentHistoryTab token={token} clinicSlug={clinicSlug} />
        )}

        {activeTab === 'care_rx' && (
          <PostProcedureCareTab
            token={token}
            clinicSlug={clinicSlug}
            clinicName={clinicName}
            onBack={() => setActiveTab('treatments')}
          />
        )}

        {activeTab === 'files' && <XraysFilesTab token={token} clinicSlug={clinicSlug} />}

        {activeTab === 'book' && (
          <BookVisitTab
            token={token}
            clinicSlug={clinicSlug}
            clinicName={clinicName}
            onBooked={handleBooked}
          />
        )}

        {activeTab === 'profile' && (
          <EditProfileTab token={token} clinicSlug={clinicSlug} patient={patient} />
        )}

        {activeTab === 'consents' && (
          <DigitalConsentTab
            token={token}
            clinicSlug={clinicSlug}
            clinicName={clinicName}
            patient={patient}
          />
        )}
      </div>

      {/* Mobile Compact 6-Icon Bottom Navigation Bar (< md) */}
      <nav
        aria-label="Patient Portal Mobile Navigation"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t px-1 py-1.5 backdrop-blur-md md:hidden"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        {MOBILE_PORTAL_NAV_ITEMS.map((item) => {
          const Icon = item.icon
          const isActive =
            activeTab === item.id || (item.id === 'treatments' && activeTab === 'care_rx')
          return (
            <button
              key={item.id}
              type="button"
              data-active={isActive ? 'true' : 'false'}
              aria-current={isActive ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className="flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-[10px] font-semibold transition-colors"
              style={{
                backgroundColor: isActive ? 'var(--hc-primary-container)' : 'transparent',
                color: isActive ? 'var(--hc-on-primary-container)' : 'var(--hc-on-muted)',
              }}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.mobileLabel}</span>
            </button>
          )
        })}
      </nav>
    </div>
  )
}
