import { CalendarClock, Mail, MapPin, Phone, ShieldCheck } from 'lucide-react'
import type { ClinicContactInfo, ClinicHoursItem, ClinicSummary } from '../../../types/api'
import { LandingPillButton } from './LandingPillButton'

export interface LandingHoursContactSectionProps {
  clinic: ClinicSummary
  clinicHours: readonly ClinicHoursItem[]
  contactInfo: ClinicContactInfo
  signupPath: string
  loginPath: string
  id?: string
  hoursHeading?: string
  contactHeading?: string
  ctaLabel?: string
  className?: string
}

export function LandingHoursContactSection({
  clinic,
  clinicHours,
  contactInfo,
  signupPath,
  loginPath,
  id = 'contact',
  hoursHeading = 'Clinic hours',
  contactHeading = 'Visit & contact',
  ctaLabel = 'Register as a new patient',
  className = '',
}: LandingHoursContactSectionProps) {
  return (
    <section id={id} className={`py-16 lg:py-20 ${className}`.trim()}>
      <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Clinic Hours Card */}
          <div className="rounded-3xl border border-[#BEC9C8] bg-white p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <span
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                style={{
                  backgroundColor: 'var(--clinic-primary-soft)',
                  color: 'var(--clinic-primary)',
                }}
                aria-hidden="true"
              >
                <CalendarClock className="h-5 w-5" />
              </span>
              <div>
                <h2 className="dc-font-display text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                  {hoursHeading}
                </h2>
                <p className="text-[13px] text-[#3E4948]">{clinic.name}</p>
              </div>
            </div>

            {clinicHours.length > 0 ? (
              <dl className="mt-6 divide-y divide-[#EBEEEE]">
                {clinicHours.map((entry) => (
                  <div
                    key={entry.day}
                    className="flex flex-wrap items-center justify-between gap-2 py-3.5 text-[15px]"
                  >
                    <dt className="font-medium text-[#181C1C]">{entry.day}</dt>
                    <dd className="dc-font-mono text-[14px] font-medium text-[#3E4948]">
                      {entry.hours}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="mt-6 rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-4 text-[15px] text-[#3E4948]">
                Call clinic for current hours and available appointment slots.
              </p>
            )}
          </div>

          {/* Contact & Location Card */}
          <div className="flex flex-col justify-between gap-6 rounded-3xl border border-[#BEC9C8] bg-white p-6 sm:p-8">
            <div className="space-y-5">
              <div className="flex items-center gap-3">
                <span
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: 'var(--clinic-primary-soft)',
                    color: 'var(--clinic-primary)',
                  }}
                  aria-hidden="true"
                >
                  <MapPin className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="dc-font-display text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                    {contactHeading}
                  </h2>
                  <p className="text-[13px] text-[#3E4948]">Direct clinic communication</p>
                </div>
              </div>

              <div className="space-y-3.5 text-[15px] leading-[22px] text-[#3E4948]">
                {contactInfo.address ? (
                  <p className="flex items-start gap-3">
                    <MapPin
                      className="mt-0.5 h-4 w-4 shrink-0 text-[#6E7979]"
                      aria-hidden="true"
                    />
                    <span>{contactInfo.address}</span>
                  </p>
                ) : null}

                {contactInfo.phone ? (
                  <p className="flex items-center gap-3">
                    <Phone className="h-4 w-4 shrink-0 text-[#6E7979]" aria-hidden="true" />
                    <a
                      href={`tel:${contactInfo.phone}`}
                      className="dc-font-mono font-medium text-[#181C1C] underline-offset-4 hover:underline"
                    >
                      {contactInfo.phone}
                    </a>
                  </p>
                ) : null}

                {contactInfo.email ? (
                  <p className="flex items-center gap-3">
                    <Mail className="h-4 w-4 shrink-0 text-[#6E7979]" aria-hidden="true" />
                    <a
                      href={`mailto:${contactInfo.email}`}
                      className="break-all font-medium text-[#181C1C] underline-offset-4 hover:underline"
                    >
                      {contactInfo.email}
                    </a>
                  </p>
                ) : null}
              </div>

              <div className="flex items-start gap-2.5 rounded-2xl bg-[#F7FAF9] p-4 text-[13px] leading-5 text-[#3E4948]">
                <ShieldCheck
                  className="mt-0.5 h-4 w-4 shrink-0"
                  style={{ color: 'var(--clinic-primary)' }}
                  aria-hidden="true"
                />
                <span>
                  Patient intake and dental records are protected under Philippine RA 10173 Data
                  Privacy Act standards.
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <LandingPillButton to={signupPath} variant="primary" size="md">
                {ctaLabel}
              </LandingPillButton>
              <LandingPillButton to={loginPath} variant="secondary" size="md">
                Sign in
              </LandingPillButton>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}
