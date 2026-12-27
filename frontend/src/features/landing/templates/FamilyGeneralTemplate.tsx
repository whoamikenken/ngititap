import {
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileText,
  HeartHandshake,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Users,
} from 'lucide-react'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
import { LandingServiceCard } from '../components/LandingServiceCard'
import type { LandingFaqItem, LandingNavLink, LandingTemplateProps } from '../components/types'

const SERVICE_ICONS = [
  Stethoscope,
  Sparkles,
  ShieldCheck,
  HeartHandshake,
  ClipboardCheck,
  CalendarCheck2,
] as const

const FIRST_VISIT_STEPS = [
  {
    number: '01',
    title: 'Online registration & medical intake',
    description:
      'Complete your RA 10173 privacy consent, allergy history, and visit preferences calmly from home before you arrive.',
  },
  {
    number: '02',
    title: 'Low-stress exam & digital charting',
    description:
      'Your dentist walks through a gentle checkup and 5-surface digital tooth map so you can see every finding clearly.',
  },
  {
    number: '03',
    title: 'Clear treatment & cost walkthrough',
    description:
      'Review prioritized preventive options and written Philippine fee estimates before choosing what feels right for your family.',
  },
] as const

const WELCOME_VISIT_CHECKLIST = [
  'Comprehensive oral wellness check & gum screening',
  'Digital X-ray review & 5-surface tooth charting',
  'Gentle ultrasonic cleaning with comfort pacing',
  'Transparent upfront estimate with zero surprise fees',
] as const

