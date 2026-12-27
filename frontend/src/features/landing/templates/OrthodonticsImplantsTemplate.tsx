import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Compass,
  CreditCard,
  Layers,
  MapPin,
  Phone,
  ScanLine,
  ShieldCheck,
  SlidersHorizontal,
  Stethoscope,
} from 'lucide-react'
import { useState } from 'react'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
import { LandingServiceCard } from '../components/LandingServiceCard'
import type { LandingFaqItem, LandingNavLink, LandingTemplateProps } from '../components/types'

type PlanCategory = 'all' | 'orthodontics' | 'implants'

interface TreatmentPlanItem {
  id: string
  category: Exclude<PlanCategory, 'all'>
  categoryLabel: string
  title: string
  summary: string
  timeline: string
  cadence: string
  installmentStructure: string
  highlights: readonly string[]
  featured?: boolean
}

const PLAN_FILTERS: ReadonlyArray<{ id: PlanCategory; label: string }> = [
  { id: 'all', label: 'All Plans' },
  { id: 'orthodontics', label: 'Orthodontics' },
  { id: 'implants', label: 'Implants' },
]

const TREATMENT_PLANS: readonly TreatmentPlanItem[] = [
  {
    id: 'conventional-ceramic-braces',
    category: 'orthodontics',
    categoryLabel: 'Orthodontics',
    title: 'Conventional & Ceramic Braces',
    summary:
      'Precision bracket-and-wire alignment for mild to complex bite correction with predictable monthly adjustment tracking.',
    timeline: '18–24 mos',
    cadence: '4–6 wk adjustments',
    installmentStructure: 'Initial downpayment + monthly adjustment installments',
    highlights: [
      'Full bite & crowding diagnostic records before placement',
      'Scheduled adjustment recalls logged directly to your chart',
      'Retainer transition roadmap reviewed before debonding',
    ],
    featured: true,
  },
  {
    id: 'clear-aligner-program',
    category: 'orthodontics',
    categoryLabel: 'Orthodontics',
    title: 'Clear Aligner Program',
    summary:
      'Removable, low-profile sequential aligners planned digitally for adults and teens seeking discreet orthodontic movement.',
    timeline: '9–18 mos',
    cadence: '6–8 wk check-ins',
    installmentStructure: 'Phased aligner trays · Flexible monthly terms',
    highlights: [
      '3D digital scan & staged tooth-movement preview',
      'Removable trays for comfortable eating and brushing',
      'Progress milestone checkpoints & refinement review',
    ],
  },
  {
    id: 'dental-implants-crowns',
    category: 'implants',
    categoryLabel: 'Implants',
    title: 'Dental Implants & Crowns',
    summary:
      'Long-term replacement for missing teeth using biocompatible titanium fixtures paired with custom shade-matched crowns.',
    timeline: '3–6 mos',
    cadence: '2-stage phased visits',
    installmentStructure: 'Milestone billing split across surgical & crown phases',
    highlights: [
      'CBCT / imaging evaluation & bone-support planning',
      'Dedicated osseointegration healing checks',
      'Custom prosthetic crown calibrated to your natural bite',
    ],
  },
]

const CLINICAL_METRICS = [
  {
    value: '3D Scan',
    label: '3D Digital Scan',
    detail: 'Intraoral & bite mapping',
    icon: ScanLine,
  },
  {
    value: 'Monthly',
    label: 'Flexible Monthly Installments',
    detail: 'Clear phased payment terms',
    icon: CreditCard,
  },
  {
    value: '4–6 Wks',
    label: 'Dedicated Adjustment Tracking',
    detail: 'Structured recall reminders',
    icon: CalendarClock,
  },
  {
    value: '10-Yr',
    label: '10-Year Record Continuity',
    detail: 'RA 9484 clinical archive',
    icon: ShieldCheck,
  },
] as const

const MILESTONE_PHASES = [
  {
    phase: '01',
    title: 'Consultation & Scan',
    duration: 'Visit 1 · 45–60 mins',
    description:
      'Comprehensive bite examination, 3D digital scan or imaging review, and baseline charting to map exact movement or implant needs.',
  },
  {
    phase: '02',
    title: 'Custom Plan',
    duration: 'Written walkthrough',
    description:
      'Review projected timelines, appliance or implant options, and a transparent phased fee and monthly installment schedule.',
  },
  {
    phase: '03',
    title: 'Active Adjustments',
    duration: 'Tracked cadence',
    description:
      'Precision placement followed by structured adjustment visits or healing checks logged chronologically in your patient record.',
  },
  {
    phase: '04',
    title: 'Retention & Recall',
    duration: 'Long-term stability',
    description:
      'Custom retainers, bite stabilization, and periodic maintenance reviews backed by 10-year RA 9484 clinical record continuity.',
  },
] as const

