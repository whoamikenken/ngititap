import { Lock, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { withTenantPath } from '../../lib/tenant'

interface ClinicTrustHeaderProps {
  clinicName: string
  clinicSlug: string
  logoSrc?: string | null
  variant?: 'bar' | 'panel'
  isDark?: boolean
}

/**
 * Zone 2 — Locked System Auth Trust Header.
 * Deliberately ignores clinic theme overrides and custom sections; displays ONLY
 * the verified clinic name, logo mark, and neutral system badge for anti-phishing trust context.
 */
export function ClinicTrustHeader({
  clinicName,
  clinicSlug,
  logoSrc,
  variant = 'bar',
  isDark = false,
}: ClinicTrustHeaderProps) {
  const monogram = clinicName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  if (variant === 'panel') {
    const resolvedLogo = logoSrc ?? '/icon.svg'

    return (
      <div className="flex flex-col items-center text-center gap-4">
        <div
          className={`w-32 h-32 rounded-[16px] overflow-hidden bg-white p-1.5 shadow-sm border flex items-center justify-center ${
            isDark ? 'border-[#444653]' : 'border-white/20'
          }`}
        >
          <img
            src={resolvedLogo}
            alt={`${clinicName} logo`}
            width={116}
            height={116}
            loading="eager"
            decoding="async"
            className="w-full h-full object-contain rounded-[10px]"
          />
        </div>
        <div className="flex flex-col items-center gap-1">
          <div className="flex items-center justify-center gap-1.5">
            <p
              className={`font-[family-name:var(--font-crimson-pro)] text-[20px] font-bold leading-tight ${
                isDark ? 'text-[#EAE1DA]' : 'text-white'
              }`}
            >
              {clinicName}
            </p>
            <ShieldCheck
              className={`h-4 w-4 shrink-0 ${isDark ? 'text-[#79DB8D]' : 'text-[#C5FFCA]'}`}
              aria-label="Verified clinic"
            />
          </div>
          <p
            className={`font-[family-name:var(--font-spline-sans-mono)] text-[12px] leading-[16px] ${
              isDark ? 'text-[#C4C5D5]' : 'text-white/80'
            }`}
          >
            Verified Clinic · {clinicSlug}
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
        <div className="flex items-center gap-3">
          {logoSrc ? (
            <img
              src={logoSrc}
              alt={`${clinicName} logo`}
              width={40}
              height={40}
              loading="eager"
              decoding="async"
              className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover"
            />
          ) : (
            <div
              className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white"
              aria-hidden="true"
            >
              {monogram || 'NT'}
            </div>
          )}
          <div>
            <div className="flex items-center gap-1.5">
              <span className="text-sm font-bold text-slate-900">{clinicName}</span>
              <ShieldCheck className="h-4 w-4 text-emerald-600" aria-label="Verified clinic" />
            </div>
            <p className="flex items-center gap-1 text-xs text-slate-500">
              <Lock className="h-3 w-3" aria-hidden="true" />
              NgitiTap Locked System Authentication
            </p>
          </div>
        </div>

        <Link
          to={withTenantPath('/', clinicSlug)}
          className="text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
        >
          Back to clinic page
        </Link>
      </div>
    </div>
  )
}