export function FamilyGeneralTemplate({
  clinic,
  landing,
  monogram,
  signupPath,
  loginPath,
}: LandingTemplateProps) {
  const notationLabel = (clinic.default_tooth_notation || 'fdi').toUpperCase()
  const hasAbout = Boolean(landing.about_text?.trim())
  const primaryHours = landing.clinic_hours[0]
  const clinicAddress = landing.contact_info.address?.trim()
  const clinicPhone = landing.contact_info.phone?.trim()

  const navLinks: LandingNavLink[] = [
    { label: 'First visit', href: '#first-visit' },
    { label: 'Treatments', href: '#services' },
    ...(landing.show_doctors_section
      ? [{ label: 'Care team', href: '#team' }]
      : hasAbout
        ? [{ label: 'About', href: '#about' }]
        : []),
    { label: 'FAQ', href: '#faq' },
    { label: 'Hours', href: '#contact' },
  ]

  const trustPillars = [
    {
      metric: 'RA 10173',
      title: 'Privacy-protected',
      detail: 'Consent-sealed patient intake and encrypted clinical records.',
      icon: ShieldCheck,
    },
    {
      metric: 'RA 9484',
      title: '10-year chart continuity',
      detail: 'Long-term dental charts preserved cleanly for every family recall.',
      icon: FileText,
    },
    {
      metric: `${notationLabel} 5-Surface`,
      title: `Digital 5-surface ${notationLabel} charting`,
      detail: 'Tooth-by-tooth visual notes shared clearly at each visit.',
      icon: ClipboardCheck,
    },
    {
      metric: 'PHP Clear',
      title: 'Transparent Philippine pricing',
      detail: 'Written treatment plans and fees explained before care begins.',
      icon: HeartHandshake,
    },
  ] as const

  const patientVoices = [
    {
      id: 'voice-1',
      quote: `Our whole family visits ${clinic.name} together. Everything from the checkup to the written fee breakdown is explained calmly without any rush.`,
      author: 'Clarisse M.',
      context: 'Parent & regular family patient',
    },
    {
      id: 'voice-2',
      quote: `I used to feel tense before dental cleanings, but seeing my digital chart step by step made the visit reassuring and easy to understand.`,
      author: 'Miguel R.',
      context: 'Preventive hygiene patient',
    },
    {
      id: 'voice-3',
      quote: `Booking online and completing our consent forms ahead of time meant my parents barely waited at reception.`,
      author: 'Andrea T.',
      context: 'Multi-generation care visits',
    },
  ] as const

  const faqItems: LandingFaqItem[] = [
    {
      id: 'family-first-visit',
      question: `What happens during a first visit at ${clinic.name}?`,
      answer:
        'Your welcome visit starts with an unhurried review of your medical history and dental goals, followed by a gentle checkup, digital tooth charting, and a clear walkthrough of recommended preventive care and estimated fees.',
    },
    {
      id: 'family-ages',
      question: 'Can children, adults, and senior family members be seen at the same clinic?',
      answer:
        'Yes. Family and general dentistry is structured for every stage of life—from routine pediatric checkups and adult preventive cleanings to restorative care and senior denture or crown maintenance.',
    },
    {
      id: 'family-urgent',
      question: 'How do you handle sudden toothaches or urgent dental concerns?',
      answer:
        'We reserve dedicated daily buffer slots for urgent pain relief, chipped teeth, and swelling assessments. Register online or call the clinic directly so our front desk can prioritize the earliest opening.',
    },
    {
      id: 'family-privacy',
      question: 'How are my dental charts and personal records protected?',
      answer: `All clinical notes, allergies, and signed consents at ${clinic.name} follow Philippine RA 10173 Data Privacy Act safeguards and RA 9484 10-year record retention standards inside isolated clinic storage.`,
    },
  ]

  return (
    <div
      data-landing-template="family_general"
      className="dc-font-body min-h-screen overflow-x-clip bg-[#F7FAF9] text-[#181C1C]"
    >
      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Family & general dentistry"
        ctaLabel="Book an appointment"
        loginLabel="Sign in"
        monogramShape="rounded-full"
        phone={clinicPhone}
      />

      <main>
        {/* 7/5 Split Hero */}
        <section className="bg-[#F7FAF9] py-12 sm:py-16 lg:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-12 lg:items-center lg:gap-10">
              {/* Left 7 Columns */}
              <div className="min-w-0 space-y-6 lg:col-span-7">
                <div
                  className="inline-flex max-w-full items-center gap-2 rounded-full border px-3.5 py-1.5 text-[12px] font-medium leading-4 tracking-[0.2px] text-[#181C1C]"
                  style={{
                    backgroundColor: 'var(--clinic-primary-soft)',
                    borderColor: 'var(--clinic-primary-border)',
                  }}
                >
                  <ShieldCheck
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--clinic-primary)' }}
                    aria-hidden="true"
                  />
                  <span className="truncate">RA 10173 privacy-protected family care</span>
                </div>

                <h1 className="dc-font-display text-[32px] font-normal leading-[38px] tracking-[-0.25px] text-[#181C1C] md:text-[52px] md:leading-[58px] md:tracking-[-0.5px]">
                  {landing.hero_title || clinic.name}
                </h1>

                {landing.hero_subtitle ? (
                  <p className="max-w-2xl text-[16px] leading-[25px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                    {landing.hero_subtitle}
                  </p>
                ) : null}

                <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap sm:items-center">
                  <LandingPillButton
                    to={signupPath}
                    variant="primary"
                    size="lg"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                    className="w-full sm:w-auto"
                  >
                    Book an appointment
                  </LandingPillButton>
                  <LandingPillButton
                    href="#services"
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                  >
                    Explore treatments
                  </LandingPillButton>
                </div>

                <ul className="flex flex-wrap items-center gap-x-6 gap-y-2.5 pt-2 text-[14px] text-[#3E4948]">
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    <span>Gentle, unhurried visits</span>
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    <span>Upfront Philippine estimates</span>
                  </li>
                  <li className="inline-flex items-center gap-2">
                    <CheckCircle2
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    <span>Digital {notationLabel} records</span>
                  </li>
                </ul>
              </div>

              {/* Right 5 Columns — Stitch card-interactive-2 style New Patient Welcome Visit */}
              <div className="min-w-0 lg:col-span-5">
                <aside
                  aria-label="New patient welcome visit"
                  data-component-type="card"
                  data-component-variant="interactive-2"
                  className="rounded-[28px] border border-[#BEC9C8] bg-white p-6 shadow-[0_1px_2px_rgba(24,28,28,0.04)] sm:p-7"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium leading-4 text-[#181C1C]"
                      style={{ backgroundColor: 'var(--clinic-accent-soft)' }}
                    >
                      <Sparkles
                        className="h-3.5 w-3.5 shrink-0"
                        style={{ color: 'var(--clinic-primary)' }}
                        aria-hidden="true"
                      />
                      New patient welcome visit
                    </span>
                    <span className="dc-font-mono inline-flex items-center gap-1.5 rounded-full bg-[#F1F4F3] px-3 py-1 text-[12px] font-medium text-[#3E4948]">
                      <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                      60 mins
                    </span>
                  </div>

                  <div className="mt-4 space-y-1.5">
                    <h2 className="dc-font-display text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                      Exam, digital X-ray &amp; gentle cleaning
                    </h2>
                    <p className="text-[14px] leading-5 text-[#3E4948]">
                      Designed to help first-time patients feel comfortable and fully informed from
                      day one.
                    </p>
                  </div>

                  <ul className="mt-5 space-y-2.5 text-[14px] leading-5 text-[#181C1C]">
                    {WELCOME_VISIT_CHECKLIST.map((item) => (
                      <li key={item} className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0"
                          style={{ color: 'var(--clinic-primary)' }}
                          aria-hidden="true"
                        />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  {/* Interactive Tonal Summary Well */}
                  <div className="mt-5 space-y-2.5 rounded-2xl border border-[#BEC9C8] bg-[#F1F4F3] p-4 transition-colors duration-150 ease-out hover:bg-[#EBEEEE]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                      <span className="font-semibold text-[#181C1C]">Transparent upfront estimate</span>
                      <span className="dc-font-mono text-[#3E4948]">Discussed before care</span>
                    </div>

                    {primaryHours ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#DAE5E4] pt-2.5 text-[13px] text-[#3E4948]">
                        <span className="font-medium text-[#181C1C]">{primaryHours.day}</span>
                        <span className="dc-font-mono">{primaryHours.hours}</span>
                      </div>
                    ) : null}

                    {clinicAddress ? (
                      <p className="flex items-start gap-2 border-t border-[#DAE5E4] pt-2.5 text-[13px] leading-5 text-[#3E4948]">
                        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7979]" aria-hidden="true" />
                        <span>{clinicAddress}</span>
                      </p>
                    ) : null}
                  </div>

                  <div className="mt-5">
                    <LandingPillButton
                      to={signupPath}
                      variant="primary"
                      size="md"
                      trailingIcon={<ArrowRight className="h-4 w-4" />}
                      className="w-full"
                    >
                      Book your welcome visit
                    </LandingPillButton>
                  </div>
                </aside>
              </div>
            </div>
          </div>
        </section>

        {/* 4-Tile Clinical Trust Strip */}
        <section
          aria-label="Clinical trust and compliance standards"
          className="border-y border-[#BEC9C8]/70 bg-white py-10"
        >
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {trustPillars.map((pillar) => {
                const Icon = pillar.icon
                return (
                  <div
                    key={pillar.title}
                    className="flex min-w-0 flex-col gap-2.5 rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                        style={{
                          backgroundColor: 'var(--clinic-primary-soft)',
                          color: 'var(--clinic-primary)',
                        }}
                        aria-hidden="true"
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="dc-font-mono rounded-full bg-white px-2.5 py-0.5 text-[12px] font-medium text-[#3E4948]">
                        {pillar.metric}
                      </span>
                    </div>
                    <h2 className="text-[15px] font-semibold leading-5 text-[#181C1C]">
                      {pillar.title}
                    </h2>
                    <p className="text-[13px] leading-5 text-[#3E4948]">{pillar.detail}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Numbered 01-03 First Visit Step Band on surface-container-low */}
        <section id="first-visit" className="bg-[#F1F4F3] py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="max-w-2xl space-y-3">
              <p
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-primary)' }}
              >
                Patient journey · 01 to 03
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Your first visit, unhurried
              </h2>
              <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                Every step is designed for clarity and comfort so you always know what comes next.
              </p>
            </div>

            <ol className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
              {FIRST_VISIT_STEPS.map((step) => (
                <li
                  key={step.number}
                  className="flex flex-col justify-between gap-4 rounded-3xl border border-[#BEC9C8] bg-white p-6 shadow-[0_1px_2px_rgba(24,28,28,0.04)]"
                >
                  <div className="space-y-3">
                    <span
                      className="dc-font-mono inline-flex h-10 w-10 items-center justify-center rounded-2xl text-[14px] font-medium"
                      style={{
                        backgroundColor: 'var(--clinic-primary-soft)',
                        color: 'var(--clinic-primary)',
                      }}
                    >
                      {step.number}
                    </span>
                    <h3 className="text-[17px] font-semibold leading-6 text-[#181C1C] md:text-[18px]">
                      {step.title}
                    </h3>
                    <p className="text-[15px] leading-[22px] text-[#3E4948]">{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <LandingPillButton
                to={signupPath}
                variant="primary"
                size="md"
                trailingIcon={<ArrowRight className="h-4 w-4" />}
              >
                Start online registration
              </LandingPillButton>
              <LandingPillButton to={loginPath} variant="secondary" size="md">
                Returning patient sign in
              </LandingPillButton>
            </div>
          </div>
        </section>

        {/* 3-Column Elevated Dental Services Grid */}
        <section id="services" className="bg-[#F7FAF9] py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl space-y-3">
                <p
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Dental treatments
                </p>
                <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                  Comprehensive family care
                </h2>
                <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                  Preventive hygiene, gentle restorative care, and routine checkups tailored for
                  every age group.
                </p>
              </div>

              {landing.services.length > 0 ? (
                <span className="dc-font-mono inline-flex w-fit items-center rounded-full border border-[#BEC9C8] bg-white px-4 py-1.5 text-[13px] font-medium text-[#3E4948]">
                  {landing.services.length}{' '}
                  {landing.services.length === 1 ? 'treatment' : 'treatments'} available
                </span>
              ) : null}
            </div>

            {landing.services.length > 0 ? (
              <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
                {landing.services.map((service, idx) => {
                  const Icon = SERVICE_ICONS[idx % SERVICE_ICONS.length]
                  return (
                    <LandingServiceCard
                      key={`${service.name}-${idx}`}
                      service={service}
                      variant="elevated"
                      index={idx}
                      icon={<Icon className="h-5 w-5" />}
                    />
                  )
                })}
              </div>
            ) : (
              <div className="mt-10 rounded-3xl border border-[#BEC9C8] bg-white p-8 text-center sm:p-10">
                <div
                  className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl"
                  style={{
                    backgroundColor: 'var(--clinic-primary-soft)',
                    color: 'var(--clinic-primary)',
                  }}
                  aria-hidden="true"
                >
                  <Stethoscope className="h-6 w-6" />
                </div>
                <h3 className="dc-font-display mt-4 text-[22px] font-normal leading-[28px] text-[#181C1C]">
                  Personalized treatment menu on consultation
                </h3>
                <p className="mx-auto mt-2 max-w-xl text-[15px] leading-[22px] text-[#3E4948]">
                  {clinic.name} offers preventive checkups, gentle cleanings, and restorative family
                  care. Register online to request your tailored care plan and fee estimate.
                </p>
                <div className="mt-6 flex justify-center">
                  <LandingPillButton
                    to={signupPath}
                    variant="primary"
                    size="md"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Book an appointment
                  </LandingPillButton>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* About the Clinic */}
        {hasAbout ? (
          <section id="about" className="border-y border-[#BEC9C8]/70 bg-white py-16 lg:py-20">
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-12">
                <div className="order-2 lg:order-1 lg:col-span-5">
                  <div
                    className="rounded-3xl border p-6 sm:p-8"
                    style={{
                      backgroundColor: 'var(--clinic-primary-tint)',
                      borderColor: 'var(--clinic-primary-border)',
                    }}
                  >
                    <p
                      className="dc-font-mono text-[12px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--clinic-primary)' }}
                    >
                      Neighborhood care ethos
                    </p>
                    <h3 className="dc-font-display mt-2 text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                      Care built for every generation
                    </h3>
                    <ul className="mt-5 space-y-3 text-[14px] leading-5 text-[#181C1C]">
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0"
                          style={{ color: 'var(--clinic-primary)' }}
                          aria-hidden="true"
                        />
                        <span>Calm communication tailored for children, adults, and seniors</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0"
                          style={{ color: 'var(--clinic-primary)' }}
                          aria-hidden="true"
                        />
                        <span>Preventive focus that protects natural tooth structure</span>
                      </li>
                      <li className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="mt-0.5 h-4 w-4 shrink-0"
                          style={{ color: 'var(--clinic-primary)' }}
                          aria-hidden="true"
                        />
                        <span>Continuity across checkups with 10-year RA 9484 charting</span>
                      </li>
                    </ul>
                  </div>
                </div>

                <div className="order-1 space-y-4 lg:order-2 lg:col-span-7">
                  <p
                    className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                    style={{ color: 'var(--clinic-primary)' }}
                  >
                    Our clinic story
                  </p>
                  <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                    About {clinic.name}
                  </h2>
                  <p className="whitespace-pre-line text-[16px] leading-[26px] text-[#3E4948] md:text-[17px]">
                    {landing.about_text}
                  </p>
                  <div className="pt-2">
                    <LandingPillButton to={signupPath} variant="secondary" size="md">
                      Schedule a family visit
                    </LandingPillButton>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* Conditional Licensed Dental Care Team Spotlight */}
        {landing.show_doctors_section ? (
          <section id="team" className="bg-[#F1F4F3] py-16 lg:py-20">
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div className="rounded-[32px] border border-[#BEC9C8] bg-white p-6 sm:p-8 lg:p-10">
                <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
                  <div className="max-w-2xl space-y-3">
                    <p
                      className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--clinic-primary)' }}
                    >
                      Clinical team
                    </p>
                    <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                      Licensed dental care team
                    </h2>
                    <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                      At {clinic.name}, your care is delivered by PRC-licensed dentists and
                      preventive clinicians committed to unhurried explanations and long-term oral
                      health.
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3">
                    <LandingPillButton
                      to={signupPath}
                      variant="primary"
                      size="md"
                      trailingIcon={<ArrowRight className="h-4 w-4" />}
                    >
                      Register as a patient
                    </LandingPillButton>
                  </div>
                </div>

                <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
                  <div className="rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-5">
                    <span
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: 'var(--clinic-primary-soft)',
                        color: 'var(--clinic-primary)',
                      }}
                      aria-hidden="true"
                    >
                      <Stethoscope className="h-5 w-5" />
                    </span>
                    <h3 className="mt-4 text-[17px] font-semibold leading-6 text-[#181C1C]">
                      PRC-licensed dentists
                    </h3>
                    <p className="mt-1.5 text-[14px] leading-5 text-[#3E4948]">
                      Experienced general and family practitioners focused on conservative,
                      evidence-based treatment planning.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-5">
                    <span
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: 'var(--clinic-primary-soft)',
                        color: 'var(--clinic-primary)',
                      }}
                      aria-hidden="true"
                    >
                      <HeartHandshake className="h-5 w-5" />
                    </span>
                    <h3 className="mt-4 text-[17px] font-semibold leading-6 text-[#181C1C]">
                      Gentle preventive hygiene
                    </h3>
                    <p className="mt-1.5 text-[14px] leading-5 text-[#3E4948]">
                      Attentive chairside pacing and clear home-care guidance to keep routine visits
                      comfortable for anxious patients.
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-5">
                    <span
                      className="inline-flex h-10 w-10 items-center justify-center rounded-xl"
                      style={{
                        backgroundColor: 'var(--clinic-primary-soft)',
                        color: 'var(--clinic-primary)',
                      }}
                      aria-hidden="true"
                    >
                      <Users className="h-5 w-5" />
                    </span>
                    <h3 className="mt-4 text-[17px] font-semibold leading-6 text-[#181C1C]">
                      Continuity of family care
                    </h3>
                    <p className="mt-1.5 text-[14px] leading-5 text-[#3E4948]">
                      Unified digital notes, allergy alerts, and recall scheduling keep your
                      family&apos;s dental history seamless across visits.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* Patient Voices */}
        <section aria-label="Patient feedback" className="bg-[#F7FAF9] py-16">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="max-w-2xl space-y-2">
              <p
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-primary)' }}
              >
                Patient experiences
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Reassuring visits, shared by families
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-3">
              {patientVoices.map((voice) => (
                <figure
                  key={voice.id}
                  className="flex flex-col justify-between gap-5 rounded-3xl border border-[#BEC9C8] bg-white p-6"
                >
                  <blockquote className="text-[15px] leading-[22px] text-[#3E4948]">
                    &ldquo;{voice.quote}&rdquo;
                  </blockquote>
                  <figcaption className="border-t border-[#EBEEEE] pt-4">
                    <p className="text-[14px] font-semibold text-[#181C1C]">{voice.author}</p>
                    <p className="text-[12px] text-[#3E4948]">{voice.context}</p>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* Family Care FAQ Accordion */}
        <section id="faq" className="border-t border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
              <div className="space-y-4 lg:col-span-4">
                <p
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Family care FAQ
                </p>
                <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                  Common questions
                </h2>
                <p className="text-[15px] leading-[22px] text-[#3E4948]">
                  Clear answers before you book. Prefer to speak with our clinic coordinator?
                </p>
                {clinicPhone ? (
                  <a
                    href={`tel:${clinicPhone}`}
                    className="dc-font-mono inline-flex min-h-[44px] items-center gap-2 rounded-full border border-[#BEC9C8] bg-white px-4 py-2 text-[14px] font-medium text-[#181C1C] transition-colors duration-150 hover:bg-[#EBEEEE]"
                  >
                    <Phone className="h-4 w-4 text-[#3E4948]" aria-hidden="true" />
                    <span>{clinicPhone}</span>
                  </a>
                ) : null}
              </div>

              <div className="lg:col-span-8">
                <LandingAccordionGroup items={faqItems} groupName="family-faq" />
              </div>
            </div>
          </div>
        </section>

        {/* Hours & Contact */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          ctaLabel="Book an appointment"
          className="bg-[#F7FAF9]"
        />

        {/* Calm Closing CTA Banner */}
        <section className="bg-[#F7FAF9] pb-16 lg:pb-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div
              className="rounded-[32px] px-6 py-10 text-white sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-8 lg:px-12"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              <div className="max-w-2xl space-y-2.5">
                <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-white md:text-[32px] md:leading-[38px]">
                  Ready for calm, clear dental care?
                </h2>
                <p className="text-[15px] leading-[22px] text-white/90 md:text-[17px] md:leading-[26px]">
                  Register online with {clinic.name} to choose a convenient appointment time and
                  complete your privacy-protected intake in minutes.
                </p>
              </div>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row lg:mt-0 lg:shrink-0">
                <LandingPillButton
                  to={signupPath}
                  variant="inverse"
                  size="lg"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                  className="w-full sm:w-auto"
                >
                  Book your visit
                </LandingPillButton>
              </div>
            </div>
          </div>
        </section>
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
        ctaLabel="Book appointment"
        phone={clinicPhone}
      />
    </div>
  )
}

export default FamilyGeneralTemplate
