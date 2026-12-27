import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  MapPin,
  Quote,
  ScanFace,
  ShieldCheck,
  Sparkles,
} from 'lucide-react'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
import { LandingServiceCard } from '../components/LandingServiceCard'
import type { LandingFaqItem, LandingNavLink, LandingTemplateProps } from '../components/types'

interface JourneyStage {
  step: string
  title: string
  description: string
}

const SMILE_JOURNEY_STAGES: readonly JourneyStage[] = [
  {
    step: '01',
    title: 'Digital Scan & Shade Mapping',
    description:
      'Intraoral scanning, calibrated studio photography, and facial proportion mapping without messy traditional impressions.',
  },
  {
    step: '02',
    title: 'Trial Smile Preview',
    description:
      'Preview a reversible mock-up of your balanced tooth shape and shade so you can approve every detail before treatment begins.',
  },
  {
    step: '03',
    title: 'Precision Artistry',
    description:
      'Conservative enamel preparation and custom-layered ceramic bonding performed under magnification for natural light translucency.',
  },
  {
    step: '04',
    title: 'Lasting Care',
    description:
      'Bite refinement, protective maintenance guidance, and private digital records preserved under RA 9484 clinical standards.',
  },
]

const STUDIO_METRICS = [
  { value: '0.3–0.5 mm', label: 'Minimal-prep veneer profile' },
  { value: '16-Shade', label: 'Calibrated natural translucency' },
  { value: '100%', label: 'Trial mock-up before bonding' },
] as const

const STUDIO_CALIBRATION_TAGS = [
  'Shade matching',
  'Minimal-prep veneers',
  'Preview mock-up',
] as const

