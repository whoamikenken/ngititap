import { AlertOctagon } from 'lucide-react'

interface AllergyAlertBannerProps {
  allergies: string[]
  compact?: boolean
}

/**
 * Persistent high-contrast clinical alert banner for life-threatening allergies.
 */
export function AllergyAlertBanner({ allergies, compact = false }: AllergyAlertBannerProps) {
  if (!allergies || allergies.length === 0) {
    return null
  }

  if (compact) {
    return (
      <span
        role="status"
        className="inline-flex items-center gap-1 rounded-md bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white"
      >
        <AlertOctagon className="h-3 w-3 shrink-0" aria-hidden="true" />
        Allergy: {allergies.join(', ')}
      </span>
    )
  }

  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-xl border-2 border-red-700 bg-red-600 px-4 py-3 text-white shadow-sm"
    >
      <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
      <div className="text-sm">
        <p className="font-bold uppercase tracking-wide text-xs">
          Life-Threatening Allergy Alert
        </p>
        <p className="mt-0.5 font-semibold">{allergies.join(' · ')}</p>
      </div>
    </div>
  )
}
