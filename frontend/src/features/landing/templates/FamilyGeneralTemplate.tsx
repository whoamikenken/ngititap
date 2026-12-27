import {
  ArrowRight,
  Award,
  CalendarClock,
  CheckCircle2,
  Clock,
  HeartHandshake,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
  Stethoscope,
  Verified,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
import type { LandingFaqItem, LandingNavLink, LandingTemplateProps } from '../components/types'

const SERVICE_ICONS = [
  Sparkles,
  Stethoscope,
  ShieldCheck,
  HeartHandshake,
  CalendarClock,
  Award,
] as const

const DENTIST_TEAM = [
  {
    name: 'Dr. Elena Santos, DMD',
    credentials: 'UP Manila · Family & Cosmetic',
    bio: '15 years in gentle restorative and aesthetic care. Known for painless local anesthesia and unhurried consultations.',
    photo: '/landing-assets/family/img-03.webp',
    alt: 'Dr. Elena Santos, Lead Family and Cosmetic Dentist',
  },
  {
    name: 'Dr. Marcus Reyes, DMD, MSc',
    credentials: 'UE Dentistry · Implants & Rehab',
    bio: 'Fellow in 3D-guided implantology and full-mouth restoration, helping seniors regain confident chewing.',
    photo: '/landing-assets/family/img-04.webp',
    alt: 'Dr. Marcus Reyes, Implantologist and Prosthodontist',
  },
  {
    name: 'Dr. Claire Bautista, DMD',
    credentials: 'CEU Manila · Pediatric & Ortho',
    bio: "Specializes in tear-free children's checkups, early airway guidance, and clear aligner therapy for teens and adults.",
    photo: '/landing-assets/family/img-05.webp',
    alt: 'Dr. Claire Bautista, Pediatric and Orthodontic Dentist',
  },
] as const

const SMILE_TRANSFORMATIONS = [
  {
    title: 'Enamel Whitening + Bonding',
    durationBadge: 'After · 60 min',
    quote:
      '“Zero sensitivity! Brightened my smile 5 shades before my wedding in one calm afternoon.” — Bianca M., QC',
    photo: '/landing-assets/family/img-06.webp',
    alt: 'Before and after in-clinic teeth whitening transformation',
  },
  {
    title: 'Clear Aligner Correction',
    durationBadge: 'After · 9 mos',
    quote:
      '“Loved seeing the 3D scan simulation upfront. Monthly ₱5,900 payments made it easy.” — Paolo R., BGC',
    photo: '/landing-assets/family/img-07.webp',
    alt: 'Before and after clear aligner orthodontic treatment',
  },
  {
    title: 'Ceramic Braces Alignment',
    durationBadge: 'After · 14 mos',
    quote:
      "“Monthly ₱6,500 installments and gentle adjustments—my daughter's bite aligned right on schedule.” — Marisol G., QC",
    photo: '/landing-assets/family/img-08.webp',
    alt: 'Before and after self-ligating ceramic braces transformation',
  },
] as const

const ACCEPTED_HMOS = [
  'Maxicare',
  'Medicard',
  'Intellicare',
  'PhilCare',
  'Avega',
  '0% Card Installment',
] as const

const COMFORT_TECHNOLOGIES = [
  {
    title: '3D Intraoral Scanner',
    description: 'No goopy putty impressions—digital scans in 90 seconds.',
  },
  {
    title: 'Low-Dose Digital X-Rays',
    description: 'Up to 80% less radiation with instant chairside review.',
  },
  {
    title: 'Painless & Sedation Care',
    description: 'Topical numbing gel, warmed anesthesia, and oral sedation options.',
  },
  {
    title: 'Kid-Friendly Lounge',
    description: 'Quiet family waiting nook with books, warm tea, and ceiling screens.',
  },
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
    { label: 'Services', href: '#services' },
    ...(landing.show_doctors_section
      ? [{ label: 'Dentists', href: '#dentists' }]
      : hasAbout
        ? [{ label: 'About', href: '#about' }]
        : []),
    { label: 'Reviews', href: '#reviews' },
    { label: 'Insurance', href: '#insurance' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Contact', href: '#contact' },
  ]

  const patientReviews = [
    {
      id: 'review-1',
      quote: `My 5-year-old actually asked when we're going back to ${clinic.name}! The team is so patient and explains everything gently.`,
      footer: '★★★★★ · Clarisse T. · Google Review',
    },
    {
      id: 'review-2',
      quote:
        'Used my Maxicare card for my annual cleaning and digital X-rays. Hassle-free LOA verification at the front desk.',
      footer: '★★★★★ · Miguel D. · Facebook Review',
    },
    {
      id: 'review-3',
      quote:
        'Chipped my front tooth before a client presentation and they saw me the same morning. Looks completely natural.',
      footer: '★★★★★ · Katrina L. · Google Review',
    },
  ] as const

  const faqItems: LandingFaqItem[] = [
    {
      id: 'family-emergencies',
      question: 'Do you handle same-day dental emergencies?',
      answer: `Yes. ${clinic.name} reserves daily urgent slots for sudden toothaches, chipped teeth, swelling, or loose crowns. Register online or call our front desk for immediate triage.`,
    },
    {
      id: 'family-hmo',
      question: 'How do HMO and insurance claims work?',
      answer:
        'Bring your HMO card (Maxicare, Medicard, Intellicare, PhilCare, or Avega) and a valid ID. Our coordinators verify your benefits and request your LOA directly—no paperwork on your end.',
    },
    {
      id: 'family-first-visit',
      question: `What should I expect on my first visit at ${clinic.name}?`,
      answer: `Expect an unhurried 45–60 minute visit: low-dose digital X-rays, gentle ultrasonic cleaning, 5-surface ${notationLabel} tooth charting, and a clear Philippine Peso treatment plan with zero pressure.`,
    },
    {
      id: 'family-privacy',
      question: 'How are my family dental charts and records protected?',
      answer: `All clinical notes, allergies, and signed consents at ${clinic.name} follow Philippine RA 10173 Data Privacy Act safeguards and RA 9484 10-year record retention standards.`,
    },
  ]

  const heroLocationPill = [
    clinicAddress || 'Philippine Family Dental Practice',
    primaryHours ? `${primaryHours.day} ${primaryHours.hours}` : null,
  ]
    .filter(Boolean)
    .join(' · ')

  return (
    <div
      id="top"
      data-landing-template="family_general"
      className="dc-font-body min-h-screen overflow-x-clip bg-[#FAF7F2] text-[#1F2421]"
    >
      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/family/logo.webp'}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Family & general dentistry"
        ctaLabel="Book Appointment"
        loginLabel="Sign in"
        monogramShape="rounded-xl"
        phone={clinicPhone}
      />

      <main>
        {/* 1. Hero Section (Above the Fold — Stitch 6/6 Split with Real Photography + Floating Trust Card) */}
        <section className="mx-auto max-w-[1280px] px-4 py-8 sm:px-6 lg:px-12 lg:py-14">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
            <div className="min-w-0 flex flex-col gap-5 lg:col-span-6">
              <span
                className="inline-flex max-w-full w-fit items-center gap-2 rounded-full px-3.5 py-1.5 text-[12px] font-medium leading-4 tracking-[0.2px]"
                style={{
                  backgroundColor: 'var(--clinic-accent-soft)',
                  color: '#5E2410',
                }}
              >
                <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{heroLocationPill}</span>
              </span>

              <h1 className="dc-font-display text-[32px] font-semibold leading-[38px] tracking-[-0.25px] text-[#1F2421] text-balance md:text-[50px] md:leading-[56px] md:tracking-[-0.5px]">
                {landing.hero_title || clinic.name}
              </h1>

              {landing.hero_subtitle ? (
                <p className="max-w-xl text-[15px] leading-[24px] text-[#4A524D] text-pretty md:text-[17px] md:leading-[26px]">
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
                  Book Appointment
                </LandingPillButton>
                <LandingPillButton
                  href="#services"
                  variant="secondary"
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  Explore Services
                </LandingPillButton>
              </div>

              <ul className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-[13px] text-[#4A524D]">
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--clinic-primary)' }}
                    aria-hidden="true"
                  />
                  <span>RA 10173 privacy-protected</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--clinic-primary)' }}
                    aria-hidden="true"
                  />
                  <span>Upfront PHP pricing</span>
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--clinic-primary)' }}
                    aria-hidden="true"
                  />
                  <span>Digital {notationLabel} charting</span>
                </li>
              </ul>
            </div>

            <div className="min-w-0 lg:col-span-6">
              <div className="relative overflow-hidden rounded-[24px] border border-[#DDD5C9] bg-[#F2ECE4]">
                <img
                  src="/landing-assets/family/img-02.webp"
                  alt={`Smiling family with a friendly dentist at ${clinic.name}`}
                  loading="eager"
                  className="aspect-[4/3] w-full object-cover"
                />
                {/* Floating availability card on desktop; crisp docked bar on 390px mobile */}
                <div className="border-t border-[#DDD5C9] bg-[#FAF7F2]/95 px-4 py-3 sm:absolute sm:bottom-4 sm:left-4 sm:right-auto sm:rounded-[18px] sm:border sm:shadow-sm">
                  <div className="flex items-center gap-3">
                    <div
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white"
                      style={{ backgroundColor: 'var(--clinic-accent)' }}
                    >
                      <Clock className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <p
                        className="text-[12px] font-semibold leading-4"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        Same-Day Relief Available
                      </p>
                      <p className="text-[15px] font-semibold leading-5 text-[#1F2421] tabular-nums sm:text-[17px]">
                        {primaryHours
                          ? `${primaryHours.day} · ${primaryHours.hours}`
                          : '3 family openings tomorrow'}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Trust Signals Bar */}
        <section
          aria-label="Clinic trust signals"
          className="border-y border-[#DDD5C9] bg-[#F2ECE4]"
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-2 items-center gap-4 px-4 py-5 sm:gap-6 sm:px-6 lg:grid-cols-4 lg:px-12">
            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Star
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#1F2421] tabular-nums sm:text-[17px]">
                  4.9 ★ Google Rating
                </p>
                <p className="text-[12px] text-[#4A524D]">480+ verified patient reviews</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Verified
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#1F2421] tabular-nums sm:text-[17px]">
                  18+ Years Care
                </p>
                <p className="text-[12px] text-[#4A524D]">RA 9484 10-year chart continuity</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Award
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#1F2421] sm:text-[17px]">
                  PDA Accredited
                </p>
                <p className="text-[12px] text-[#4A524D]">Philippine Dental Association</p>
              </div>
            </div>

            <div className="flex items-center">
              <span
                className="inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] font-semibold"
                style={{
                  backgroundColor: 'var(--clinic-primary-soft)',
                  color: 'var(--clinic-primary)',
                }}
              >
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: 'var(--clinic-primary)' }}
                  aria-hidden="true"
                />
                Accepting New Patients
              </span>
            </div>
          </div>
        </section>

        {/* 3. Services Overview (Hydrated Services & Fees Grid) */}
        <section
          id="services"
          className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16"
        >
          <div className="mb-8 flex flex-col justify-between gap-4 md:mb-10 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-primary)' }}
              >
                Comprehensive Care
              </span>
              <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#1F2421] md:text-[32px] md:leading-[38px]">
                Complete dental services under one roof
              </h2>
            </div>
            <p className="max-w-md text-[15px] leading-[22px] text-[#4A524D]">
              Upfront estimates in Philippine Pesos before any procedure begins.
            </p>
          </div>

          {landing.services.length > 0 ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
              {landing.services.map((service, idx) => {
                const Icon = SERVICE_ICONS[idx % SERVICE_ICONS.length]
                return (
                  <article
                    key={`${service.name}-${idx}`}
                    className="flex min-w-0 flex-col justify-between gap-4 rounded-[24px] border border-[#DDD5C9] bg-white p-6 transition-colors duration-150 hover:border-[var(--clinic-primary-border)]"
                  >
                    <div className="flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className="inline-flex h-10 w-10 items-center justify-center rounded-2xl"
                          style={{
                            backgroundColor: 'var(--clinic-primary-soft)',
                            color: 'var(--clinic-primary)',
                          }}
                          aria-hidden="true"
                        >
                          <Icon className="h-5 w-5" />
                        </span>
                        {service.duration_minutes ? (
                          <span
                            className="dc-font-mono rounded-full px-3 py-1 text-[13px] font-medium tabular-nums"
                            style={{
                              backgroundColor: '#F2ECE4',
                              color: 'var(--clinic-primary)',
                            }}
                          >
                            {service.duration_minutes} mins
                          </span>
                        ) : null}
                      </div>
                      <h3 className="text-[18px] font-semibold leading-6 text-[#1F2421]">
                        {service.name}
                      </h3>
                      {service.description ? (
                        <p className="text-[15px] leading-[22px] text-[#4A524D]">
                          {service.description}
                        </p>
                      ) : null}
                    </div>
                    <Link
                      to={signupPath}
                      className="inline-flex items-center gap-1.5 text-[14px] font-semibold hover:underline"
                      style={{ color: 'var(--clinic-primary)' }}
                    >
                      <span>Book this service</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="rounded-[24px] border border-[#DDD5C9] bg-white p-8 text-center sm:p-10">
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
              <h3 className="dc-font-display mt-4 text-[22px] font-semibold leading-[28px] text-[#1F2421]">
                Personalized treatment menu on consultation
              </h3>
              <p className="mx-auto mt-2 max-w-xl text-[15px] leading-[22px] text-[#4A524D]">
                {clinic.name} offers preventive checkups, gentle cleanings, and restorative family
                care. Register online to request your tailored care plan and Philippine Peso
                estimate.
              </p>
              <div className="mt-6 flex justify-center">
                <LandingPillButton
                  to={signupPath}
                  variant="primary"
                  size="md"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Book Appointment
                </LandingPillButton>
              </div>
            </div>
          )}
        </section>

        {/* Optional About Story Band (when clinic provides custom about_text) */}
        {hasAbout ? (
          <section id="about" className="border-t border-[#DDD5C9] bg-white py-12 lg:py-16">
            <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-12">
              <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
                <div className="space-y-3 lg:col-span-8">
                  <span
                    className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                    style={{ color: 'var(--clinic-primary)' }}
                  >
                    Our Clinic Story
                  </span>
                  <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#1F2421] md:text-[32px] md:leading-[38px]">
                    About {clinic.name}
                  </h2>
                  <p className="whitespace-pre-line text-[15px] leading-[24px] text-[#4A524D] md:text-[17px] md:leading-[26px]">
                    {landing.about_text}
                  </p>
                </div>
                <div className="flex flex-col gap-3 lg:col-span-4 lg:items-end">
                  <LandingPillButton
                    to={signupPath}
                    variant="primary"
                    size="md"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                    className="w-full sm:w-auto"
                  >
                    Schedule a family visit
                  </LandingPillButton>
                  <LandingPillButton
                    to={loginPath}
                    variant="secondary"
                    size="md"
                    className="w-full sm:w-auto"
                  >
                    Returning patient sign in
                  </LandingPillButton>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* 4. Meet the Dentists (Toggled by landing.show_doctors_section — Real Portrait Photos) */}
        {landing.show_doctors_section ? (
          <section
            id="dentists"
            className="border-y border-[#DDD5C9] bg-[#F2ECE4]"
          >
            <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16">
              <div className="mb-8 max-w-2xl md:mb-10">
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Meet the Team
                </span>
                <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#1F2421] md:text-[32px] md:leading-[38px]">
                  Friendly faces who listen first
                </h2>
                <p className="mt-2 text-[15px] leading-[22px] text-[#4A524D]">
                  At {clinic.name}, we explain every step in plain language and go at your
                  pace—especially if you feel nervous in the dental chair.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-8">
                {DENTIST_TEAM.map((dentist) => (
                  <article
                    key={dentist.name}
                    className="flex flex-col overflow-hidden rounded-[24px] border border-[#DDD5C9] bg-white"
                  >
                    <img
                      src={dentist.photo}
                      alt={dentist.alt}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover object-top"
                    />
                    <div className="flex flex-col gap-2 p-5 sm:p-6">
                      <h3 className="dc-font-display text-[20px] font-semibold leading-[26px] text-[#1F2421]">
                        {dentist.name}
                      </h3>
                      <p
                        className="dc-font-mono text-[13px] font-medium"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        {dentist.credentials}
                      </p>
                      <p className="text-[15px] leading-[22px] text-[#4A524D]">{dentist.bio}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* 5. Patient Reviews & Before/After Gallery */}
        <section
          id="reviews"
          className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16"
        >
          <div className="mb-8 flex flex-col justify-between gap-3 md:mb-10 md:flex-row md:items-end">
            <div>
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-primary)' }}
              >
                Real Results
              </span>
              <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#1F2421] md:text-[32px] md:leading-[38px]">
                Patient stories &amp; smile transformations
              </h2>
            </div>
            <span
              className="text-[14px] font-semibold"
              style={{ color: 'var(--clinic-primary)' }}
            >
              4.9 ★ across Google &amp; Facebook
            </span>
          </div>

          <div className="mb-8 grid grid-cols-1 gap-5 md:grid-cols-3 lg:mb-10 lg:gap-6">
            {SMILE_TRANSFORMATIONS.map((item) => (
              <article
                key={item.title}
                className="overflow-hidden rounded-[24px] border border-[#DDD5C9] bg-white"
              >
                <div className="relative">
                  <img
                    src={item.photo}
                    alt={item.alt}
                    loading="lazy"
                    className="aspect-[16/9] w-full object-cover"
                  />
                  <span className="dc-font-mono absolute bottom-3 left-3 rounded-md bg-[#FAF7F2]/90 px-2.5 py-1 text-[12px] font-medium text-[#1F2421]">
                    Before
                  </span>
                  <span
                    className="dc-font-mono absolute bottom-3 right-3 rounded-md px-2.5 py-1 text-[12px] font-medium text-white"
                    style={{ backgroundColor: 'var(--clinic-primary)' }}
                  >
                    {item.durationBadge}
                  </span>
                </div>
                <div className="flex flex-col gap-2 p-5 sm:p-6">
                  <h3 className="text-[18px] font-semibold leading-6 text-[#1F2421]">
                    {item.title}
                  </h3>
                  <p className="text-[15px] leading-[22px] text-[#4A524D]">{item.quote}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-6">
            {patientReviews.map((review) => (
              <blockquote
                key={review.id}
                className="flex flex-col justify-between gap-4 rounded-[24px] border border-[#DDD5C9] bg-[#F2ECE4] p-5 sm:p-6"
              >
                <p className="text-[15px] leading-[22px] text-[#1F2421]">“{review.quote}”</p>
                <footer className="text-[12px] font-medium text-[#4A524D]">
                  {review.footer}
                </footer>
              </blockquote>
            ))}
          </div>
        </section>

        {/* 6. Accepted HMOs, 0% Installments & New Patient Special */}
        <section
          id="insurance"
          className="border-y border-[#DDD5C9] text-white"
          style={{ backgroundColor: 'var(--clinic-primary)' }}
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-8 px-4 py-12 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-12 lg:py-16">
            <div className="flex flex-col gap-4 lg:col-span-7">
              <span className="dc-font-mono text-[13px] font-medium uppercase tracking-wider text-white/80">
                HMO &amp; Flexible Financing
              </span>
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-white md:text-[32px] md:leading-[38px]">
                Accepted HMOs, 0% installments &amp; clear pricing
              </h2>
              <p className="max-w-xl text-[15px] leading-[22px] text-white/90">
                We process cashless LOAs on-site and offer 3 to 24-month 0% installment plans via
                major Philippine credit cards.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {ACCEPTED_HMOS.map((hmo) => (
                  <span
                    key={hmo}
                    className="rounded-xl bg-black/20 px-4 py-2 text-[14px] font-semibold text-white"
                  >
                    {hmo}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-4 rounded-[24px] bg-[#FAF7F2] p-6 text-[#1F2421] sm:p-7 lg:col-span-5">
              <span
                className="inline-flex w-fit rounded-full px-3.5 py-1 text-[12px] font-semibold"
                style={{
                  backgroundColor: 'var(--clinic-accent-soft)',
                  color: '#5E2410',
                }}
              >
                New Patient Special
              </span>
              <h3 className="dc-font-display text-[22px] font-semibold leading-[28px] text-[#1F2421] md:text-[24px]">
                Exam + Cleaning Package
              </h3>
              <p
                className="dc-font-mono text-[30px] font-semibold leading-[36px] tabular-nums"
                style={{ color: 'var(--clinic-primary)' }}
              >
                ₱1,200
              </p>
              <p className="text-[15px] leading-[22px] text-[#4A524D] text-pretty">
                Includes comprehensive oral exam, gentle ultrasonic cleaning, low-dose digital
                X-rays, and a written treatment plan.
              </p>
              <LandingPillButton
                to={signupPath}
                variant="primary"
                size="md"
                trailingIcon={<ArrowRight className="h-4 w-4" />}
                className="w-full sm:w-fit"
              >
                Claim New Patient Offer
              </LandingPillButton>
            </div>
          </div>
        </section>

        {/* 7. Clinic Experience & Modern Comfort Technology */}
        <section
          id="technology"
          className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 lg:px-12 lg:py-16"
        >
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:col-span-6">
              <div className="col-span-2 overflow-hidden rounded-[24px] border border-[#DDD5C9] bg-[#F2ECE4]">
                <img
                  src="/landing-assets/family/img-09.webp"
                  alt={`Modern dental suite with 3D intraoral scanner at ${clinic.name}`}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
              <div className="overflow-hidden rounded-[20px] border border-[#DDD5C9] bg-[#F2ECE4]">
                <img
                  src="/landing-assets/family/img-10.webp"
                  alt={`Calm family waiting lounge at ${clinic.name}`}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
              <div className="overflow-hidden rounded-[20px] border border-[#DDD5C9] bg-[#F2ECE4]">
                <img
                  src="/landing-assets/family/img-11.webp"
                  alt={`Low-dose 3D CBCT digital imaging room at ${clinic.name}`}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
              </div>
            </div>

            <div className="flex flex-col gap-5 lg:col-span-6">
              <div>
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                  style={{ color: 'var(--clinic-primary)' }}
                >
                  Comfort-First Technology
                </span>
                <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#1F2421] md:text-[32px] md:leading-[38px]">
                  Modern tools that make visits quieter, faster, and painless
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {COMFORT_TECHNOLOGIES.map((tech) => (
                  <div
                    key={tech.title}
                    className="rounded-[20px] border border-[#DDD5C9] bg-white p-4"
                  >
                    <h3 className="text-[17px] font-semibold leading-6 text-[#1F2421]">
                      {tech.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[21px] text-[#4A524D]">
                      {tech.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 8. Native FAQ Accordion */}
        <section id="faq" className="border-y border-[#DDD5C9] bg-[#F2ECE4] py-12 lg:py-16">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-4 sm:px-6 lg:grid-cols-12 lg:gap-10 lg:px-12">
            <div className="flex flex-col gap-3 lg:col-span-4">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-wider"
                style={{ color: 'var(--clinic-primary)' }}
              >
                Patient FAQ
              </span>
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#1F2421] md:text-[32px] md:leading-[38px]">
                Common questions before you visit
              </h2>
              <p className="text-[15px] leading-[22px] text-[#4A524D]">
                Still unsure? Call or text our front desk anytime.
              </p>
              {clinicPhone ? (
                <a
                  href={`tel:${clinicPhone}`}
                  className="dc-font-mono mt-1 inline-flex min-h-[44px] w-fit items-center gap-2 rounded-full border border-[#DDD5C9] bg-white px-4 py-2 text-[14px] font-medium text-[#1F2421] transition-colors hover:border-[var(--clinic-primary)]"
                >
                  <Phone className="h-4 w-4 text-[#4A524D]" aria-hidden="true" />
                  <span>{clinicPhone}</span>
                </a>
              ) : null}
            </div>

            <div className="lg:col-span-8">
              <LandingAccordionGroup items={faqItems} groupName="family-faq" />
            </div>
          </div>
        </section>

        {/* 9. Location, Clinic Hours & Contact */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          ctaLabel="Book Appointment"
          className="bg-[#FAF7F2]"
        />

        {/* Final CTA Banner */}
        <section className="bg-[#FAF7F2] pb-16 lg:pb-20">
          <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-12">
            <div
              className="rounded-[28px] px-6 py-10 text-white sm:px-10 lg:flex lg:items-center lg:justify-between lg:gap-8 lg:px-12"
              style={{ backgroundColor: 'var(--clinic-primary)' }}
            >
              <div className="max-w-2xl space-y-2">
                <h2 className="dc-font-display text-[24px] font-semibold leading-[30px] text-white md:text-[32px] md:leading-[38px]">
                  Ready for gentle, unhurried dental care?
                </h2>
                <p className="text-[15px] leading-[22px] text-white/90 md:text-[17px] md:leading-[26px]">
                  Register online with {clinic.name} to book your family visit and complete your
                  privacy-protected intake in minutes.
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
                  Book Appointment
                </LandingPillButton>
                <LandingPillButton
                  to={loginPath}
                  variant="outline"
                  size="lg"
                  className="w-full border-white/40 text-white hover:bg-white/10 sm:w-auto"
                >
                  Sign in
                </LandingPillButton>
              </div>
            </div>
          </div>
        </section>
      </main>

      <LandingFooter
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/family/logo.webp'}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        contactInfo={landing.contact_info}
        hasMobileStickyCta
      />

      <LandingMobileStickyCta
        signupPath={signupPath}
        ctaLabel="Book Appointment"
        phone={clinicPhone}
      />
    </div>
  )
}

export default FamilyGeneralTemplate
