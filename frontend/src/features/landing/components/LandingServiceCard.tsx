import { ArrowRight, Clock } from 'lucide-react'
import type { ReactNode } from 'react'
import type { ClinicServiceItem } from '../../../types/api'
import { LandingPillButton } from './LandingPillButton'

export type LandingServiceCardVariant = 'elevated' | 'action' | 'interactive'

export interface LandingServiceCardProps {
  service: ClinicServiceItem
  variant?: LandingServiceCardVariant
  index?: number
  icon?: ReactNode
  badge?: string
  ctaLabel?: string
  ctaTo?: string
  className?: string
}

const CARD_VARIANT_CLASSES: Record<LandingServiceCardVariant, string> = {
  elevated:
    'flex flex-col justify-between gap-5 rounded-3xl border border-[#BEC9C8] bg-white p-6 shadow-[0_1px_2px_rgba(24,28,28,0.04)]',
  action:
    'flex flex-col justify-between gap-6 rounded-3xl border border-[#BEC9C8] bg-white p-6',
  interactive:
    'flex flex-col justify-between gap-5 rounded-3xl border border-[#BEC9C8] bg-[#F1F4F3] p-6 transition-colors duration-150 ease-out hover:bg-[#EBEEEE]',
}

export function LandingServiceCard({
  service,
  variant = 'elevated',
  index,
  icon,
  badge,
  ctaLabel,
  ctaTo,
  className = '',
}: LandingServiceCardProps) {
  const formattedIndex = index !== undefined ? String(index + 1).padStart(2, '0') : null

  return (
    <article
      data-component-type="card"
      data-component-variant={variant}
      className={`${CARD_VARIANT_CLASSES[variant]} ${className}`.trim()}
    >
      <div className="flex flex-col gap-3">
        {(icon || formattedIndex || badge) && (
          <div className="flex items-center justify-between gap-3">
            {icon ? (
              <div
                className="inline-flex h-10 w-10 items-center justify-center rounded-2xl"
                style={{
                  backgroundColor: 'var(--clinic-primary-soft)',
                  color: 'var(--clinic-primary)',
                }}
                aria-hidden="true"
              >
                {icon}
              </div>
            ) : formattedIndex ? (
              <span
                className="dc-font-mono text-[13px] font-medium tracking-wide"
                style={{ color: 'var(--clinic-primary)' }}
              >
                {formattedIndex}
              </span>
            ) : (
              <span />
            )}

            {badge ? (
              <span
                className="dc-font-mono rounded-full px-3 py-1 text-[12px] font-medium text-[#181C1C]"
                style={{ backgroundColor: 'var(--clinic-accent-soft)' }}
              >
                {badge}
              </span>
            ) : service.duration_minutes ? (
              <span className="dc-font-mono inline-flex items-center gap-1.5 rounded-full bg-[#F1F4F3] px-3 py-1 text-[12px] font-medium text-[#3E4948]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                {service.duration_minutes} mins
              </span>
            ) : null}
          </div>
        )}

        <header className="flex flex-col gap-1">
          <h3 className="text-[17px] font-semibold leading-6 text-[#181C1C] md:text-[18px]">
            {service.name}
          </h3>
          {!icon && !formattedIndex && !badge && service.duration_minutes ? (
            <p className="dc-font-mono inline-flex items-center gap-1.5 text-[12px] font-medium text-[#3E4948]">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              Approx. {service.duration_minutes} mins
            </p>
          ) : null}
        </header>

        <p className="text-[15px] leading-[22px] text-[#3E4948]">{service.description}</p>
      </div>

      {variant === 'action' && ctaTo && ctaLabel ? (
        <footer className="pt-1">
          <LandingPillButton
            to={ctaTo}
            variant="primary"
            size="sm"
            trailingIcon={<ArrowRight className="h-4 w-4" />}
          >
            {ctaLabel}
          </LandingPillButton>
        </footer>
      ) : service.duration_minutes && (icon || formattedIndex) && badge ? (
        <footer className="dc-font-mono flex items-center gap-1.5 text-[13px] font-medium text-[#3E4948]">
          <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Approx. {service.duration_minutes} mins</span>
        </footer>
      ) : null}
    </article>
  )
}
