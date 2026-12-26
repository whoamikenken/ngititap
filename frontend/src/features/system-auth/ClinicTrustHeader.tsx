import { Lock, ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import { withTenantPath } from '../../lib/tenant'

interface ClinicTrustHeaderProps {
  clinicName: string
  clinicSlug: string
}

/**
 * Zone 2 — Locked System Auth Trust Header.
 * Deliberately ignores clinic theme overrides and custom sections; displays ONLY
 * the verified clinic name and neutral system badge for anti-phishing trust context.
 */
export function ClinicTrustHeader({ clinicName, clinicSlug }: ClinicTrustHeaderProps) {
  const monogram = clinicName
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')

  return (
    <div className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-4">
        <div className="flex items-center gap-3">
          <div
            className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-sm font-bold text-white"
            aria-hidden="true"
          >
            {monogram || 'NT'}
          </div>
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
