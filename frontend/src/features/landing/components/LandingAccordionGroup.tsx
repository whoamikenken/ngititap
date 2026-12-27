import { ChevronDown } from 'lucide-react'
import { memo } from 'react'
import type { LandingFaqItem } from './types'

export interface LandingAccordionGroupProps {
  items: readonly LandingFaqItem[]
  groupName?: string
  defaultOpenFirst?: boolean
  className?: string
}

export const LandingAccordionGroup = memo(function LandingAccordionGroup({
  items,
  groupName = 'faq-group',
  defaultOpenFirst = true,
  className = '',
}: LandingAccordionGroupProps) {
  if (items.length === 0) {
    return null
  }

  return (
    <div
      data-component-type="accordion"
      data-component-variant="group"
      className={`flex flex-col gap-3 ${className}`.trim()}
    >
      {items.map((item, index) => (
        <details
          key={item.id}
          name={groupName}
          open={defaultOpenFirst && index === 0 ? true : undefined}
          className="group rounded-2xl border border-[#BEC9C8] bg-white p-5 transition-colors duration-150 ease-out open:border-[var(--clinic-primary-border)]"
        >
          <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg text-[17px] font-semibold leading-6 text-[#181C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2 md:text-[18px] [&::-webkit-details-marker]:hidden">
            <span>{item.question}</span>
            <ChevronDown
              className="h-5 w-5 shrink-0 text-[#3E4948] transition-transform duration-[250ms] ease-[cubic-bezier(0.2,0,0,1)] group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden="true"
            />
          </summary>
          <div className="pt-3">
            <p className="text-[15px] leading-[22px] text-[#3E4948]">{item.answer}</p>
          </div>
        </details>
      ))}
    </div>
  )
})
