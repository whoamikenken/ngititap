import {
  CalendarClock,
  CheckCircle2,
  Clock,
  MapPin,
  Phone,
  ShieldCheck,
  Stethoscope,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import type { AllowedClinicTemplate } from '../../../types/api'
import type { LandingTemplateProps } from '../components/types'

const CURRENT_YEAR = new Date().getFullYear()

export interface ClassicLandingTemplateProps extends LandingTemplateProps {
  templateKey?: AllowedClinicTemplate
}

export function ClassicLandingTemplate({
  clinic,
  landing,
  signupPath,
  loginPath,
  templateKey = 'classic',
}: ClassicLandingTemplateProps) {
  return (
    <div data-landing-template={templateKey} className="min-h-screen bg-slate-50 text-slate-900">
      {/* Zone 1 Header */}
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <img
              src={clinic.logo_url || '/landing-assets/family/logo.webp'}
              alt={`${clinic.name} logo`}
              width={40}
              height={40}
              loading="eager"
              decoding="async"
              className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 object-cover shadow-sm"
            />
            <div>
              <p className="text-base font-bold leading-tight text-slate-900">{clinic.name}</p>
              <p className="text-xs text-slate-500">Powered by NgitiTap</p>
            </div>
          </div>

          <nav aria-label="Clinic navigation" className="flex items-center gap-3">
            <Link
              to={loginPath}
              className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              Staff / Patient Sign In
            </Link>
            <Link
              to={signupPath}
              className="rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              New Patient Signup
            </Link>
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <main>
        <section
          className="relative overflow-hidden py-16 text-white sm:py-24"
          style={{
            background:
              'linear-gradient(135deg, var(--clinic-primary) 0%, color-mix(in srgb, var(--clinic-primary) 75%, #0f172a) 100%)',
          }}
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <div className="max-w-3xl space-y-6">
              <span
                className="inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-semibold uppercase tracking-wide text-slate-950"
                style={{ backgroundColor: 'var(--clinic-accent)' }}
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                RA 10173 Privacy-Protected Clinic
              </span>

              <h1 className="text-3xl font-extrabold tracking-tight sm:text-5xl">
                {landing.hero_title}
              </h1>

              <p className="text-base leading-relaxed text-white/90 sm:text-lg">
                {landing.hero_subtitle}
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                <Link
                  to={signupPath}
                  className="inline-flex items-center justify-center rounded-xl bg-white px-6 py-3.5 text-sm font-bold shadow-md transition hover:bg-slate-100"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Create Patient Account
                </Link>
                <a
                  href="#services"
                  className="inline-flex items-center justify-center rounded-xl border border-white/40 px-5 py-3.5 text-sm font-semibold text-white hover:bg-white/10"
                >
                  View Dental Services
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* About Section */}
        {landing.about_text && (
          <section className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
              <h2 className="text-lg font-bold text-slate-900">About {clinic.name}</h2>
              <p className="mt-3 leading-relaxed text-slate-600">{landing.about_text}</p>
            </div>
          </section>
        )}

        {/* Services Section */}
        {landing.services.length > 0 && (
          <section id="services" className="mx-auto max-w-6xl px-4 py-10 sm:px-6">
            <div className="mb-8 flex items-end justify-between">
              <div>
                <p
                  className="text-xs font-bold uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Treatments
                </p>
                <h2 className="mt-1 text-2xl font-bold text-slate-900">Dental Services</h2>
              </div>
            </div>

            <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {landing.services.map((service) => (
                <article
                  key={service.name}
                  className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
                >
                  <div>
                    <div
                      className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl text-white"
                      style={{ backgroundColor: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                    </div>
                    <h3 className="text-base font-bold text-slate-900">{service.name}</h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {service.description}
                    </p>
                  </div>
                  {service.duration_minutes ? (
                    <div className="mt-4 flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Approx. {service.duration_minutes} mins</span>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          </section>
        )}

        {/* Optional Doctors Section */}
        {landing.show_doctors_section && (
          <section className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
            <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 sm:flex-row sm:items-center sm:p-8">
              <div className="flex items-start gap-4">
                <div
                  className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white"
                  style={{ backgroundColor: 'var(--clinic-primary)' }}
                  aria-hidden="true"
                >
                  <Stethoscope className="h-6 w-6" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Licensed Dental Care Team</h2>
                  <p className="mt-1 text-sm text-slate-600">
                    PRC-licensed dentists practicing with digital FDI charting and 10-year RA 9484
                    clinical record continuity.
                  </p>
                </div>
              </div>
              <Link
                to={signupPath}
                className="shrink-0 rounded-lg px-4 py-2.5 text-sm font-semibold text-white"
                style={{ backgroundColor: 'var(--clinic-primary)' }}
              >
                Register as Patient
              </Link>
            </div>
          </section>
        )}

        {/* Clinic Hours & Contact */}
        <section id="contact" className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex items-center gap-2 text-slate-900">
                <CalendarClock
                  className="h-5 w-5"
                  style={{ color: 'var(--clinic-primary)' }}
                  aria-hidden="true"
                />
                <h2 className="text-lg font-bold">Clinic Hours</h2>
              </div>
              <dl className="mt-4 divide-y divide-slate-100">
                {landing.clinic_hours.map((entry) => (
                  <div key={entry.day} className="flex items-center justify-between py-3 text-sm">
                    <dt className="font-medium text-slate-700">{entry.day}</dt>
                    <dd className="dc-font-mono text-slate-600">{entry.hours}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-xs">
              <div className="flex items-center gap-2 text-slate-900">
                <MapPin
                  className="h-5 w-5"
                  style={{ color: 'var(--clinic-primary)' }}
                  aria-hidden="true"
                />
                <h2 className="text-lg font-bold">Contact &amp; Location</h2>
              </div>
              <div className="mt-4 space-y-3 text-sm text-slate-600">
                {landing.contact_info.address && (
                  <p className="flex items-start gap-2.5">
                    <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>{landing.contact_info.address}</span>
                  </p>
                )}
                {landing.contact_info.phone && (
                  <p className="flex items-center gap-2.5">
                    <Phone className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <a
                      href={`tel:${landing.contact_info.phone}`}
                      className="dc-font-mono font-medium text-slate-900 hover:underline"
                    >
                      {landing.contact_info.phone}
                    </a>
                  </p>
                )}
                {landing.contact_info.email && (
                  <p className="text-slate-600">
                    Email:{' '}
                    <a
                      href={`mailto:${landing.contact_info.email}`}
                      className="font-medium text-slate-900 hover:underline"
                    >
                      {landing.contact_info.email}
                    </a>
                  </p>
                )}
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 bg-white py-6 text-center text-xs text-slate-500">
        © {CURRENT_YEAR} {clinic.name} · Secured by NgitiTap Multi-Tenant Dental Cloud
      </footer>
    </div>
  )
}

export default ClassicLandingTemplate
