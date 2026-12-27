import {
  ArrowRight,
  Award,
  CheckCircle2,
  ClipboardList,
  Compass,
  Layers,
  Phone,
  ScanLine,
  SlidersHorizontal,
  Star,
  Stethoscope,
  Verified,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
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
  monthlyRate: string
  totalFee: string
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
      'Self-ligating low-friction ceramic and metal brackets for faster, gentler tooth movement with predictable monthly adjustments.',
    timeline: '14–20 mos',
    cadence: '4–6 wk adjustments',
    monthlyRate: '₱7,700/mo',
    totalFee: '₱230,000',
    highlights: [
      'Full 3D bite & crowding diagnostic records before placement',
      'Scheduled adjustment recalls logged directly to your chart',
      'Custom retainer set included before debonding',
    ],
    featured: true,
  },
  {
    id: 'clear-aligner-program',
    category: 'orthodontics',
    categoryLabel: 'Orthodontics',
    title: 'Clear Aligner Program',
    summary:
      'Express and comprehensive removable aligner trays planned with 90-second 3D optical tracking for discreet bite alignment.',
    timeline: '6–18 mos',
    cadence: '6–8 wk check-ins',
    monthlyRate: '₱5,900/mo',
    totalFee: '₱142,000',
    highlights: [
      '3D digital scan & staged tooth-movement simulation',
      'Removable trays for comfortable eating and hygiene',
      'Progress milestone checkpoints & refinement review',
    ],
  },
  {
    id: 'dental-implants-crowns',
    category: 'implants',
    categoryLabel: 'Implants',
    title: 'Dental Implants & Crowns',
    summary:
      'Single titanium implants, bridges, and full-arch zirconia restorations guided by on-site 3D CBCT surgical stents.',
    timeline: '12–16 wks',
    cadence: '2-stage phased visits',
    monthlyRate: '₱7,400/mo',
    totalFee: '₱180,000',
    highlights: [
      '3D CBCT bone-density & nerve mapping included',
      'Keyhole guided placement with dedicated healing checks',
      'Custom milled zirconia crown calibrated to your bite',
    ],
  },
]

const SPECIALIST_TEAM = [
  {
    name: 'Dr. Paolo Mendoza, DMD, MSc',
    credentials: 'Implantology & CBCT Surgery',
    bio: '2,400+ guided implants placed with 3D surgical stents for minimal recovery time.',
    photo: '/landing-assets/ortho/img-03.webp',
    alt: 'Dr. Paolo Mendoza, Chief Implantologist',
  },
  {
    name: 'Dr. Bianca Aquino, DMD',
    credentials: 'APO Orthodontist · Aligners',
    bio: 'Diamond-tier clear aligner provider for complex bite correction and adult orthodontics.',
    photo: '/landing-assets/ortho/img-04.webp',
    alt: 'Dr. Bianca Aquino, Lead Orthodontist',
  },
  {
    name: 'Dr. Patricia Navarro, DMD',
    credentials: 'Teen Ortho & Prosthodontics',
    bio: 'Gentle early-intervention braces and custom zirconia crown restorations.',
    photo: '/landing-assets/ortho/img-05.webp',
    alt: 'Dr. Patricia Navarro, Teen Ortho and Prosthodontics Specialist',
  },
] as const

const DOCUMENTED_OUTCOMES = [
  {
    title: 'Comprehensive Clear Aligners',
    afterBadge: 'After · 11 Mos',
    quote:
      '“Seeing my final bite on the 3D scanner before starting gave me total confidence.” — Kenneth P., QC',
    photo: '/landing-assets/ortho/img-06.webp',
    alt: 'Before and after clear aligner case',
  },
  {
    title: 'Guided Implant + Crown',
    afterBadge: 'After · Zirconia',
    quote:
      '“Painless guided surgery and zero swelling. Feels just like my real tooth.” — Roberto A., Alabang',
    photo: '/landing-assets/ortho/img-07.webp',
    alt: 'Before and after guided dental implant crown restoration',
  },
  {
    title: 'Self-Ligating Ceramic Braces',
    afterBadge: 'After · 16 Mos',
    quote:
      '“Low-friction brackets cut my treatment time by months with minimal soreness.” — Miguel T., QC',
    photo: '/landing-assets/ortho/img-08.webp',
    alt: 'Before and after self-ligating ceramic braces',
  },
] as const