export function CosmeticAestheticTemplate({
  clinic,
  landing,
  monogram,
  signupPath,
  loginPath,
}: LandingTemplateProps) {
  const hasAbout = Boolean(landing.about_text?.trim())
  const hasServices = landing.services.length > 0
  const notationLabel = (clinic.default_tooth_notation || 'fdi').toUpperCase()
  const primaryHours = landing.clinic_hours[0] ?? null

  const navLinks: LandingNavLink[] = [
    ...(hasServices ? [{ label: 'Treatments', href: '#services' }] : []),
    { label: 'Smile journey', href: '#journey' },
    ...(hasAbout ? [{ label: 'Philosophy', href: '#about' }] : []),
    ...(landing.show_doctors_section ? [{ label: 'Specialists', href: '#team' }] : []),
    { label: 'FAQ', href: '#faq' },
    { label: 'Hours & studio', href: '#contact' },
  ]

  const faqItems: LandingFaqItem[] = [
    {
      id: 'cosmetic-dsd',
      question: 'Can I preview my smile design before any tooth preparation?',
      answer: `Yes. Every aesthetic plan at ${clinic.name} begins with digital photography, shade calibration, and a conservative trial smile preview so you can evaluate proportion and comfort before committing to final restorations.`,
    },
    {
      id: 'cosmetic-enamel',
      question: 'Are porcelain veneers and whitening safe for natural enamel?',
      answer:
        'We prioritize minimally invasive dentistry—preserving healthy tooth structure with ultra-thin ceramic designs and sensitivity-managed whitening protocols tailored to your enamel thickness.',
    },
    {
      id: 'cosmetic-timeline',
      question: 'How many studio visits does a smile transformation usually take?',
      answer:
        'Whitening and contouring can often be completed in a single focused visit, while custom porcelain veneers typically span two to three calm appointments from digital scan to final bonding.',
    },
    {
      id: 'cosmetic-privacy',
      question: 'How are treatment estimates and clinical photographs handled?',
      answer: `You receive a clear, itemized written plan before any procedure begins. All dental records and clinical photography at ${clinic.name} are securely stored under Philippine RA 10173 Data Privacy standards.`,
    },
  ]

  const clientImpressions = [
    {
      id: 'impression-1',
      quote: `The digital mock-up took all the guesswork out of veneers. Everything at ${clinic.name} felt quiet, unhurried, and completely tailored to my natural features.`,
      author: 'Porcelain veneer & smile design client',
    },
    {
      id: 'impression-2',
      quote:
        'Every shade option and cost breakdown was walked through calmly before we started. The whitening result looked effortlessly bright without sensitivity.',
      author: 'In-office brightening & contouring client',
    },
  ]

  return (
    <div
      data-landing-template="cosmetic_aesthetic"
      className="min-h-screen bg-[#F7FAF9] text-[#181C1C]"
    >
      {/* Subtle top clinic-accent hairline bar above header */}
      <div
        className="h-1 w-full"
        style={{ backgroundColor: 'var(--clinic-accent)' }}
        aria-hidden="true"
      />

      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Aesthetic & cosmetic dentistry"
        ctaLabel="Request Smile Consultation"
        loginLabel="Sign in"
        monogramShape="rounded-full"
        phone={landing.contact_info.phone}
      />

      <main>
        {/* Editorial Split Hero */}
        <section className="py-12 sm:py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="min-w-0 space-y-6 lg:col-span-7">
                <div className="inline-flex items-center gap-3">
                  <span
                    className="h-px w-8 shrink-0"
                    style={{ backgroundColor: 'var(--clinic-accent)' }}
                    aria-hidden="true"
                  />
                  <span className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-[#3E4948]">
                    Aesthetic &amp; restorative studio
                  </span>
                </div>

                <h1 className="dc-font-display text-[32px] font-normal leading-[38px] tracking-[-0.25px] text-[#181C1C] md:text-[52px] md:leading-[58px] md:tracking-[-0.5px]">
                  {landing.hero_title || clinic.name}
                </h1>

                {landing.hero_subtitle ? (
                  <p className="max-w-xl text-[16px] leading-[26px] text-[#3E4948] md:text-[17px]">
                    {landing.hero_subtitle}
                  </p>
                ) : null}

                <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:flex-wrap sm:items-center">
                  <LandingPillButton
                    to={signupPath}
                    variant="primary"
                    size="lg"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                    className="w-full sm:w-auto"
                  >
                    Request Smile Consultation
                  </LandingPillButton>

                  <LandingPillButton
                    href={hasServices ? '#services' : '#journey'}
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                  >
                    View Signature Treatments
                  </LandingPillButton>
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-[#BEC9C8]/80 pt-6 text-[13px] font-medium text-[#3E4948]">
                  <span className="inline-flex items-center gap-2">
                    <Sparkles
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    Minimally invasive artistry
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <ShieldCheck
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    RA 10173 private studio records
                  </span>
                  <span className="dc-font-mono text-[12px] text-[#3E4948]">
                    {notationLabel} digital charting
                  </span>
                </div>
              </div>

              {/* Dark Tonal Digital Smile Design Studio Preview Card */}
              <div className="min-w-0 lg:col-span-5">
                <div
                  className="relative overflow-hidden rounded-[32px] border p-6 text-[#EEF1F0] shadow-[0_12px_32px_rgba(24,28,28,0.12)] sm:p-8"
                  style={{
                    background:
                      'linear-gradient(155deg, var(--clinic-primary) 0%, var(--clinic-primary-deep) 100%)',
                    borderColor: 'color-mix(in srgb, var(--clinic-accent) 45%, transparent)',
                  }}
                >
                  {/* Subtle decorative geometric arc */}
                  <svg
                    className="pointer-events-none absolute -right-10 -top-10 h-44 w-44 opacity-15"
                    viewBox="0 0 180 180"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle
                      cx="90"
                      cy="90"
                      r="78"
                      stroke="currentColor"
                      strokeWidth="1"
                      strokeDasharray="4 6"
                    />
                    <circle cx="90" cy="90" r="52" stroke="currentColor" strokeWidth="1" />
                  </svg>

                  <div className="relative space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="dc-font-mono inline-flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.16em] text-white/90">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: 'var(--clinic-accent)' }}
                          aria-hidden="true"
                        />
                        Digital Smile Design Studio
                      </span>
                      <span className="dc-font-mono inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-[11px] font-medium text-white">
                        <ScanFace className="h-3.5 w-3.5" aria-hidden="true" />
                        3D Mock-up
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h2 className="dc-font-display text-[22px] font-normal leading-[28px] text-white md:text-[24px] md:leading-[30px]">
                        Preview proportion &amp; shade before any preparation
                      </h2>
                      <p className="text-[14px] leading-[21px] text-white/80">
                        Each treatment is calibrated to lip dynamics, natural enamel translucency,
                        and facial symmetry.
                      </p>
                    </div>

                    {/* Monospace Studio Preview Metrics */}
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-1 xl:grid-cols-3">
                      {STUDIO_METRICS.map((metric) => (
                        <div
                          key={metric.label}
                          className="rounded-2xl border border-white/15 bg-white/[0.07] p-3.5"
                        >
                          <p className="dc-font-mono text-[15px] font-semibold text-white">
                            {metric.value}
                          </p>
                          <p className="mt-1 text-[12px] leading-4 text-white/80">{metric.label}</p>
                        </div>
                      ))}
                    </div>

                    {/* Calibration Focus Pills */}
                    <div className="flex flex-wrap gap-2">
                      {STUDIO_CALIBRATION_TAGS.map((tag) => (
                        <span
                          key={tag}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/[0.08] px-3 py-1 text-[12px] font-medium text-white"
                        >
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: 'var(--clinic-accent)' }}
                            aria-hidden="true"
                          />
                          {tag}
                        </span>
                      ))}
                    </div>

                    {(landing.contact_info.address || primaryHours) && (
                      <div className="space-y-2 border-t border-white/15 pt-4 text-[13px] text-white/85">
                        {primaryHours ? (
                          <p className="flex flex-wrap items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-2 text-white/80">
                              <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              {primaryHours.day}
                            </span>
                            <span className="dc-font-mono text-[12px] font-medium text-white">
                              {primaryHours.hours}
                            </span>
                          </p>
                        ) : null}
                        {landing.contact_info.address ? (
                          <p className="flex items-start gap-2 text-white/80">
                            <MapPin
                              className="mt-0.5 h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="break-words">{landing.contact_info.address}</span>
                          </p>
                        ) : null}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Editorial Split Aesthetic Philosophy */}
        {hasAbout ? (
          <section
            id="about"
            className="border-y border-[#BEC9C8]/70 bg-white py-16 lg:py-24"
          >
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:gap-12">
                <div className="lg:col-span-5">
                  <div
                    className="space-y-3 border-l-2 pl-5 sm:pl-6"
                    style={{ borderColor: 'var(--clinic-accent)' }}
                  >
                    <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-[#3E4948]">
                      Aesthetic philosophy
                    </p>
                    <blockquote className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                      &ldquo;Natural proportion, balanced translucency, never overdone.&rdquo;
                    </blockquote>
                    <p className="text-[14px] leading-5 text-[#3E4948]">
                      Thoughtful restorative restraint at {clinic.name}.
                    </p>
                  </div>
                </div>

                <div className="space-y-8 lg:col-span-7">
                  <p className="text-[16px] leading-[27px] text-[#3E4948] md:text-[17px]">
                    {landing.about_text}
                  </p>

                  <div className="grid grid-cols-1 gap-4 border-t border-[#EBEEEE] pt-6 sm:grid-cols-3">
                    <div className="space-y-1">
                      <p className="dc-font-mono text-[12px] font-medium text-[#3E4948]">01</p>
                      <p className="text-[15px] font-semibold text-[#181C1C]">
                        Custom shade matching
                      </p>
                      <p className="text-[13px] leading-5 text-[#3E4948]">
                        Natural warmth matched to skin tone and lighting.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="dc-font-mono text-[12px] font-medium text-[#3E4948]">02</p>
                      <p className="text-[15px] font-semibold text-[#181C1C]">
                        Conservative enamel prep
                      </p>
                      <p className="text-[13px] leading-5 text-[#3E4948]">
                        Preserving healthy tooth structure for long-term vitality.
                      </p>
                    </div>
                    <div className="space-y-1">
                      <p className="dc-font-mono text-[12px] font-medium text-[#3E4948]">03</p>
                      <p className="text-[15px] font-semibold text-[#181C1C]">
                        Transparent planning
                      </p>
                      <p className="text-[13px] leading-5 text-[#3E4948]">
                        Clear timelines and itemized estimates before you begin.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* 2-Column Numbered Signature Aesthetic Treatments */}
        {hasServices ? (
          <section id="services" className="bg-[#F7FAF9] py-16 lg:py-24">
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                <div className="space-y-2">
                  <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-[#3E4948]">
                    Signature menu
                  </p>
                  <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                    Signature Aesthetic Treatments
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className="dc-font-mono inline-flex items-center rounded-full border border-[#BEC9C8] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#181C1C]"
                  >
                    {String(landing.services.length).padStart(2, '0')} curated treatments
                  </span>
                </div>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
                {landing.services.map((service, index) => (
                  <LandingServiceCard
                    key={`${service.name}-${index}`}
                    service={service}
                    variant="action"
                    index={index}
                    ctaLabel="Request consultation"
                    ctaTo={signupPath}
                    className="p-7 shadow-[0_1px_3px_rgba(24,28,28,0.05)] transition-colors duration-150 hover:border-[var(--clinic-primary-border)] sm:p-8"
                  />
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* 4-Stage Smile Transformation Journey */}
        <section
          id="journey"
          className="border-y border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-24"
        >
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="max-w-2xl space-y-3">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-[#3E4948]">
                Bespoke clinical process
              </p>
              <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                Smile Transformation Journey
              </h2>
              <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[16px]">
                Every aesthetic plan moves at a calm, predictable cadence—from initial digital
                imaging to lasting enamel care.
              </p>
            </div>

            <ol className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {SMILE_JOURNEY_STAGES.map((stage) => (
                <li
                  key={stage.step}
                  className="flex flex-col justify-between gap-4 rounded-3xl border border-[#BEC9C8] bg-white p-6"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="dc-font-mono text-[13px] font-semibold tracking-wider"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        {stage.step}
                      </span>
                      <span
                        className="h-0.5 w-10 rounded-full"
                        style={{ backgroundColor: 'var(--clinic-accent)' }}
                        aria-hidden="true"
                      />
                    </div>
                    <h3 className="dc-font-display text-[20px] font-normal leading-[26px] text-[#181C1C]">
                      {stage.title}
                    </h3>
                    <p className="text-[15px] leading-[22px] text-[#3E4948]">
                      {stage.description}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-[#BEC9C8] bg-white p-6 sm:px-8">
              <div className="space-y-1">
                <p className="text-[16px] font-semibold text-[#181C1C]">
                  Begin with a calm digital consultation
                </p>
                <p className="text-[14px] text-[#3E4948]">
                  Complete private patient intake online and reserve your preferred studio slot.
                </p>
              </div>
              <LandingPillButton
                to={signupPath}
                variant="primary"
                size="md"
                trailingIcon={<ArrowRight className="h-4 w-4" />}
              >
                Request Smile Consultation
              </LandingPillButton>
            </div>
          </div>
        </section>

        {/* Conditional Full-Bleed Dark-Tonal Aesthetic Specialists Band */}
        {landing.show_doctors_section ? (
          <section
            id="team"
            className="py-16 text-[#EEF1F0] lg:py-24"
            style={{
              background:
                'linear-gradient(145deg, var(--clinic-primary) 0%, var(--clinic-primary-deep) 100%)',
            }}
          >
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
                <div className="space-y-5 lg:col-span-7">
                  <div className="inline-flex items-center gap-3">
                    <span
                      className="h-px w-8 shrink-0"
                      style={{ backgroundColor: 'var(--clinic-accent)' }}
                      aria-hidden="true"
                    />
                    <span className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-white/90">
                      Aesthetic Specialists
                    </span>
                  </div>

                  <h2 className="dc-font-display text-[28px] font-normal leading-[34px] text-white md:text-[40px] md:leading-[46px]">
                    PRC-licensed clinicians dedicated to natural aesthetic balance
                  </h2>

                  <p className="max-w-2xl text-[16px] leading-[26px] text-white/85">
                    At {clinic.name}, every consultation is led by licensed restorative and cosmetic
                    dentists who pair calibrated photography with conservative clinical techniques
                    and strict sterilization protocols.
                  </p>

                  <div className="pt-2">
                    <LandingPillButton
                      to={signupPath}
                      variant="inverse"
                      size="lg"
                      trailingIcon={<ArrowRight className="h-4 w-4" />}
                    >
                      Schedule private consultation
                    </LandingPillButton>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="space-y-4 rounded-3xl border border-white/15 bg-white/[0.07] p-6 sm:p-7">
                    <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-white/90">
                      Studio standards
                    </p>
                    <ul className="space-y-3.5 text-[15px] leading-[22px] text-white/90">
                      <li className="flex items-start gap-3">
                        <CheckCircle2
                          className="mt-0.5 h-5 w-5 shrink-0 text-white"
                          aria-hidden="true"
                        />
                        <span>
                          One-on-one digital shade analysis and photographic treatment review
                        </span>
                      </li>
                      <li className="flex items-start gap-3">
                        <CheckCircle2
                          className="mt-0.5 h-5 w-5 shrink-0 text-white"
                          aria-hidden="true"
                        />
                        <span>
                          Minimally invasive ceramic veneers, bonding, and enamel-safe whitening
                        </span>
                      </li>
                      <li className="flex items-start gap-3">
                        <CheckCircle2
                          className="mt-0.5 h-5 w-5 shrink-0 text-white"
                          aria-hidden="true"
                        />
                        <span>
                          Private clinical records and signed consent protected under RA 10173
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* Editorial Client Impressions */}
        <section className="bg-[#F7FAF9] py-16">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="space-y-2">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-[#3E4948]">
                Client impressions
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Quiet confidence from consultation to reveal
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-2">
              {clientImpressions.map((item) => (
                <figure
                  key={item.id}
                  className="flex flex-col justify-between gap-5 rounded-3xl border border-[#BEC9C8] bg-white p-7 sm:p-8"
                >
                  <Quote
                    className="h-6 w-6"
                    style={{ color: 'var(--clinic-accent)' }}
                    aria-hidden="true"
                  />
                  <blockquote className="text-[16px] leading-[26px] text-[#181C1C]">
                    &ldquo;{item.quote}&rdquo;
                  </blockquote>
                  <figcaption className="text-[13px] font-medium text-[#3E4948]">
                    {item.author}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* Cosmetic Studio FAQ */}
        <section
          id="faq"
          className="border-t border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-24"
        >
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <div className="mb-8 space-y-2 text-center">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] text-[#3E4948]">
                Cosmetic studio FAQ
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Consultation questions
              </h2>
            </div>

            <LandingAccordionGroup groupName="cosmetic-faq" items={faqItems} />
          </div>
        </section>

        {/* Hours & Private Studio Contact */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          hoursHeading="Studio hours"
          contactHeading="Private studio contact"
          ctaLabel="Request Smile Consultation"
          className="bg-[#F7FAF9]"
        />
      </main>

      <LandingFooter
        clinic={clinic}
        monogram={monogram}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        contactInfo={landing.contact_info}
        hasMobileStickyCta
      />

      <LandingMobileStickyCta
        signupPath={signupPath}
        ctaLabel="Request consultation"
        callLabel="Call"
        phone={landing.contact_info.phone}
      />
    </div>
  )
}

export default CosmeticAestheticTemplate