const SERVICE_ICONS = [
  ScanLine,
  SlidersHorizontal,
  Layers,
  Compass,
  ClipboardList,
  Stethoscope,
] as const

export function OrthodonticsImplantsTemplate({
  clinic,
  landing,
  monogram,
  signupPath,
  loginPath,
}: LandingTemplateProps) {
  const [activeCategory, setActiveCategory] = useState<PlanCategory>('all')

  const notationLabel = (clinic.default_tooth_notation || 'fdi').toUpperCase()
  const hasAbout = Boolean(landing.about_text?.trim())
  const primaryHours = landing.clinic_hours[0]
  const clinicAddress = landing.contact_info.address?.trim()
  const clinicPhone = landing.contact_info.phone?.trim()

  const filteredPlans =
    activeCategory === 'all'
      ? TREATMENT_PLANS
      : TREATMENT_PLANS.filter((plan) => plan.category === activeCategory)

  const navLinks: LandingNavLink[] = [
    { label: 'Treatments', href: '#services' },
    { label: 'Compare plans', href: '#plans' },
    { label: 'Milestones', href: '#timeline' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Hours', href: '#contact' },
  ]

  const faqItems: LandingFaqItem[] = [
    {
      id: 'ortho-installments',
      question: 'How do monthly installment plans work for braces, aligners, or implants?',
      answer:
        'After your diagnostic consultation and imaging review, you receive a written treatment fee breakdown with an initial placement downpayment and structured monthly or phased milestone installments before any work begins.',
    },
    {
      id: 'ortho-braces-vs-aligners',
      question: 'How do I know whether braces or clear aligners are better for my bite?',
      answer:
        'Both options align teeth effectively, but complex bite rotations or vertical adjustments often respond fastest to fixed braces, while mild-to-moderate crowding can suit removable aligners. Your specialist compares both paths during your scan review.',
    },
    {
      id: 'ortho-implant-timeline',
      question: 'Why are dental implants completed in phases over several months?',
      answer:
        'Phased care allows the titanium implant fixture to integrate securely with the surrounding jawbone before the final custom crown is seated, supporting long-term bite stability and gum comfort.',
    },
    {
      id: 'ortho-missed-adjustment',
      question: 'What happens if I need to reschedule a monthly adjustment visit?',
      answer: `Staying close to your 4–6 week adjustment cadence keeps treatment on schedule. If a conflict comes up, contact ${clinic.name} or sign in to coordinate the nearest open slot so progress stays on track.`,
    },
  ]

  return (
    <div
      data-landing-template="orthodontics_implants"
      className="dc-font-body min-h-screen overflow-x-clip bg-[#F7FAF9] text-[#181C1C]"
    >
      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Orthodontics & dental implants"
        ctaLabel="Request consultation"
        loginLabel="Sign in"
        monogramShape="rounded-xl"
        phone={clinicPhone}
      />

      <main>
        {/* Precision Split Hero */}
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
                  <ScanLine
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--clinic-primary)' }}
                    aria-hidden="true"
                  />
                  <span className="truncate">
                    Orthodontics &amp; implantology · {notationLabel} charting
                  </span>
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
                    Request consultation
                  </LandingPillButton>
                  <LandingPillButton
                    href="#plans"
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                  >
                    Compare plans
                  </LandingPillButton>
                </div>

                <p className="dc-font-mono text-[13px] leading-5 text-[#3E4948]">
                  3D diagnostic planning · Written installment breakdowns · RA 10173 privacy-sealed
                </p>
              </div>

              {/* Right 5 Columns — 2x2 Clinical Metrics Card */}
              <div className="min-w-0 lg:col-span-5">
                <aside
                  aria-label="Clinical precision metrics"
                  className="rounded-3xl border border-[#BEC9C8] bg-white p-5 shadow-[0_1px_2px_rgba(24,28,28,0.04)] sm:p-6"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EBEEEE] pb-4">
                    <div>
                      <p className="dc-font-mono text-[12px] font-medium uppercase tracking-wider text-[#3E4948]">
                        Clinical metrics
                      </p>
                      <h2 className="dc-font-display mt-0.5 text-[20px] font-normal leading-[26px] text-[#181C1C]">
                        Precision care standards
                      </h2>
                    </div>
                    <span
                      className="dc-font-mono rounded-full px-3 py-1 text-[12px] font-medium text-[#181C1C]"
                      style={{ backgroundColor: 'var(--clinic-accent-soft)' }}
                    >
                      {notationLabel} Digital
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3">
                    {CLINICAL_METRICS.map((metric) => {
                      const Icon = metric.icon
                      return (
                        <div
                          key={metric.label}
                          className="min-w-0 rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-3.5 sm:p-4"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="dc-font-mono text-[16px] font-semibold leading-5 sm:text-[18px]"
                              style={{ color: 'var(--clinic-primary)' }}
                            >
                              {metric.value}
                            </span>
                            <Icon
                              className="h-4 w-4 shrink-0 text-[#6E7979]"
                              aria-hidden="true"
                            />
                          </div>
                          <p className="mt-2 text-[13px] font-semibold leading-4 text-[#181C1C]">
                            {metric.label}
                          </p>
                          <p className="mt-1 text-[12px] leading-4 text-[#3E4948]">
                            {metric.detail}
                          </p>
                        </div>
                      )
                    })}
                  </div>

                  {primaryHours || clinicAddress ? (
                    <div className="mt-4 space-y-2 rounded-2xl border border-[#BEC9C8] bg-[#F1F4F3] p-4 text-[13px] text-[#3E4948]">
                      {primaryHours ? (
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#181C1C]">{primaryHours.day}</span>
                          <span className="dc-font-mono">{primaryHours.hours}</span>
                        </div>
                      ) : null}
                      {clinicAddress ? (
                        <p className="flex items-start gap-2">
                          <MapPin
                            className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#6E7979]"
                            aria-hidden="true"
                          />
                          <span>{clinicAddress}</span>
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </aside>
              </div>
            </div>
          </div>
        </section>

        {/* 3-Column Action-Variant Services Grid */}
        <section id="services" className="border-y border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div className="max-w-2xl space-y-3">
                <p
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Clinical procedures
                </p>
                <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                  Orthodontic &amp; implant services
                </h2>
                <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                  Diagnostics, bracket alignment, clear aligners, and implant prosthetics structured
                  with measurable milestones.
                </p>
              </div>

              {landing.services.length > 0 ? (
                <span className="dc-font-mono inline-flex w-fit items-center rounded-full border border-[#BEC9C8] bg-white px-4 py-1.5 text-[13px] font-medium text-[#3E4948]">
                  {landing.services.length}{' '}
                  {landing.services.length === 1 ? 'procedure' : 'procedures'}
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
                      variant="action"
                      index={idx}
                      icon={<Icon className="h-5 w-5" />}
                      ctaLabel="Request consultation"
                      ctaTo={signupPath}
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
                  <ScanLine className="h-6 w-6" />
                </div>
                <h3 className="dc-font-display mt-4 text-[22px] font-normal leading-[28px] text-[#181C1C]">
                  Diagnostic assessment &amp; custom treatment planning
                </h3>
                <p className="mx-auto mt-2 max-w-xl text-[15px] leading-[22px] text-[#3E4948]">
                  Book an orthodontic or implant evaluation at {clinic.name} to receive a full bite
                  review, timeline projection, and written installment breakdown.
                </p>
                <div className="mt-6 flex justify-center">
                  <LandingPillButton
                    to={signupPath}
                    variant="primary"
                    size="md"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                  >
                    Request consultation
                  </LandingPillButton>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Interactive Category-Filtered Treatment & Installment Plan Comparison */}
        <section id="plans" className="bg-[#F7FAF9] py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
              <div className="max-w-2xl space-y-3">
                <p
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Financial &amp; timeline clarity
                </p>
                <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                  Treatment &amp; installment plan comparison
                </h2>
                <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                  Compare typical treatment durations, visit cadences, and phased installment
                  structures side by side.
                </p>
              </div>

              {/* Category Filter Controls */}
              <div
                role="group"
                aria-label="Filter treatment plans by category"
                className="flex flex-wrap items-center gap-2"
              >
                {PLAN_FILTERS.map((filter) => {
                  const isSelected = activeCategory === filter.id
                  return (
                    <button
                      key={filter.id}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => setActiveCategory(filter.id)}
                      style={
                        isSelected
                          ? { backgroundColor: 'var(--clinic-primary)', borderColor: 'var(--clinic-primary)' }
                          : undefined
                      }
                      className={`inline-flex min-h-[44px] items-center justify-center rounded-full border px-5 py-2.5 text-[14px] font-semibold tracking-[0.1px] transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2 ${
                        isSelected
                          ? 'text-white shadow-[0_1px_2px_rgba(24,28,28,0.08)]'
                          : 'border-[#BEC9C8] bg-white text-[#181C1C] hover:bg-[#F1F4F3]'
                      }`}
                    >
                      {filter.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div
              className={`mt-10 grid grid-cols-1 gap-6 ${
                filteredPlans.length === 1
                  ? 'max-w-xl'
                  : filteredPlans.length === 2
                    ? 'md:grid-cols-2'
                    : 'lg:grid-cols-3'
              }`}
            >
              {filteredPlans.map((plan) => (
                <article
                  key={plan.id}
                  data-plan-category={plan.category}
                  className="dc-surface-enter flex min-w-0 flex-col justify-between gap-6 rounded-3xl border bg-white p-6 shadow-[0_1px_2px_rgba(24,28,28,0.04)]"
                  style={{
                    borderColor: plan.featured ? 'var(--clinic-primary-border)' : '#BEC9C8',
                  }}
                >
                  <div className="space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="dc-font-mono rounded-full px-3 py-1 text-[12px] font-medium text-[#181C1C]"
                        style={{ backgroundColor: 'var(--clinic-accent-soft)' }}
                      >
                        {plan.categoryLabel}
                      </span>
                      <span className="dc-font-mono rounded-full bg-[#F1F4F3] px-3 py-1 text-[12px] font-medium text-[#3E4948]">
                        Est. {plan.timeline}
                      </span>
                    </div>

                    <div className="space-y-2">
                      <h3 className="dc-font-display text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                        {plan.title}
                      </h3>
                      <p className="text-[15px] leading-[22px] text-[#3E4948]">{plan.summary}</p>
                    </div>

                    {/* Structured Mono Timeline & Installment Well */}
                    <dl className="grid grid-cols-2 gap-3 rounded-2xl border border-[#EBEEEE] bg-[#F7FAF9] p-4">
                      <div className="min-w-0">
                        <dt className="text-[12px] font-medium text-[#3E4948]">Est. timeline</dt>
                        <dd
                          className="dc-font-mono mt-1 text-[14px] font-semibold"
                          style={{ color: 'var(--clinic-primary)' }}
                        >
                          {plan.timeline}
                        </dd>
                      </div>
                      <div className="min-w-0">
                        <dt className="text-[12px] font-medium text-[#3E4948]">Visit cadence</dt>
                        <dd className="dc-font-mono mt-1 text-[14px] font-semibold text-[#181C1C]">
                          {plan.cadence}
                        </dd>
                      </div>
                      <div className="col-span-2 border-t border-[#EBEEEE] pt-3">
                        <dt className="text-[12px] font-medium text-[#3E4948]">
                          Installment structure
                        </dt>
                        <dd className="mt-1 text-[13px] font-medium leading-5 text-[#181C1C]">
                          {plan.installmentStructure}
                        </dd>
                      </div>
                    </dl>

                    <ul className="space-y-2.5 text-[14px] leading-5 text-[#3E4948]">
                      {plan.highlights.map((item) => (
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
                  </div>

                  <div className="space-y-3 border-t border-[#EBEEEE] pt-5">
                    <p className="text-[12px] leading-4 text-[#3E4948]">
                      Exact treatment fee &amp; installment schedule provided in writing after
                      diagnostic assessment.
                    </p>
                    <LandingPillButton
                      to={signupPath}
                      variant={plan.featured ? 'primary' : 'secondary'}
                      size="md"
                      trailingIcon={<ArrowRight className="h-4 w-4" />}
                      className="w-full"
                    >
                      Request plan estimate
                    </LandingPillButton>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* 4-Phase Milestone Timeline */}
        <section id="timeline" className="border-y border-[#BEC9C8]/70 bg-white py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="max-w-2xl space-y-3">
              <p
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-primary)' }}
              >
                Treatment roadmap · Phase 01–04
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                From 3D scan to retention
              </h2>
              <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[17px] md:leading-[26px]">
                Every orthodontic and implant case follows four clear clinical milestones so you can
                track progress from day one.
              </p>
            </div>

            <ol className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {MILESTONE_PHASES.map((step) => (
                <li
                  key={step.phase}
                  className="relative flex flex-col justify-between gap-4 rounded-3xl border border-[#BEC9C8] bg-[#F7FAF9] p-6"
                >
                  <div
                    className="h-1 w-12 rounded-full"
                    style={{ backgroundColor: 'var(--clinic-accent)' }}
                    aria-hidden="true"
                  />
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="dc-font-mono rounded-full px-2.5 py-0.5 text-[12px] font-semibold"
                        style={{
                          backgroundColor: 'var(--clinic-primary-soft)',
                          color: 'var(--clinic-primary)',
                        }}
                      >
                        Phase {step.phase}
                      </span>
                      <span className="dc-font-mono text-[12px] text-[#3E4948]">
                        {step.duration}
                      </span>
                    </div>
                    <h3 className="text-[17px] font-semibold leading-6 text-[#181C1C]">
                      {step.title}
                    </h3>
                    <p className="text-[14px] leading-[21px] text-[#3E4948]">{step.description}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* About & Conditional Orthodontic & Implant Specialists Band */}
        {hasAbout || landing.show_doctors_section ? (
          <section id="about" className="bg-[#F7FAF9] py-16 lg:py-20">
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div
                className={`grid grid-cols-1 gap-6 ${
                  hasAbout && landing.show_doctors_section ? 'lg:grid-cols-12' : 'max-w-4xl'
                }`}
              >
                {hasAbout ? (
                  <div
                    className={`rounded-3xl border border-[#BEC9C8] bg-white p-6 sm:p-8 ${
                      landing.show_doctors_section ? 'lg:col-span-6' : ''
                    }`}
                  >
                    <p
                      className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--clinic-primary)' }}
                    >
                      Clinical overview
                    </p>
                    <h2 className="dc-font-display mt-2 text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                      About {clinic.name}
                    </h2>
                    <p className="mt-4 whitespace-pre-line text-[15px] leading-[24px] text-[#3E4948] md:text-[16px]">
                      {landing.about_text}
                    </p>
                  </div>
                ) : null}

                {landing.show_doctors_section ? (
                  <div
                    id="team"
                    className={`flex flex-col justify-between gap-6 rounded-3xl border p-6 sm:p-8 ${
                      hasAbout ? 'lg:col-span-6' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--clinic-primary-tint)',
                      borderColor: 'var(--clinic-primary-border)',
                    }}
                  >
                    <div className="space-y-3">
                      <p
                        className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        Clinical specialists
                      </p>
                      <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                        Orthodontic &amp; implant specialists
                      </h2>
                      <p className="text-[15px] leading-[22px] text-[#3E4948]">
                        PRC-licensed practitioners at {clinic.name} coordinate digital diagnostics,
                        phased adjustment tracking, and prosthodontic follow-through under one
                        unified record.
                      </p>

                      <ul className="space-y-2.5 pt-2 text-[14px] leading-5 text-[#181C1C]">
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{ color: 'var(--clinic-primary)' }}
                            aria-hidden="true"
                          />
                          <span>Structured {notationLabel} digital charting &amp; photo milestones</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{ color: 'var(--clinic-primary)' }}
                            aria-hidden="true"
                          />
                          <span>Automated adjustment reminders and phased billing visibility</span>
                        </li>
                        <li className="flex items-start gap-2.5">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{ color: 'var(--clinic-primary)' }}
                            aria-hidden="true"
                          />
                          <span>RA 10173 privacy-protected patient records &amp; consent archive</span>
                        </li>
                      </ul>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <LandingPillButton
                        to={signupPath}
                        variant="primary"
                        size="md"
                        trailingIcon={<ArrowRight className="h-4 w-4" />}
                      >
                        Request consultation
                      </LandingPillButton>
                      <LandingPillButton to={loginPath} variant="secondary" size="md">
                        Patient sign in
                      </LandingPillButton>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* Orthodontics & Implants FAQ Accordion */}
        <section id="faq" className="border-y border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-24">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:gap-12">
              <div className="space-y-4 lg:col-span-4">
                <p
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Orthodontics &amp; implants FAQ
                </p>
                <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                  Questions on plans &amp; timelines
                </h2>
                <p className="text-[15px] leading-[22px] text-[#3E4948]">
                  Practical details about diagnostic scans, monthly installments, and adjustment
                  scheduling.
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
                <LandingAccordionGroup items={faqItems} groupName="ortho-faq" />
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
          ctaLabel="Request consultation"
          className="bg-[#F7FAF9]"
        />

        {/* Structured Closing CTA Banner */}
        <section className="bg-[#F7FAF9] pb-16 lg:pb-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div
              className="rounded-[32px] px-6 py-10 text-white sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-8 lg:px-12"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              <div className="max-w-2xl space-y-2.5">
                <p className="dc-font-mono text-[12px] font-medium uppercase tracking-wider text-white/80">
                  Start with diagnostic clarity
                </p>
                <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-white md:text-[32px] md:leading-[38px]">
                  Schedule your orthodontic or implant consultation
                </h2>
                <p className="text-[15px] leading-[22px] text-white/90 md:text-[17px] md:leading-[26px]">
                  Register online with {clinic.name} to reserve your scan assessment and review a
                  written installment plan.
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
                  Request consultation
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
        ctaLabel="Request consultation"
        phone={clinicPhone}
      />
    </div>
  )
}

export default OrthodonticsImplantsTemplate
