import { useQuery } from '@tanstack/react-query'
import { AlertCircle, Building2, Globe, RefreshCw } from 'lucide-react'
import { type CSSProperties, type ComponentType, Suspense, lazy } from 'react'
import { useLocation } from 'react-router-dom'
import { ApiRequestError, fetchClinicLanding } from '../../lib/api'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import {
  getRootDomainUrl,
  isSubdomainTenantHost,
  resolveClinicSlug,
  sanitizeFontToken,
  sanitizeHexColor,
  sanitizeTemplateToken,
  withTenantPath,
} from '../../lib/tenant'
import type { AllowedClinicTemplate } from '../../types/api'
import type { LandingTemplateProps } from './components/types'

const ClassicLandingTemplate = lazy(() => import('./templates/ClassicLandingTemplate'))
const FamilyGeneralTemplate = lazy(() => import('./templates/FamilyGeneralTemplate'))
const CosmeticAestheticTemplate = lazy(() => import('./templates/CosmeticAestheticTemplate'))
const OrthodonticsImplantsTemplate = lazy(
  () => import('./templates/OrthodonticsImplantsTemplate'),
)
const PediatricCareTemplate = lazy(() => import('./templates/PediatricCareTemplate'))

const TEMPLATE_REGISTRY: Record<AllowedClinicTemplate, ComponentType<LandingTemplateProps>> = {
  classic: ClassicLandingTemplate,
  family_general: FamilyGeneralTemplate,
  cosmetic_aesthetic: CosmeticAestheticTemplate,
  orthodontics_implants: OrthodonticsImplantsTemplate,
  pediatric_care: PediatricCareTemplate,
}

const TEMPLATE_LOGO_ASSETS: Partial<Record<AllowedClinicTemplate, string>> = {
  family_general: '/landing-assets/family/logo.webp',
  cosmetic_aesthetic: '/landing-assets/cosmetic/logo.webp',
  orthodontics_implants: '/landing-assets/ortho/logo.webp',
  pediatric_care: '/landing-assets/pediatric/logo.webp',
}

const TEMPLATE_DEFAULT_COLORS: Record<
  AllowedClinicTemplate,
  { primary: string; accent: string }
> = {
  classic: { primary: '#0F766E', accent: '#14B8A6' },
  family_general: { primary: '#005454', accent: '#14B8A6' },
  cosmetic_aesthetic: { primary: '#1E293B', accent: '#C2854C' },
  orthodontics_implants: { primary: '#4338CA', accent: '#F59E0B' },
  pediatric_care: { primary: '#0F6E6E', accent: '#D97757' },
}

const LOCAL_DEMO_CLINICS = [
  { slug: 'smilecare', label: 'smilecare', activeClass: 'text-teal-300' },
  { slug: 'brighttooth', label: 'brighttooth', activeClass: 'text-amber-300' },
  { slug: 'lumina', label: 'lumina', activeClass: 'text-orange-200' },
  { slug: 'littlesmiles', label: 'littlesmiles', activeClass: 'text-emerald-300' },
] as const

function LandingLoadingState() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F7FAF9] px-6">
      <div className="space-y-3 text-center">
        <div className="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-[#DAE5E4] border-t-[#005454]" />
        <p className="text-sm font-medium text-[#3E4948]">Loading clinic page…</p>
      </div>
    </div>
  )
}

