import { CalendarPlus, Phone } from 'lucide-react'
import { LandingPillButton } from './LandingPillButton'

export interface LandingMobileStickyCtaProps {
  signupPath: string
  ctaLabel?: string
  phone?: string
  callLabel?: string
}

export function LandingMobileStickyCta({
  signupPath,
  ctaLabel = 'Book an appointment',
  phone,
  callLabel = 'Call',
}: LandingMobileStickyCtaProps) {
  return (
    <div
      role="region"
      aria-label="Quick clinic actions"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-[#BEC9C8] bg-white/95 px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_16px_rgba(24,28,28,0.06)] backdrop-blur-md sm:hidden"
    >
      <div className="mx-auto flex max-w-md items-center gap-2.5">
        {phone ? (
          <LandingPillButton
            href={`tel:${phone}`}
            variant="secondary"
            size="md"
            leadingIcon={<Phone className="h-4 w-4" />}
            className="shrink-0 px-4"
          >
            {callLabel}
          </LandingPillButton>
        ) : null}

        <LandingPillButton
          to={signupPath}
          variant="primary"
          size="md"
          leadingIcon={<CalendarPlus className="h-4 w-4" />}
          className="min-w-0 flex-1 truncate"
        >
          {ctaLabel}
        </LandingPillButton>
      </div>
    </div>
  )
}