const ACCEPTED_HMOS = [
  'Maxicare',
  'Medicard',
  'Intellicare',
  'PhilCare',
  '0% Card Installment',
] as const

const DIAGNOSTIC_TECH = [
  {
    title: '3D CBCT Imaging',
    description: 'Maps bone density and nerves before implant placement.',
  },
  {
    title: '90-Second Optical Scan',
    description: 'No messy putty trays—instant 3D aligner simulation.',
  },
  {
    title: 'Sedation & Painless Prep',
    description: 'Keyhole guided surgery and oral sedation for anxious patients.',
  },
  {
    title: 'Recovery Lounge',
    description: 'Quiet private suites with post-op care kits.',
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
  const clinicPhone = landing.contact_info.phone?.trim()

  const filteredPlans =
    activeCategory === 'all'
      ? TREATMENT_PLANS
      : TREATMENT_PLANS.filter((plan) => plan.category === activeCategory)

  const navLinks: LandingNavLink[] = [
    { label: 'Services', href: '#services' },
    { label: 'Compare plans', href: '#plans' },
    ...(landing.show_doctors_section ? [{ label: 'Specialists', href: '#dentists' }] : []),
    { label: 'Outcomes', href: '#reviews' },
    { label: 'HMO & 0% APR', href: '#insurance' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Hours', href: '#contact' },
  ]

  const patientReviews = [
    {
      id: 'ortho-review-1',
      quote:
        'All-inclusive ₱180,000 implant fee with zero hidden surgical add-ons. Very transparent from day one.',
      footer: '★★★★★ · Dennis G. · Google Review',
    },
    {
      id: 'ortho-review-2',
      quote:
        'HMO covered my CBCT diagnostics and cleaning, and I split the braces over 24 months at 0%.',
      footer: '★★★★★ · Tricia M. · Facebook Review',
    },
    {
      id: 'ortho-review-3',
      quote: `${clinic.name} is super clean, punctual, and high-tech. Every adjustment stayed right on schedule.`,
      footer: '★★★★★ · Victor L. · Google Review',
    },
  ] as const

  const faqItems: LandingFaqItem[] = [
    {
      id: 'ortho-emergencies',
      question: 'Do you handle urgent bracket or implant emergencies?',
      answer: `Yes. ${clinic.name} accommodates same-day wire trims, loose bracket repairs, and implant crown re-cementation. Register online or call our clinic desk for urgent scheduling.`,
    },
    {
      id: 'ortho-installments',
      question: 'How do HMO claims and 24-month 0% installments work?',
      answer:
        'HMOs (Maxicare, Medicard, Intellicare, PhilCare) can cover diagnostics and preventive cleaning, while orthodontic and implant balances can be split up to 24 months at 0% APR via major Philippine banks.',
    },
    {
      id: 'ortho-braces-vs-aligners',
      question: 'How do I know whether braces or clear aligners are better for my bite?',
      answer:
        'Complex bite rotations often respond fastest to self-ligating braces, while mild-to-moderate crowding suits removable aligners. Your specialist compares both paths using your 3D optical scan.',
    },
    {
      id: 'ortho-first-visit',
      question: 'What happens on my first 3D scan & consultation visit?',
      answer: `We capture your 3D CBCT or optical scan, map your ${notationLabel} baseline chart, review bone and bite alignment on screen, and hand you an all-inclusive Philippine Peso quote.`,
    },
  ]

  return (
    <div
      id="top"
      data-landing-template="orthodontics_implants"
      className="dc-font-body min-h-screen overflow-x-clip bg-[#0B1117] text-[#F0F4F8]"
    >
      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/ortho/logo.webp'}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Orthodontics & dental implants"
        ctaLabel="Book Appointment"
        loginLabel="Sign in"
        monogramShape="rounded-xl"
        phone={clinicPhone}
      />

      <main>
        {/* 1. Hero Section (Dark Surgical Precision Split with Real 3D Suite Photography) */}
        <section className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 lg:px-12 lg:py-16">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="min-w-0 flex flex-col gap-5 lg:col-span-7">
              <div className="inline-flex max-w-full w-fit items-center gap-2 rounded-md border border-[#243240] bg-[#1A2530] px-3.5 py-1.5">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: 'var(--clinic-accent)' }}
                  aria-hidden="true"
                />
                <span className="dc-font-mono truncate text-[12px] font-medium uppercase tracking-wider text-[#D6E2EC]">
                  Orthodontics &amp; Implants · {notationLabel} 3D Planning
                </span>
              </div>

              <h1 className="dc-font-display text-[32px] font-semibold leading-[38px] tracking-[-0.5px] text-[#F0F4F8] text-balance md:text-[50px] md:leading-[56px] md:tracking-[-0.75px]">
                {landing.hero_title || clinic.name}
              </h1>

              {landing.hero_subtitle ? (
                <p className="max-w-2xl text-[15px] leading-[24px] text-[#9FB1C0] text-pretty md:text-[17px] md:leading-[26px]">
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
                <a
                  href="#plans"
                  className="inline-flex min-h-[48px] w-full items-center justify-center rounded-full border border-[#243240] bg-[#131C24] px-7 py-3.5 text-[15px] font-semibold text-[#F0F4F8] transition-colors duration-150 hover:border-[var(--clinic-accent)] sm:w-auto"
                >
                  Compare ₱ Plans
                </a>
              </div>

              <p className="dc-font-mono text-[13px] leading-5 text-[#9FB1C0]">
                On-site 3D CBCT diagnostics · 0% APR monthly plans · RA 10173 privacy-sealed
              </p>
            </div>

            <div className="min-w-0 lg:col-span-5">
              <div className="relative overflow-hidden rounded-2xl border border-[#243240] bg-[#131C24]">
                <img
                  src="/landing-assets/ortho/img-02.webp"
                  alt={`Modern orthodontics and implant consultation suite at ${clinic.name}`}
                  loading="eager"
                  className="aspect-[4/3] w-full object-cover"
                />
                <div className="flex items-center justify-between gap-3 border-t border-[#243240] bg-[#131C24]/95 px-4 py-3">
                  <div>
                    <p
                      className="dc-font-mono text-[11px] font-medium uppercase tracking-wider"
                      style={{ color: 'var(--clinic-accent)' }}
                    >
                      0.1mm Guided Precision
                    </p>
                    <p className="text-[14px] font-semibold text-[#F0F4F8]">
                      3D CBCT &amp; Optical Bite Suite
                    </p>
                  </div>
                  <span className="dc-font-mono shrink-0 rounded-md border border-[#243240] bg-[#0B1117] px-2.5 py-1 text-[12px] font-semibold text-[#F0F4F8] tabular-nums">
                    99.1% Survival
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Surgical Trust Signals Bar */}
        <section
          aria-label="Surgical trust signals"
          className="border-y border-[#243240] bg-[#131C24]"
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-2 items-center gap-4 px-4 py-5 sm:gap-6 sm:px-6 lg:grid-cols-4 lg:px-12">
            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Star
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#F0F4F8] tabular-nums sm:text-[17px]">
                  4.9 ★ Google Rating
                </p>
                <p className="text-[12px] text-[#9FB1C0]">410+ surgical &amp; ortho reviews</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Verified
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#F0F4F8] tabular-nums sm:text-[17px]">
                  16+ Years Clinical
                </p>
                <p className="text-[12px] text-[#9FB1C0]">RA 9484 10-year record archive</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Award
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#F0F4F8] sm:text-[17px]">
                  APO &amp; PDA Certified
                </p>
                <p className="text-[12px] text-[#9FB1C0]">99.1% Implant Survival Rate</p>
              </div>
            </div>

            <div className="flex items-center">
              <span className="inline-flex items-center gap-2 rounded-md border border-[#243240] bg-[#1A2530] px-3.5 py-2 text-[12px] font-semibold text-[#F0F4F8]">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: 'var(--clinic-accent)' }}
                  aria-hidden="true"
                />
                Accepting New Patients
              </span>
            </div>
          </div>
        </section>

        {/* 3. Core Specialties (Hydrated Services Grid) */}
        <section
          id="services"
          className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16"
        >
          <div className="mb-8 flex flex-col justify-between gap-4 md:mb-10 md:flex-row md:items-end">
            <div>
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Core Specialties
              </span>
              <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                Guided treatments &amp; all-inclusive fees
              </h2>
            </div>
            <p className="text-[15px] leading-[22px] text-[#9FB1C0]">
              All packages include 3D CBCT diagnostics and follow-up visits.
            </p>
          </div>

          {landing.services.length > 0 ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
              {landing.services.map((service, idx) => {
                const Icon = SERVICE_ICONS[idx % SERVICE_ICONS.length]
                return (
                  <article
                    key={`${service.name}-${idx}`}
                    data-component-type="card"
                    data-component-variant="action"
                    className="flex min-w-0 flex-col justify-between gap-4 rounded-2xl border border-[#243240] bg-[#131C24] p-6 transition-colors duration-150 hover:border-[var(--clinic-accent)]"
                  >
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#1A2530]"
                          style={{ color: 'var(--clinic-accent)' }}
                          aria-hidden="true"
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        {service.duration_minutes ? (
                          <span
                            className="dc-font-mono rounded-md border border-[#243240] bg-[#0B1117] px-2.5 py-1 text-[13px] font-medium tabular-nums"
                            style={{ color: 'var(--clinic-accent)' }}
                          >
                            {service.duration_minutes} mins
                          </span>
                        ) : null}
                      </div>
                      <h3 className="text-[18px] font-semibold leading-6 text-[#F0F4F8]">
                        {service.name}
                      </h3>
                      {service.description ? (
                        <p className="text-[15px] leading-[22px] text-[#9FB1C0]">
                          {service.description}
                        </p>
                      ) : null}
                    </div>
                    <Link
                      to={signupPath}
                      className="inline-flex items-center gap-1.5 text-[14px] font-semibold hover:underline"
                      style={{ color: 'var(--clinic-accent)' }}
                    >
                      <span>Request consultation</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-[#243240] bg-[#131C24] p-8 text-center sm:p-10">
              <div
                className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-[#1A2530]"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              >
                <ScanLine className="h-6 w-6" />
              </div>
              <h3 className="dc-font-display mt-4 text-[22px] font-semibold leading-[28px] text-[#F0F4F8]">
                Diagnostic assessment &amp; custom treatment planning
              </h3>
              <p className="mx-auto mt-2 max-w-xl text-[15px] leading-[22px] text-[#9FB1C0]">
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
        </section>

        {/* 4. Interactive Plan Comparison (All Plans / Orthodontics / Implants Filter) */}
        <section
          id="plans"
          className="mx-auto max-w-[1280px] px-4 pb-12 sm:px-6 lg:px-12 lg:pb-16"
        >
          <div className="rounded-2xl border border-[#243240] bg-[#131C24] p-5 sm:p-8">
            <div className="mb-8 flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
              <div className="max-w-2xl space-y-2">
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-accent)' }}
                >
                  Treatment &amp; Pricing Comparison
                </span>
                <h2 className="dc-font-display text-[24px] font-semibold leading-[30px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                  Transparent Philippine Peso plans &amp; 0% APR terms
                </h2>
                <p className="text-[15px] leading-[22px] text-[#9FB1C0]">
                  Filter between Orthodontics and Implants to compare timelines, visit cadence, and
                  monthly 0% installment rates.
                </p>
              </div>

              {/* Preserved Category Filter Controls (E2E & Unit Test Contract) */}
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
                          ? {
                              backgroundColor: 'var(--clinic-primary)',
                              borderColor: 'var(--clinic-primary)',
                            }
                          : undefined
                      }
                      className={`inline-flex min-h-[44px] items-center justify-center rounded-full border px-5 py-2 text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[#131C24] ${
                        isSelected
                          ? 'text-white'
                          : 'border-[#243240] bg-[#0B1117] text-[#D6E2EC] hover:border-[#4B5E6E]'
                      }`}
                    >
                      {filter.label}
                    </button>
                  )
                })}
              </div>
            </div>

            <div
              className={`grid grid-cols-1 gap-5 ${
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
                  className="flex min-w-0 flex-col justify-between gap-5 rounded-2xl border bg-[#0B1117] p-6"
                  style={{
                    borderColor: plan.featured ? 'var(--clinic-accent)' : '#243240',
                  }}
                >
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span
                        className="dc-font-mono rounded-md bg-[#1A2530] px-2.5 py-1 text-[12px] font-medium"
                        style={{ color: 'var(--clinic-accent)' }}
                      >
                        {plan.categoryLabel}
                      </span>
                      <span className="dc-font-mono text-[12px] text-[#9FB1C0] tabular-nums">
                        Est. {plan.timeline}
                      </span>
                    </div>

                    <div>
                      <h3 className="dc-font-display text-[20px] font-semibold leading-[26px] text-[#F0F4F8]">
                        {plan.title}
                      </h3>
                      <p className="mt-1.5 text-[14px] leading-[21px] text-[#9FB1C0]">
                        {plan.summary}
                      </p>
                    </div>

                    <dl className="grid grid-cols-2 gap-3 rounded-xl border border-[#243240] bg-[#131C24] p-3.5">
                      <div>
                        <dt className="text-[11px] uppercase tracking-wider text-[#9FB1C0]">
                          Monthly (0% APR)
                        </dt>
                        <dd
                          className="dc-font-mono mt-1 text-[16px] font-semibold tabular-nums"
                          style={{ color: 'var(--clinic-accent)' }}
                        >
                          {plan.monthlyRate}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] uppercase tracking-wider text-[#9FB1C0]">
                          All-In Total
                        </dt>
                        <dd className="dc-font-mono mt-1 text-[16px] font-semibold text-[#F0F4F8] tabular-nums">
                          {plan.totalFee}
                        </dd>
                      </div>
                      <div className="col-span-2 border-t border-[#243240] pt-2.5">
                        <dt className="text-[11px] uppercase tracking-wider text-[#9FB1C0]">
                          Visit Cadence
                        </dt>
                        <dd className="dc-font-mono mt-0.5 text-[13px] text-[#D6E2EC]">
                          {plan.cadence}
                        </dd>
                      </div>
                    </dl>

                    <ul className="space-y-2 text-[14px] leading-5 text-[#D6E2EC]">
                      {plan.highlights.map((item) => (
                        <li key={item} className="flex items-start gap-2">
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0"
                            style={{ color: 'var(--clinic-accent)' }}
                            aria-hidden="true"
                          />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="border-t border-[#243240] pt-4">
                    <LandingPillButton
                      to={signupPath}
                      variant="primary"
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

        {/* 5. Meet the Specialists (Toggled by landing.show_doctors_section — Real Portrait Photos) */}
        {landing.show_doctors_section ? (
          <section id="dentists" className="border-y border-[#243240] bg-[#131C24]">
            <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16">
              <div className="mb-8 max-w-2xl md:mb-10">
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-accent)' }}
                >
                  Surgical &amp; Ortho Team
                </span>
                <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                  Board-certified specialists at {clinic.name}
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-8">
                {SPECIALIST_TEAM.map((doctor) => (
                  <article
                    key={doctor.name}
                    className="overflow-hidden rounded-2xl border border-[#243240] bg-[#0B1117]"
                  >
                    <img
                      src={doctor.photo}
                      alt={doctor.alt}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover object-top"
                    />
                    <div className="flex flex-col gap-2 p-5 sm:p-6">
                      <h3 className="dc-font-display text-[19px] font-semibold leading-[25px] text-[#F0F4F8]">
                        {doctor.name}
                      </h3>
                      <p
                        className="dc-font-mono text-[13px] font-medium"
                        style={{ color: 'var(--clinic-accent)' }}
                      >
                        {doctor.credentials}
                      </p>
                      <p className="text-[15px] leading-[22px] text-[#9FB1C0]">{doctor.bio}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* Optional About Clinic Band */}
        {hasAbout ? (
          <section id="about" className="mx-auto max-w-[1280px] px-4 pt-12 sm:px-6 lg:px-12 lg:pt-16">
            <div className="rounded-2xl border border-[#243240] bg-[#131C24] p-6 sm:p-8">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Clinical Overview
              </span>
              <h2 className="dc-font-display mt-1 text-[24px] font-semibold leading-[30px] text-[#F0F4F8] md:text-[30px]">
                About {clinic.name}
              </h2>
              <p className="mt-3 max-w-4xl whitespace-pre-line text-[15px] leading-[24px] text-[#9FB1C0] md:text-[16px]">
                {landing.about_text}
              </p>
            </div>
          </section>
        ) : null}

        {/* 6. Documented Outcomes (Before & After Gallery + Verified Patient Reviews) */}
        <section
          id="reviews"
          className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16"
        >
          <div className="mb-8 flex flex-col justify-between gap-3 md:mb-10 md:flex-row md:items-end">
            <div>
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Documented Outcomes
              </span>
              <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                Before &amp; after cases + patient reviews
              </h2>
            </div>
            <span
              className="text-[14px] font-semibold"
              style={{ color: 'var(--clinic-accent)' }}
            >
              4.9 ★ Google &amp; Facebook
            </span>
          </div>

          <div className="mb-8 grid grid-cols-1 gap-5 md:grid-cols-3 lg:gap-6">
            {DOCUMENTED_OUTCOMES.map((item) => (
              <article
                key={item.title}
                className="overflow-hidden rounded-2xl border border-[#243240] bg-[#131C24]"
              >
                <div className="relative">
                  <img
                    src={item.photo}
                    alt={item.alt}
                    loading="lazy"
                    className="aspect-[16/9] w-full object-cover"
                  />
                  <span className="dc-font-mono absolute bottom-3 left-3 rounded bg-[#0B1117]/90 px-2.5 py-1 text-[12px] text-[#F0F4F8]">
                    Before
                  </span>
                  <span
                    className="dc-font-mono absolute bottom-3 right-3 rounded border border-[#243240] bg-[#0B1117]/90 px-2.5 py-1 text-[12px]"
                    style={{ color: 'var(--clinic-accent)' }}
                  >
                    {item.afterBadge}
                  </span>
                </div>
                <div className="p-5 sm:p-6">
                  <h3 className="text-[17px] font-semibold leading-6 text-[#F0F4F8]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-[14px] leading-[21px] text-[#9FB1C0]">{item.quote}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-6">
            {patientReviews.map((review) => (
              <blockquote
                key={review.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-[#243240] bg-[#131C24] p-5 sm:p-6"
              >
                <p className="text-[15px] leading-[22px] text-[#F0F4F8]">“{review.quote}”</p>
                <footer className="text-[12px] font-medium text-[#9FB1C0]">
                  {review.footer}
                </footer>
              </blockquote>
            ))}
          </div>
        </section>

        {/* 7. HMO Verification & 24-Month 0% Installments + 3D CBCT Special */}
        <section id="insurance" className="border-y border-[#243240] bg-[#131C24]">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-12 lg:py-16">
            <div className="flex flex-col gap-4 lg:col-span-7">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-accent)' }}
              >
                HMO &amp; 0% Installment
              </span>
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                Transparent HMO verification &amp; 24-month 0% plans
              </h2>
              <p className="max-w-xl text-[15px] leading-[22px] text-[#9FB1C0]">
                We verify your HMO benefits before you commit and offer 0% APR installments via
                major Philippine banks.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {ACCEPTED_HMOS.map((hmo) => (
                  <span
                    key={hmo}
                    className="rounded-lg border border-[#243240] bg-[#0B1117] px-4 py-2 text-[14px] font-semibold text-[#F0F4F8]"
                  >
                    {hmo}
                  </span>
                ))}
              </div>
            </div>

            <div
              className="flex flex-col gap-3 rounded-2xl border bg-[#0B1117] p-6 sm:p-7 lg:col-span-5"
              style={{ borderColor: 'var(--clinic-accent)' }}
            >
              <span
                className="dc-font-mono text-[12px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-accent)' }}
              >
                New Patient Diagnostic Special
              </span>
              <h3 className="dc-font-display text-[22px] font-semibold leading-[28px] text-[#F0F4F8] md:text-[24px]">
                3D CBCT + Ortho Scan Package
              </h3>
              <p
                className="dc-font-mono text-[30px] font-semibold leading-[36px] tabular-nums"
                style={{ color: 'var(--clinic-accent)' }}
              >
                ₱2,200
              </p>
              <p className="text-[15px] leading-[22px] text-[#9FB1C0]">
                Includes full-arch 3D CBCT scan, digital bite simulation, and specialist treatment
                plan.
              </p>
              <div className="pt-1">
                <LandingPillButton
                  to={signupPath}
                  variant="primary"
                  size="md"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                  className="w-full sm:w-fit"
                >
                  Claim 3D Scan Offer
                </LandingPillButton>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Digital Diagnostics & Clinic Technology */}
        <section
          id="technology"
          className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16"
        >
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:col-span-6">
              <div className="col-span-2 overflow-hidden rounded-2xl border border-[#243240] bg-[#131C24]">
                <img
                  src="/landing-assets/ortho/img-09.webp"
                  alt={`3D CBCT digital imaging and surgical planning room at ${clinic.name}`}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
              <div className="overflow-hidden rounded-xl border border-[#243240] bg-[#131C24]">
                <img
                  src="/landing-assets/ortho/img-10.webp"
                  alt={`Surgical and 3D optical scanning suite at ${clinic.name}`}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
              <div className="overflow-hidden rounded-xl border border-[#243240] bg-[#131C24]">
                <img
                  src="/landing-assets/ortho/img-11.webp"
                  alt={`Private recovery lounge at ${clinic.name}`}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            </div>

            <div className="flex flex-col gap-5 lg:col-span-6">
              <div>
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-accent)' }}
                >
                  Digital Diagnostics
                </span>
                <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                  0.1mm surgical accuracy, minimal chair time
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {DIAGNOSTIC_TECH.map((item) => (
                  <div
                    key={item.title}
                    className="rounded-xl border border-[#243240] bg-[#131C24] p-4"
                  >
                    <h3 className="text-[17px] font-semibold leading-6 text-[#F0F4F8]">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[21px] text-[#9FB1C0]">
                      {item.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 9. Native FAQ Accordion */}
        <section id="faq" className="border-y border-[#243240] bg-[#131C24] py-12 lg:py-16">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-12">
            <div className="flex flex-col gap-3 lg:col-span-4">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Clinical FAQ
              </span>
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#F0F4F8] md:text-[32px] md:leading-[38px]">
                Questions on implants &amp; ortho
              </h2>
              <p className="text-[15px] leading-[22px] text-[#9FB1C0]">
                Clear answers on 3D CBCT diagnostics, HMO verification, and 0% APR installments.
              </p>
              {clinicPhone ? (
                <a
                  href={`tel:${clinicPhone}`}
                  className="dc-font-mono mt-1 inline-flex min-h-[44px] w-fit items-center gap-2 rounded-full border border-[#243240] bg-[#0B1117] px-4 py-2 text-[14px] font-medium text-[#F0F4F8] transition-colors hover:border-[var(--clinic-accent)]"
                >
                  <Phone className="h-4 w-4 text-[#9FB1C0]" aria-hidden="true" />
                  <span>{clinicPhone}</span>
                </a>
              ) : null}
            </div>

            <div className="lg:col-span-8">
              <LandingAccordionGroup items={faqItems} groupName="ortho-faq" />
            </div>
          </div>
        </section>

        {/* 10. Location, Clinic Hours & Contact */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          ctaLabel="Request consultation"
          className="bg-[#F7FAF9] text-[#181C1C]"
        />
      </main>

      <LandingFooter
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/ortho/logo.webp'}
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
