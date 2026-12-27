import type { CSSProperties, MouseEventHandler, ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type LandingPillButtonVariant = 'primary' | 'secondary' | 'outline' | 'inverse' | 'icon'
export type LandingPillButtonSize = 'sm' | 'md' | 'lg'

export interface LandingPillButtonProps {
  variant?: LandingPillButtonVariant
  size?: LandingPillButtonSize
  to?: string
  href?: string
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
  onClick?: MouseEventHandler<HTMLElement>
  className?: string
  style?: CSSProperties
  leadingIcon?: ReactNode
  trailingIcon?: ReactNode
  'aria-label'?: string
  'aria-expanded'?: boolean
  'aria-controls'?: string
  'aria-pressed'?: boolean
  children?: ReactNode
}

const SIZE_CLASSES: Record<LandingPillButtonSize, string> = {
  sm: 'min-h-[40px] px-4 py-2 text-[13px] leading-5',
  md: 'min-h-[44px] px-6 py-3 text-[14px] leading-5',
  lg: 'min-h-[48px] px-7 py-3.5 text-[15px] leading-5',
}

const BASE_CLASSES =
  'inline-flex items-center justify-center gap-2 rounded-full font-semibold tracking-[0.1px] transition-[background-color,border-color,color,transform,opacity] duration-150 ease-out active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 motion-reduce:transition-none motion-reduce:transform-none'

const VARIANT_CLASSES: Record<LandingPillButtonVariant, string> = {
  primary: 'dc-btn-primary text-white shadow-[0_1px_2px_rgba(24,28,28,0.08)]',
  secondary:
    'border border-[#BEC9C8] bg-white hover:bg-[#F1F4F3]',
  outline:
    'border border-[#BEC9C8] bg-transparent text-[#181C1C] hover:bg-[#F1F4F3]',
  inverse:
    'bg-white text-[#181C1C] shadow-[0_1px_3px_rgba(24,28,28,0.12)] hover:bg-[#F1F4F3]',
  icon:
    'inline-flex h-11 w-11 items-center justify-center rounded-full border border-[#BEC9C8] bg-white text-[#181C1C] transition-colors duration-150 ease-out hover:bg-[#F1F4F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2 motion-reduce:transition-none',
}

export function LandingPillButton({
  variant = 'primary',
  size = 'md',
  to,
  href,
  type = 'button',
  disabled = false,
  onClick,
  className = '',
  style,
  leadingIcon,
  trailingIcon,
  'aria-label': ariaLabel,
  'aria-expanded': ariaExpanded,
  'aria-controls': ariaControls,
  'aria-pressed': ariaPressed,
  children,
}: LandingPillButtonProps) {
  const isIcon = variant === 'icon'
  const composedClasses = isIcon
    ? `${VARIANT_CLASSES.icon} ${className}`.trim()
    : `${BASE_CLASSES} ${SIZE_CLASSES[size]} ${VARIANT_CLASSES[variant]} ${className}`.trim()

  const resolvedStyle: CSSProperties | undefined =
    variant === 'secondary' || variant === 'inverse'
      ? { color: 'var(--clinic-primary)', ...style }
      : style

  const content = (
    <>
      {leadingIcon ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {leadingIcon}
        </span>
      ) : null}
      {children}
      {trailingIcon ? (
        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
          {trailingIcon}
        </span>
      ) : null}
    </>
  )

  if (to) {
    return (
      <Link
        to={to}
        onClick={onClick as MouseEventHandler<HTMLAnchorElement> | undefined}
        className={composedClasses}
        style={resolvedStyle}
        aria-label={ariaLabel}
      >
        {content}
      </Link>
    )
  }

  if (href) {
    return (
      <a
        href={href}
        onClick={onClick as MouseEventHandler<HTMLAnchorElement> | undefined}
        className={composedClasses}
        style={resolvedStyle}
        aria-label={ariaLabel}
      >
        {content}
      </a>
    )
  }

  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick as MouseEventHandler<HTMLButtonElement> | undefined}
      className={composedClasses}
      style={resolvedStyle}
      aria-label={ariaLabel}
      aria-expanded={ariaExpanded}
      aria-controls={ariaControls}
      aria-pressed={ariaPressed}
    >
      {content}
    </button>
  )
}
