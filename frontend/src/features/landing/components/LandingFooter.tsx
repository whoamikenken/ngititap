import { ShieldCheck } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { ClinicContactInfo, ClinicSummary } from '../../../types/api'
import type { LandingNavLink } from './types'

const CURRENT_YEAR = new Date().getFullYear()

export interface LandingFooterProps {
  clinic: ClinicSummary
  monogram: string
  logoSrc?: string
  signupPath: string
  loginPath: string
  navLinks?: readonly LandingNavLink[]
  contactInfo?: ClinicContactInfo
  hasMobileStickyCta?: boolean
}

export function LandingFooter({
  clinic,
  monogram,
  logoSrc,
  signupPath,
  loginPath,
  navLinks = [],
  contactInfo,
  hasMobileStickyCta = true,
}: LandingFooterProps) {
  return (
    <footer
      className={`border-t border-[#BEC9C8] bg-[#F1F4F3] text-[#3E4948] ${
        hasMobileStickyCta ? 'pb-24 sm:pb-10' : 'pb-10'
      } pt-12`}
    >
      <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {/* Column 1: Clinic Identity & Compliance */}
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              {logoSrc ? (
                <img
                  src={logoSrc}
                  alt={`${clinic.name} logo`}
                  width={36}
                  height={36}
                  loading="lazy"
                  decoding="async"
                  className="h-9 w-9 shrink-0 rounded-xl border border-[#BEC9C8] object-cover"
                />
              ) : (
                <span
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--clinic-primary)' }}
                  aria-hidden="true"
                >
                  {monogram}
                </span>
              )}
              <span className="text-[15px] font-semibold text-[#181C1C]">{clinic.name}</span>
            </div>
            {contactInfo?.address ? (
              <p className="text-[14px] leading-5 text-[#3E4948]">{contactInfo.address}</p>
            ) : null}
            <p className="inline-flex items-center gap-1.5 rounded-full border border-[#BEC9C8] bg-white px-3 py-1 text-[12px] font-medium text-[#3E4948]">
              <ShieldCheck
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              RA 10173 Privacy &amp; RA 9484 Charting
            </p>
          </div>

          {/* Column 2: Quick Navigation */}
          <div className="space-y-3">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[#181C1C]">
              Explore
            </h3>
            {navLinks.length > 0 ? (
              <ul className="space-y-2 text-[14px]">
                {navLinks.map((item) => (
                  <li key={item.href}>
                    <a
                      href={item.href}
                      className="text-[#3E4948] transition-colors duration-150 hover:text-[#181C1C] hover:underline underline-offset-4"
                    >
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <ul className="space-y-2 text-[14px]">
                <li>
                  <a
                    href="#services"
                    className="text-[#3E4948] transition-colors duration-150 hover:text-[#181C1C] hover:underline underline-offset-4"
                  >
                    Dental services
                  </a>
                </li>
                <li>
                  <a
                    href="#contact"
                    className="text-[#3E4948] transition-colors duration-150 hover:text-[#181C1C] hover:underline underline-offset-4"
                  >
                    Hours &amp; location
                  </a>
                </li>
              </ul>
            )}
          </div>

          {/* Column 3: Locked Zone 2 Patient & Staff Links */}
          <div className="space-y-3">
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-[#181C1C]">
              Patient portal
            </h3>
            <ul className="space-y-2 text-[14px]">
              <li>
                <Link
                  to={signupPath}
                  className="font-medium text-[#181C1C] underline-offset-4 hover:underline"
                >
                  New patient registration
                </Link>
              </li>
              <li>
                <Link
                  to={loginPath}
                  className="text-[#3E4948] underline-offset-4 hover:text-[#181C1C] hover:underline"
                >
                  Patient &amp; staff sign in
                </Link>
              </li>
              {contactInfo?.phone ? (
                <li>
                  <a
                    href={`tel:${contactInfo.phone}`}
                    className="dc-font-mono text-[13px] text-[#3E4948] underline-offset-4 hover:text-[#181C1C] hover:underline"
                  >
                    {contactInfo.phone}
                  </a>
                </li>
              ) : null}
            </ul>
          </div>
        </div>

        <div className="mt-10 border-t border-[#BEC9C8]/80 pt-6 text-center text-[12px] text-[#3E4948]">
          © {CURRENT_YEAR} {clinic.name} · Secured by NgitiTap Multi-Tenant Dental Cloud
        </div>
      </div>
    </footer>
  )
}
