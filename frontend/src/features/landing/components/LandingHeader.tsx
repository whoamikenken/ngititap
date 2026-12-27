import { Menu, Phone, X } from 'lucide-react'
import { type MouseEvent, useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { withTenantPath } from '../../../lib/tenant'
import type { ClinicSummary } from '../../../types/api'
import { LandingPillButton } from './LandingPillButton'
import type { LandingNavLink } from './types'

export interface LandingHeaderProps {
  clinic: ClinicSummary
  monogram: string
  logoSrc?: string
  signupPath?: string
  loginPath?: string
  navLinks?: readonly LandingNavLink[]
  subtitle?: string
  ctaLabel?: string
  loginLabel?: string
  monogramShape?: 'rounded-full' | 'rounded-xl'
  phone?: string
  topAccentBar?: boolean
}

export function LandingHeader({
  clinic,
  monogram,
  logoSrc,
  signupPath,
  loginPath,
  navLinks = [],
  subtitle = 'Dental clinic',
  ctaLabel = 'Book an appointment',
  loginLabel = 'Sign in',
  monogramShape = 'rounded-xl',
  phone,
  topAccentBar = false,
}: LandingHeaderProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const mobileNavId = useId()

  const resolvedSignupPath = signupPath ?? withTenantPath('/patient/signup', clinic.slug)
  const resolvedLoginPath = loginPath ?? withTenantPath('/login', clinic.slug)

  function handleSectionLinkClick(
    event: MouseEvent<HTMLAnchorElement>,
    href: string,
    closeMobileMenu = false,
  ) {
    if (!href.startsWith('#')) {
      if (closeMobileMenu) setMenuOpen(false)
      return
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth'

    if (href === '#top') {
      event.preventDefault()
      if (closeMobileMenu) setMenuOpen(false)
      window.scrollTo({ top: 0, behavior })
      window.history.replaceState(null, '', '#top')
      return
    }

    const targetId = href.slice(1)
    const targetElement = document.getElementById(targetId)
    if (targetElement) {
      event.preventDefault()
      if (closeMobileMenu) setMenuOpen(false)
      targetElement.scrollIntoView({ behavior, block: 'start' })
      window.history.replaceState(null, '', href)
    } else if (closeMobileMenu) {
      setMenuOpen(false)
    }
  }

  useEffect(() => {
    if (!menuOpen) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setMenuOpen(false)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [menuOpen])

  return (
    <header className="sticky top-0 z-30 border-b border-[#BEC9C8]/80 bg-[#F7FAF9]/95 backdrop-blur-md">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:px-4 focus:py-2.5 focus:text-sm focus:font-semibold focus:text-white focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-white focus:ring-offset-2"
        style={{ backgroundColor: 'var(--clinic-primary, #006A6A)' }}
      >
        Skip to main content
      </a>
      {topAccentBar ? (
        <div
          className="h-0.5 w-full"
          style={{ backgroundColor: 'var(--clinic-accent)' }}
          aria-hidden="true"
        />
      ) : null}

      <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-4 px-5 py-3.5 sm:px-8 lg:px-12">
        {/* Brand Identity */}
        <a
          href="#top"
          onClick={(event) => handleSectionLinkClick(event, '#top', true)}
          className="flex min-w-0 items-center gap-3 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2"
        >
          {logoSrc ? (
            <img
              src={logoSrc}
              alt={`${clinic.name} logo`}
              width={40}
              height={40}
              loading="eager"
              decoding="async"
              className={`h-10 w-10 shrink-0 border border-[#BEC9C8] object-cover shadow-xs ${monogramShape}`}
            />
          ) : (
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center text-sm font-bold text-white shadow-xs ${monogramShape}`}
              style={{ backgroundColor: 'var(--clinic-primary)' }}
              aria-hidden="true"
            >
              {monogram}
            </span>
          )}
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold leading-tight text-[#181C1C] sm:text-base">
              {clinic.name}
            </span>
            <span className="block truncate text-[12px] leading-4 text-[#3E4948]">{subtitle}</span>
          </span>
        </a>

        {/* Desktop Section Anchors */}
        {navLinks.length > 0 ? (
          <nav aria-label="Page sections" className="hidden items-center gap-6 lg:flex">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(event) => handleSectionLinkClick(event, item.href)}
                className="rounded-md px-1 py-1 text-[14px] font-medium text-[#3E4948] transition-colors duration-150 ease-out hover:text-[#181C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2"
              >
                {item.label}
              </a>
            ))}
          </nav>
        ) : null}

        {/* Desktop Auth & Primary Booking CTAs */}
        <div className="hidden shrink-0 items-center gap-3 lg:flex">
          <Link
            to={resolvedLoginPath}
            className="inline-flex min-h-[44px] items-center rounded-full px-4 py-2 text-[14px] font-semibold text-[#3E4948] transition-colors duration-150 ease-out hover:bg-[#EBEEEE] hover:text-[#181C1C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2"
          >
            {loginLabel}
          </Link>
          <LandingPillButton to={resolvedSignupPath} variant="primary" size="md">
            {ctaLabel}
          </LandingPillButton>
        </div>

        {/* Mobile Menu Trigger (44x44 touch target) */}
        <div className="flex shrink-0 items-center gap-2 lg:hidden">
          <LandingPillButton
            variant="icon"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-expanded={menuOpen}
            aria-controls={mobileNavId}
            aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          >
            {menuOpen ? (
              <X className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Menu className="h-5 w-5" aria-hidden="true" />
            )}
          </LandingPillButton>
        </div>
      </div>

      {/* Accessible Mobile Drawer Panel */}
      {menuOpen ? (
        <div
          id={mobileNavId}
          className="dc-drawer-enter border-t border-[#BEC9C8] bg-white px-5 pb-6 pt-4 shadow-md lg:hidden"
        >
          <nav aria-label="Mobile clinic navigation" className="flex flex-col gap-1">
            {navLinks.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={(event) => handleSectionLinkClick(event, item.href, true)}
                className="flex min-h-[44px] items-center rounded-xl px-3 py-2.5 text-[15px] font-medium text-[#181C1C] transition-colors duration-150 hover:bg-[#F1F4F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)]"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="mt-4 flex flex-col gap-3 border-t border-[#EBEEEE] pt-4">
            <LandingPillButton
              to={resolvedSignupPath}
              variant="primary"
              size="md"
              onClick={() => setMenuOpen(false)}
              className="w-full"
            >
              {ctaLabel}
            </LandingPillButton>

            <LandingPillButton
              to={resolvedLoginPath}
              variant="secondary"
              size="md"
              onClick={() => setMenuOpen(false)}
              className="w-full"
            >
              {loginLabel}
            </LandingPillButton>

            {phone ? (
              <a
                href={`tel:${phone}`}
                onClick={() => setMenuOpen(false)}
                className="dc-font-mono flex min-h-[44px] items-center justify-center gap-2 rounded-full border border-[#BEC9C8] bg-[#F7FAF9] px-4 py-2.5 text-[14px] font-medium text-[#181C1C] hover:bg-[#F1F4F3]"
              >
                <Phone className="h-4 w-4 text-[#3E4948]" aria-hidden="true" />
                <span>{phone}</span>
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </header>
  )
}