export function ClinicLandingRenderer() {
  const location = useLocation()
  const clinicSlug = resolveClinicSlug(location.search)

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['clinic', clinicSlug, 'landing'],
    queryFn: () => fetchClinicLanding(clinicSlug),
    staleTime: 60_000,
    retry: (failureCount, err) =>
      !(err instanceof ApiRequestError && err.status === 404) && failureCount < 1,
  })

  const isNotFoundError = error instanceof ApiRequestError && error.status === 404
  const resolvedTemplateForMeta = data
    ? sanitizeTemplateToken(data.landing.theme_tokens?.template)
    : null
  useDocumentTitle(
    data?.clinic.name ??
      (isError ? (isNotFoundError ? 'Clinic Not Found — NgitiTap' : 'NgitiTap') : undefined),
    resolvedTemplateForMeta ? TEMPLATE_LOGO_ASSETS[resolvedTemplateForMeta] : null,
  )

  if (isLoading) {
    return <LandingLoadingState />
  }

  if (isError || !data) {
    const isNotFound = error instanceof ApiRequestError && error.status === 404
    const onSubdomain = isSubdomainTenantHost()
    const rootDomainUrl = getRootDomainUrl()
    const requestedHost = window.location.hostname

    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 px-6 py-12">
        <div
          role="alert"
          className="w-full max-w-lg space-y-5 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm"
        >
          <div
            className={`mx-auto flex h-12 w-12 items-center justify-center rounded-2xl ${
              isNotFound ? 'bg-slate-100 text-slate-700' : 'bg-amber-50 text-amber-700'
            }`}
            aria-hidden="true"
          >
            {isNotFound ? <Building2 className="h-6 w-6" /> : <AlertCircle className="h-6 w-6" />}
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              {isNotFound ? '404 · NgitiTap Clinic Directory' : 'Connection Notice'}
            </p>
            <h1 className="text-2xl font-bold text-slate-900">
              {isNotFound ? 'Clinic Not Found' : 'Unable to Load Clinic Page'}
            </h1>
            {isNotFound ? (
              <p className="text-sm leading-relaxed text-slate-600">
                {onSubdomain ? (
                  <>
                    No NgitiTap dental clinic is currently registered at{' '}
                    <span className="font-mono font-semibold text-slate-900">{requestedHost}</span>.
                    Please check the clinic web address for typos or contact your dental clinic
                    directly.
                  </>
                ) : (
                  <>
                    We could not find a registered clinic matching{' '}
                    <span className="font-mono font-semibold text-slate-900">{clinicSlug}</span>.
                  </>
                )}
              </p>
            ) : (
              <p className="text-sm leading-relaxed text-slate-600">
                {error instanceof Error
                  ? error.message
                  : 'We had trouble reaching NgitiTap. Please check your internet connection and try again.'}
              </p>
            )}
          </div>

          <div className="flex flex-wrap justify-center gap-2.5 pt-1">
            {!isNotFound && (
              <button
                type="button"
                onClick={() => void refetch()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                Try Again
              </button>
            )}

            {onSubdomain && rootDomainUrl ? (
              <a
                href={rootDomainUrl}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
              >
                <Globe className="h-4 w-4" aria-hidden="true" />
                Go to NgitiTap Home
              </a>
            ) : (
              <>
                <a
                  href="/?clinic=smilecare"
                  className="rounded-lg bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
                >
                  SmileCare
                </a>
                <a
                  href="/?clinic=brighttooth"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  BrightTooth
                </a>
                <a
                  href="/?clinic=lumina"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Lumina
                </a>
                <a
                  href="/?clinic=littlesmiles"
                  className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  LittleSmiles
                </a>
              </>
            )}
          </div>
        </div>

        <p className="mt-6 text-xs text-slate-400">
          Powered by NgitiTap Multi-Tenant Dental Cloud
        </p>
      </div>
    )
  }

  const { clinic, landing } = data
  const templateToken = sanitizeTemplateToken(landing.theme_tokens?.template)
  const defaultPalette = TEMPLATE_DEFAULT_COLORS[templateToken]
  const primaryColor = sanitizeHexColor(landing.theme_tokens?.primary, defaultPalette.primary)
  const accentColor = sanitizeHexColor(landing.theme_tokens?.accent, defaultPalette.accent)
  const fontToken = sanitizeFontToken(landing.theme_tokens?.font)

  const themeStyle = {
    '--clinic-primary': primaryColor,
    '--clinic-accent': accentColor,
  } as CSSProperties

  const monogram = clinic.name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('')

  const signupPath = withTenantPath('/patient/signup', clinic.slug)
  const loginPath = withTenantPath('/login', clinic.slug)
  const ActiveTemplate = TEMPLATE_REGISTRY[templateToken]

  return (
    <div
      id="top"
      style={themeStyle}
      className={`dc-landing-scope min-h-screen overflow-x-clip font-clinic-${fontToken}`}
    >
      {/* Localhost tenant switcher bar for instant multi-tenant comparison */}
      {!isSubdomainTenantHost() && (
        <div className="bg-slate-900 px-4 py-2 text-xs text-slate-200">
          <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-2">
            <span>
              Local Multi-Tenant Preview — Active clinic:{' '}
              <strong className="text-white">{clinic.slug}</strong>{' '}
              <span className="text-slate-400">({templateToken})</span>
            </span>
            <div className="flex flex-wrap items-center gap-2.5">
              {LOCAL_DEMO_CLINICS.map((demo, index) => (
                <span key={demo.slug} className="inline-flex items-center gap-2.5">
                  {index > 0 ? <span aria-hidden="true">·</span> : null}
                  <a
                    href={`/?clinic=${demo.slug}`}
                    className={`underline-offset-2 ${
                      clinic.slug === demo.slug
                        ? `font-semibold underline ${demo.activeClass}`
                        : 'hover:text-white'
                    }`}
                  >
                    {demo.label}
                  </a>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={<LandingLoadingState />}>
        <ActiveTemplate
          clinic={clinic}
          landing={landing}
          primaryColor={primaryColor}
          accentColor={accentColor}
          fontToken={fontToken}
          monogram={monogram}
          signupPath={signupPath}
          loginPath={loginPath}
        />
      </Suspense>
    </div>
  )
}
