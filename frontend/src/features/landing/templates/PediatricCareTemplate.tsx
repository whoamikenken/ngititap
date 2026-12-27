import {
  ArrowRight,
  Award,
  Baby,
  BadgeCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  HeartHandshake,
  ShieldCheck,
  Smile,
  Sparkles,
  Star,
  Sun,
} from 'lucide-react'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
import type { LandingFaqItem, LandingNavLink, LandingTemplateProps } from '../components/types'

interface AgeStageGuide {
  id: 'ages-1-3' | 'ages-4-7' | 'ages-8-12'
  ageRange: string
  tabTitle: string
  summary: string
  visitDuration: string
  checklist: readonly string[]
  parentPrepTip: string
}

const AGE_STAGE_GUIDES: readonly AgeStageGuide[] = [
  {
    id: 'ages-1-3',
    ageRange: 'Ages 1–3',
    tabTitle: 'Ages 1–3 · First Tooth & Lap Exam',
    summary: 'Cozy knee-to-knee exams and gentle parent brushing habits from the very first tooth.',
    visitDuration: '25–30 mins',
    checklist: [
      'Warm knee-to-knee exam while your child stays comfortably nestled in your lap.',
      'Gentle check of emerging primary teeth, gums, and early bite alignment.',
      'Practical brushing, fluoride-safety, and bedtime feeding guidance for parents.',
    ],
    parentPrepTip:
      'Schedule right after nap time and bring a favorite plush toy or comfort blanket.',
  },
  {
    id: 'ages-4-7',
    ageRange: 'Ages 4–7',
    tabTitle: 'Ages 4–7 · Cavity Shield & Happy Brushing',
    summary: 'Playful tell-show-do checkups, gentle cleanings, and painless fluoride protection.',
    visitDuration: '30–40 mins',
    checklist: [
      'Child-paced introduction to the "tooth counter" mirror and tickly polishing brush.',
      'Gentle cleaning plus quick remineralizing fluoride varnish to strengthen enamel.',
      'Positive brushing milestone coaching and brave-visit celebration.',
    ],
    parentPrepTip:
      'Talk positively about "counting and shining your teeth" so the visit feels like a fun adventure.',
  },
  {
    id: 'ages-8-12',
    ageRange: 'Ages 8–12',
    tabTitle: 'Ages 8–12 · Growing Smiles & Sealants',
    summary: 'Molar sealants, mixed-dentition tracking, and early spacing checks for growing jaws.',
    visitDuration: '30–45 mins',
    checklist: [
      'Digital charting of incoming permanent teeth and gentle jaw-space monitoring.',
      'Painless pit-and-fissure sealants to shield deep grooves on newly erupted back molars.',
      'Independent brushing, flossing, and sports-safety tips tailored for school-age kids.',
    ],
    parentPrepTip:
      'Include any loose baby teeth, sports routines, or allergy updates during online guardian intake.',
  },
]

const SERVICE_CARD_THEMES = [
  {
    surface: 'bg-[#FEF3C7] text-[#152238] border-[#FDE68A]',
    muted: 'text-[#3E4C63]',
    link: 'text-[#152238]',
    icon: Baby,
  },
  {
    surface: 'bg-[#E3F5EC] text-[#134732] border-[#CBEAD9]',
    muted: 'text-[#1E5940]',
    link: 'text-[#134732]',
    icon: ShieldCheck,
  },
  {
    surface: 'bg-[#FCE8E8] text-[#6E1818] border-[#F8D0D0]',
    muted: 'text-[#7F2727]',
    link: 'text-[#6E1818]',
    icon: Sparkles,
  },
  {
    surface: 'bg-white text-[#152238] border-[#D6E2F0]',
    muted: 'text-[#3E4C63]',
    link: 'text-[var(--clinic-primary)]',
    icon: Smile,
  },
] as const

const PEDIATRIC_DENTISTS = [
  {
    name: 'Dr. Bea Bautista, DMD',
    credentials: 'PPDS Fellow · Ages 1–12',
    bio: '12 years turning nervous first-timers into excited repeat visitors.',
    photo: '/landing-assets/pediatric/img-03.webp',
    alt: 'Dr. Bea Bautista, Lead Pediatric Dentist',
  },
  {
    name: 'Dr. Gabriela Cruz, DMD',
    credentials: 'UP Manila · Preventive & Teen',
    bio: 'Specializes in painless cavity care, sealants, and teen sports dentistry.',
    photo: '/landing-assets/pediatric/img-04.webp',
    alt: 'Dr. Gabriela Cruz, Teen and Preventive Dentist',
  },
  {
    name: 'Dr. Daniel Villanueva, DMD',
    credentials: 'Early Growth & Aligners',
    bio: 'Guides healthy jaw growth and teen clear aligners with 3D digital scans.',
    photo: '/landing-assets/pediatric/img-05.webp',
    alt: 'Dr. Daniel Villanueva, Pediatric Orthodontist',
  },
] as const

const HAPPY_SMILES_CASES = [
  {
    title: 'Early Crowding (Age 13)',
    quote:
      '“No metal brackets needed and our son never missed school for emergencies.” — Mom of Mateo',
    afterBadge: 'After · Teen Aligners',
    photo: '/landing-assets/pediatric/img-06.webp',
    alt: 'Before and after teen clear aligner treatment',
  },
  {
    title: 'Sports Chip Bonding',
    quote:
      '“They fixed my daughter’s chipped front tooth the same afternoon—completely seamless.” — Dad of Maya',
    afterBadge: 'After · 1 Visit',
    photo: '/landing-assets/pediatric/img-07.webp',
    alt: 'Before and after teen chipped tooth bonding',
  },
  {
    title: 'Teen Ceramic Braces (Age 14)',
    quote:
      '“Tooth-colored brackets gave our teen total confidence for school photos.” — Mom of Chloe',
    afterBadge: 'After · 15 Mos',
    photo: '/landing-assets/pediatric/img-08.webp',
    alt: 'Before and after teen ceramic braces',
  },
] as const

const PARENT_REVIEWS = [
  {
    quote:
      '“Ceiling cartoons + prize tokens worked magic! Zero tears on our toddler’s first checkup.”',
    author: '★★★★★ · Bea S. · Google Review',
    tone: 'bg-[#FEF3C7] text-[#152238]',
  },
  {
    quote:
      '“They accepted our Maxicare dependent card for both kids’ cleanings and sealants.”',
    author: '★★★★★ · Carlo M. · Facebook Review',
    tone: 'bg-[#E3F5EC] text-[#134732]',
  },
  {
    quote: '“The sensory-friendly room helped my son feel completely calm and safe.”',
    author: '★★★★★ · Dianne R. · Google Review',
    tone: 'bg-[#FCE8E8] text-[#6E1818]',
  },
] as const

const ACCEPTED_HMOS = [
  'Maxicare',
  'Medicard',
  'Intellicare',
  'PhilCare',
  '0% Card Installment',
] as const

const FACILITY_SLIDES = [
  {
    src: '/landing-assets/pediatric/img-09.webp',
    alt: 'Sensory-friendly pediatric dental room',
    caption: '1 / 3 · Sensory-Friendly Suite',
  },
  {
    src: '/landing-assets/pediatric/img-10.webp',
    alt: 'Kid-sized digital scanner and gentle treatment chair',
    caption: '2 / 3 · Kid-Sized Digital Scanner',
  },
  {
    src: '/landing-assets/pediatric/img-11.webp',
    alt: 'Warm family waiting lounge with playful seating',
    caption: '3 / 3 · Family Waiting Lounge',
  },
] as const

const STUDIO_COMFORT_FEATURES = [
  {
    title: 'Kid-Sized Digital Scanners',
    description: 'Tiny camera wand replaces messy impression molds.',
  },
  {
    title: 'Ultra-Low-Dose X-Rays',
    description: 'Quick, safe digital sensors sized for little mouths.',
  },
  {
    title: 'Painless & Sensory Rooms',
    description: 'Dimmed lighting, headphones, and gentle numbing gel.',
  },
  {
    title: 'Playful Waiting Area',
    description: 'Storybook nook, wooden toys, and prize wall tokens.',
  },
] as const

export function PediatricCareTemplate({
  clinic,
  landing,
  monogram,
  signupPath,
  loginPath,
}: LandingTemplateProps) {
  const [activeStageId, setActiveStageId] = useState<AgeStageGuide['id']>('ages-1-3')
  const [slideIdx, setSlideIdx] = useState(0)
  const tabGroupId = useId()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % AGE_STAGE_GUIDES.length
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + AGE_STAGE_GUIDES.length) % AGE_STAGE_GUIDES.length
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = AGE_STAGE_GUIDES.length - 1
    }

    if (nextIndex !== null) {
      event.preventDefault()
      const nextStage = AGE_STAGE_GUIDES[nextIndex]
      setActiveStageId(nextStage.id)
      tabRefs.current[nextIndex]?.focus()
    }
  }

  function moveSlide(delta: number) {
    setSlideIdx((prev) => (prev + delta + FACILITY_SLIDES.length) % FACILITY_SLIDES.length)
  }

  const activeStage =
    AGE_STAGE_GUIDES.find((stage) => stage.id === activeStageId) ?? AGE_STAGE_GUIDES[0]
  const activeSlide = FACILITY_SLIDES[slideIdx] ?? FACILITY_SLIDES[0]
  const hasAbout = Boolean(landing.about_text?.trim())
  const hasServices = landing.services.length > 0
  const notationLabel = (clinic.default_tooth_notation || 'fdi').toUpperCase()

  const navLinks: LandingNavLink[] = [
    { label: 'Age guide', href: '#age-guide' },
    ...(hasServices ? [{ label: 'Services', href: '#services' }] : []),
    ...(landing.show_doctors_section ? [{ label: 'Dentists', href: '#dentists' }] : []),
    { label: 'Reviews', href: '#reviews' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Hours', href: '#contact' },
  ]

  const parentFaqItems: LandingFaqItem[] = [
    {
      id: 'pediatric-first-visit',
      question: 'When should my child have their first dental visit?',
      answer: `Pediatric dental guidelines recommend scheduling a first checkup by age 1 or within six months after the first tooth appears. Early visits at ${clinic.name} are brief, gentle, and focused on parent coaching and comfort.`,
    },
    {
      id: 'pediatric-parent-room',
      question: 'Can I stay right beside my child during the appointment?',
      answer:
        'Yes—parents and guardians are always welcome chairside. For infants and toddlers, we often perform gentle knee-to-knee exams so your little one can stay right in your lap.',
    },
    {
      id: 'pediatric-hmo',
      question: 'How do dependent HMO claims work?',
      answer:
        'Bring your child’s Maxicare, Medicard, Intellicare, or PhilCare card and we handle dependent LOA verification right at the front desk.',
    },
    {
      id: 'pediatric-guardian-intake',
      question: 'How do guardian consent and allergy alerts work during registration?',
      answer: `When you register online for ${clinic.name}, you can enter guardian details and any food, latex, or medication allergies under Philippine RA 10173 privacy protection so our care team sees safety alerts before your child enters the room.`,
    },
  ]

  return (
    <div
      data-landing-template="pediatric_care"
      className="min-h-screen bg-[#FFFDF6] text-[#152238]"
    >
      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/pediatric/logo.webp'}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Pediatric dental care"
        ctaLabel="Book child's visit"
        loginLabel="Sign in"
        monogramShape="rounded-full"
        phone={landing.contact_info.phone}
      />

      <main id="top">
        {/* 1. Warm Split Pediatric Hero with Butter-Framed Photography */}
        <section className="mx-auto max-w-[1280px] px-5 py-8 sm:px-8 lg:px-12 lg:py-16">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            {/* Hero Photography — below copy on mobile, left on desktop (matches Stitch) */}
            <div className="order-2 lg:order-1 lg:col-span-6">
              <div className="overflow-hidden rounded-[28px] border-4 border-[#FEF3C7] bg-[#F3F7FC]">
                <img
                  src="/landing-assets/pediatric/img-02.webp"
                  alt={`Gentle pediatric dentist showing a smiling child a dental mirror at ${clinic.name}`}
                  loading="eager"
                  className="aspect-[4/3] w-full object-cover"
                />
              </div>
            </div>

            {/* Hero Copy */}
            <div className="order-1 flex flex-col gap-5 lg:order-2 lg:col-span-6">
              <div className="inline-flex w-fit items-center gap-2 rounded-full bg-[#FEF3C7] px-4 py-1.5 text-[#152238]">
                <Sun
                  className="h-4 w-4 shrink-0"
                  style={{ color: 'var(--clinic-accent)' }}
                  aria-hidden="true"
                />
                <span className="text-[13px] font-bold">
                  Gentle, Tear-Free Visits · Ages 1–12+
                </span>
              </div>

              <h1 className="dc-font-display text-[32px] font-semibold leading-[38px] tracking-[-0.25px] text-[#152238] text-balance md:text-[50px] md:leading-[56px]">
                {landing.hero_title || clinic.name}
              </h1>

              {landing.hero_subtitle ? (
                <p className="max-w-prose text-[15px] leading-[24px] text-[#3E4C63] text-pretty md:text-[17px] md:leading-[26px]">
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
                  Book a Gentle First Visit
                </LandingPillButton>

                <LandingPillButton
                  href="#age-guide"
                  variant="secondary"
                  size="lg"
                  className="w-full sm:w-auto"
                >
                  Explore Age Guide
                </LandingPillButton>
              </div>
            </div>
          </div>
        </section>

        {/* 2. Pediatric Trust Signals Bar */}
        <section
          aria-label="Pediatric trust signals"
          className="border-y border-[#D6E2F0] bg-[#F3F7FC]"
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-2 items-center gap-5 px-5 py-5 sm:px-8 lg:grid-cols-4 lg:gap-6 lg:px-12">
            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Star
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              />
              <div>
                <p className="text-[15px] font-bold text-[#152238] tabular-nums sm:text-[17px]">
                  4.9 ★ Google Rating
                </p>
                <p className="text-[12px] text-[#3E4C63]">520+ happy parent reviews</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <BadgeCheck
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              <div>
                <p className="text-[15px] font-bold text-[#152238] tabular-nums sm:text-[17px]">
                  12+ Years Pediatric Care
                </p>
                <p className="text-[12px] text-[#3E4C63]">Ages 1 to 16 specialists</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Award
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              <div>
                <p className="text-[15px] font-bold text-[#152238] sm:text-[17px]">
                  PPDS &amp; PDA Certified
                </p>
                <p className="text-[12px] text-[#3E4C63]">RA 10173 guardian intake</p>
              </div>
            </div>

            <div className="flex items-center">
              <span className="inline-flex items-center gap-2 rounded-full bg-[#E3F5EC] px-3.5 py-2 text-[12px] font-bold text-[#134732]">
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

        {/* 3. Interactive First Visit Guide — Ages 1 to 12 (Preserved role="tablist" contract) */}
        <section id="age-guide" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
          <div className="mx-auto max-w-2xl text-center">
            <p className="dc-font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[#3E4C63]">
              Parent Milestone Guide
            </p>
            <h2 className="dc-font-display mt-1 text-[26px] font-semibold leading-[32px] text-[#152238] md:text-[34px] md:leading-[40px]">
              First Visit Guide — Ages 1 to 12
            </h2>
            <p className="mt-2 text-[15px] leading-[22px] text-[#3E4C63]">
              Select your child’s age stage to see how we tailor pacing, preventive care, and visit
              preparation.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Pediatric first visit age stages"
            className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-3"
          >
            {AGE_STAGE_GUIDES.map((stage, index) => {
              const isSelected = stage.id === activeStage.id
              const tabId = `${tabGroupId}-tab-${stage.id}`
              const panelId = `${tabGroupId}-panel-${stage.id}`

              return (
                <button
                  key={stage.id}
                  ref={(el) => {
                    tabRefs.current[index] = el
                  }}
                  id={tabId}
                  type="button"
                  role="tab"
                  tabIndex={isSelected ? 0 : -1}
                  aria-selected={isSelected}
                  aria-controls={panelId}
                  data-component-type="card"
                  data-component-variant="interactive"
                  onClick={() => setActiveStageId(stage.id)}
                  onKeyDown={(event) => handleTabKeyDown(event, index)}
                  className={`flex min-h-[44px] flex-col justify-between gap-2.5 rounded-[24px] border-2 p-5 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2 ${
                    isSelected
                      ? 'bg-white shadow-sm'
                      : 'border-[#D6E2F0] bg-[#F3F7FC] hover:bg-[#E7F0FA]'
                  }`}
                  style={isSelected ? { borderColor: 'var(--clinic-primary)' } : undefined}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-full px-3 py-1 text-[12px] font-bold ${
                        isSelected ? 'text-white' : 'bg-[#FEF3C7] text-[#152238]'
                      }`}
                      style={isSelected ? { backgroundColor: 'var(--clinic-primary)' } : undefined}
                    >
                      {stage.ageRange}
                    </span>
                    <span className="dc-font-mono text-[12px] font-medium text-[#3E4C63]">
                      {stage.visitDuration}
                    </span>
                  </div>
                  <p className="text-[16px] font-bold leading-6 text-[#152238]">{stage.tabTitle}</p>
                  <p className="text-[14px] leading-5 text-[#3E4C63]">{stage.summary}</p>
                </button>
              )
            })}
          </div>

          <div
            id={`${tabGroupId}-panel-${activeStage.id}`}
            role="tabpanel"
            aria-labelledby={`${tabGroupId}-tab-${activeStage.id}`}
            className="mt-5 rounded-[28px] border border-[#D6E2F0] bg-white p-6 sm:p-8"
          >
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="dc-font-display text-[22px] font-semibold leading-[28px] text-[#152238]">
                    {activeStage.tabTitle}
                  </h3>
                  <span className="dc-font-mono rounded-full bg-[#F3F7FC] px-3 py-1 text-[12px] font-medium text-[#3E4C63]">
                    Typical visit: {activeStage.visitDuration}
                  </span>
                </div>

                <ul className="space-y-2.5">
                  {activeStage.checklist.map((item) => (
                    <li
                      key={item}
                      className="flex items-start gap-2.5 text-[15px] leading-[22px] text-[#3E4C63]"
                    >
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        style={{ color: 'var(--clinic-primary)' }}
                        aria-hidden="true"
                      />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="flex flex-col justify-between gap-4 rounded-[20px] bg-[#FEF3C7] p-5 lg:col-span-5">
                <div className="space-y-1.5">
                  <p className="text-[12px] font-bold uppercase tracking-[0.12em] text-[#152238]">
                    Calm parent prep tip
                  </p>
                  <p className="text-[15px] leading-[22px] text-[#152238]">
                    {activeStage.parentPrepTip}
                  </p>
                </div>
                <div>
                  <LandingPillButton
                    to={signupPath}
                    variant="primary"
                    size="md"
                    trailingIcon={<ArrowRight className="h-4 w-4" />}
                    className="w-full sm:w-auto"
                  >
                    Prepare your child’s visit
                  </LandingPillButton>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4. Services Overview (Stitch Colorful Kid-Friendly Grid) */}
        {hasServices ? (
          <section id="services" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
            <div className="mx-auto mb-8 max-w-2xl text-center md:mb-10">
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#152238] md:text-[34px] md:leading-[40px]">
                Kid-friendly dental care at every age
              </h2>
              <p className="mt-2 text-[15px] text-[#3E4C63]">
                Clear Philippine Peso pricing with gentle &ldquo;tell-show-do&rdquo; visits.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
              {landing.services.map((service, index) => {
                const cardTheme = SERVICE_CARD_THEMES[index % SERVICE_CARD_THEMES.length]
                const Icon = cardTheme.icon

                return (
                  <article
                    key={`${service.name}-${index}`}
                    className={`flex flex-col justify-between gap-4 rounded-[24px] border p-5 sm:p-6 ${cardTheme.surface}`}
                  >
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <Icon className="h-6 w-6 shrink-0" aria-hidden="true" />
                        <span className="text-[14px] font-bold tabular-nums">
                          {service.duration_minutes} mins
                        </span>
                      </div>
                      <h3 className="dc-font-display text-[20px] font-semibold leading-[26px]">
                        {service.name}
                      </h3>
                      <p className={`text-[15px] leading-[22px] ${cardTheme.muted}`}>
                        {service.description}
                      </p>
                    </div>

                    <Link
                      to={signupPath}
                      className={`w-fit text-[14px] font-bold underline underline-offset-4 transition-opacity hover:opacity-80 ${cardTheme.link}`}
                    >
                      Book child&apos;s visit
                    </Link>
                  </article>
                )
              })}
            </div>
          </section>
        ) : null}

        {/* Optional About Clinic Band */}
        {hasAbout ? (
          <section id="about" className="mx-auto max-w-[1280px] px-5 pb-12 sm:px-8 lg:px-12">
            <div className="rounded-[28px] border border-[#D6E2F0] bg-white p-6 sm:p-8">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div className="max-w-3xl space-y-2">
                  <p className="dc-font-mono text-[12px] font-semibold uppercase tracking-[0.14em] text-[#3E4C63]">
                    About {clinic.name}
                  </p>
                  <p className="text-[15px] leading-[25px] text-[#3E4C63] md:text-[17px]">
                    {landing.about_text}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="dc-font-mono rounded-full bg-[#F3F7FC] px-3 py-1.5 text-[12px] font-semibold text-[#152238]">
                    {notationLabel} digital charting
                  </span>
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E3F5EC] px-3 py-1.5 text-[12px] font-semibold text-[#134732]">
                    <HeartHandshake className="h-3.5 w-3.5" aria-hidden="true" />
                    Parent-beside-chair policy
                  </span>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* 5. Meet our Kid-Loving Dentists (Toggled by show_doctors_section) */}
        {landing.show_doctors_section ? (
          <section id="dentists" className="border-y border-[#D6E2F0] bg-[#F3F7FC]">
            <div className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
              <div className="mx-auto mb-8 max-w-2xl text-center md:mb-10">
                <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#152238] md:text-[34px] md:leading-[40px]">
                  Meet our kid-loving dentists
                </h2>
                <p className="mt-2 text-[15px] text-[#3E4C63]">
                  Trained in child psychology and sensory-friendly care so every child feels brave.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-8">
                {PEDIATRIC_DENTISTS.map((dentist) => (
                  <article
                    key={dentist.name}
                    className="overflow-hidden rounded-[24px] border border-[#D6E2F0] bg-white"
                  >
                    <img
                      src={dentist.photo}
                      alt={dentist.alt}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover object-top"
                    />
                    <div className="flex flex-col gap-1.5 p-5 sm:p-6">
                      <h3
                        className="dc-font-display text-[20px] font-semibold leading-[26px]"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        {dentist.name}
                      </h3>
                      <p
                        className="text-[13px] font-bold"
                        style={{ color: 'var(--clinic-accent)' }}
                      >
                        {dentist.credentials}
                      </p>
                      <p className="text-[15px] leading-[22px] text-[#3E4C63]">{dentist.bio}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* 6. Happy Smiles Gallery & Parent Reviews */}
        <section id="reviews" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
          <div className="mb-8 flex flex-col justify-between gap-3 md:mb-10 md:flex-row md:items-end">
            <div>
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#152238] md:text-[34px] md:leading-[40px]">
                Happy smiles &amp; parent reviews
              </h2>
              <p className="mt-1 text-[15px] text-[#3E4C63]">
                Real results and Google/Facebook feedback from families.
              </p>
            </div>
            <span
              className="text-[15px] font-bold"
              style={{ color: 'var(--clinic-primary)' }}
            >
              4.9 ★ Google &amp; Facebook
            </span>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-5 md:mb-8 md:grid-cols-3 lg:gap-6">
            {HAPPY_SMILES_CASES.map((item) => (
              <article
                key={item.title}
                className="overflow-hidden rounded-[24px] border border-[#D6E2F0] bg-white"
              >
                <div className="relative">
                  <img
                    src={item.photo}
                    alt={item.alt}
                    loading="lazy"
                    className="aspect-[16/9] w-full object-cover"
                  />
                  <span className="absolute bottom-3 left-3 rounded-full bg-[#FFFDF6]/90 px-3 py-1 text-[12px] font-bold text-[#152238]">
                    Before
                  </span>
                  <span
                    className="absolute right-3 bottom-3 rounded-full border border-[#D6E2F0] bg-[#FFFDF6]/95 px-3 py-1 text-[12px] font-bold"
                    style={{ color: 'var(--clinic-primary)' }}
                  >
                    {item.afterBadge}
                  </span>
                </div>
                <div className="p-5 sm:p-6">
                  <h3 className="text-[18px] font-bold leading-[24px] text-[#152238]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-[15px] leading-[22px] text-[#3E4C63]">{item.quote}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-6">
            {PARENT_REVIEWS.map((review) => (
              <blockquote key={review.author} className={`rounded-[24px] p-5 sm:p-6 ${review.tone}`}>
                <p className="text-[15px] leading-[22px]">{review.quote}</p>
                <footer className="mt-3 text-[13px] font-bold">{review.author}</footer>
              </blockquote>
            ))}
          </div>
        </section>

        {/* 7. Accepted HMOs & 0% Installment Plans */}
        <section
          id="insurance"
          className="text-white"
          style={{
            background:
              'linear-gradient(145deg, var(--clinic-primary) 0%, var(--clinic-primary-deep) 100%)',
          }}
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-center gap-8 px-5 py-12 sm:px-8 lg:grid-cols-12 lg:gap-10 lg:px-12 lg:py-16">
            <div className="flex flex-col gap-4 lg:col-span-7">
              <span className="text-[13px] font-bold uppercase tracking-[0.12em] text-white/85">
                HMO &amp; Parent Specials
              </span>
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-white md:text-[34px] md:leading-[40px]">
                Accepted HMOs &amp; 0% installment plans
              </h2>
              <p className="max-w-xl text-[15px] leading-[22px] text-white/90">
                We process dependent HMO LOAs at reception and offer 0% installments for teen
                aligners.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {ACCEPTED_HMOS.map((hmo) => (
                  <span
                    key={hmo}
                    className="rounded-full border border-white/15 bg-white/15 px-4 py-2 text-[14px] font-bold text-white"
                  >
                    {hmo}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-[28px] bg-[#FFFDF6] p-6 text-[#152238] sm:p-7 lg:col-span-5">
              <span className="inline-flex w-fit rounded-full bg-[#FEF3C7] px-3.5 py-1 text-[13px] font-bold text-[#152238]">
                First Visit Special
              </span>
              <h3 className="dc-font-display text-[24px] font-semibold leading-[30px] text-[#152238]">
                Kids Happy Visit + Cleaning
              </h3>
              <p
                className="dc-font-display text-[34px] font-semibold leading-none tabular-nums"
                style={{ color: 'var(--clinic-primary)' }}
              >
                ₱1,000
              </p>
              <p className="text-[15px] leading-[22px] text-[#3E4C63]">
                Includes gentle checkup, tickle-brush cleaning, fluoride varnish, and a prize token.
              </p>
              <div className="pt-1">
                <LandingPillButton
                  to={signupPath}
                  variant="primary"
                  size="md"
                  className="w-full sm:w-auto"
                >
                  Claim Happy Visit Offer
                </LandingPillButton>
              </div>
            </div>
          </div>
        </section>

        {/* 8. Built for Calm, Tear-Free Visits (Interactive Facility Carousel) */}
        <section id="technology" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="flex flex-col gap-3 lg:col-span-6">
              <div className="relative overflow-hidden rounded-[28px] border-4 border-[#FEF3C7] bg-[#F3F7FC]">
                <img
                  src={activeSlide.src}
                  alt={activeSlide.alt}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-[#D6E2F0] bg-[#FFFDF6]/90 px-4 py-2.5 backdrop-blur-sm">
                  <span className="text-[13px] font-bold text-[#152238]">
                    {activeSlide.caption}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moveSlide(-1)}
                      aria-label="Previous facility photo"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#D6E2F0] bg-white text-[#152238] transition-colors hover:border-[#152238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)]"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSlide(1)}
                      aria-label="Next facility photo"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#D6E2F0] bg-white text-[#152238] transition-colors hover:border-[#152238] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)]"
                    >
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-center gap-2">
                {FACILITY_SLIDES.map((slide, idx) => (
                  <button
                    key={slide.src}
                    type="button"
                    onClick={() => setSlideIdx(idx)}
                    aria-label={`View facility photo ${idx + 1}`}
                    aria-pressed={idx === slideIdx}
                    className={`h-2 rounded-full transition-all ${
                      idx === slideIdx ? 'w-6' : 'w-2 bg-[#D6E2F0]'
                    }`}
                    style={
                      idx === slideIdx ? { backgroundColor: 'var(--clinic-primary)' } : undefined
                    }
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-5 lg:col-span-6">
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#152238] md:text-[34px] md:leading-[40px]">
                Built for calm, tear-free visits
              </h2>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {STUDIO_COMFORT_FEATURES.map((feature) => (
                  <div
                    key={feature.title}
                    className="rounded-[20px] border border-[#D6E2F0] bg-white p-4"
                  >
                    <h3 className="text-[17px] font-bold leading-[24px] text-[#152238]">
                      {feature.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[22px] text-[#3E4C63]">
                      {feature.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 9. Parent FAQ Accordion */}
        <section id="faq" className="border-y border-[#D6E2F0] bg-[#F3F7FC]">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-5 py-12 sm:px-8 lg:grid-cols-12 lg:gap-10 lg:px-12 lg:py-16">
            <div className="flex flex-col gap-2 lg:col-span-4">
              <h2 className="dc-font-display text-[26px] font-semibold leading-[32px] text-[#152238] md:text-[34px] md:leading-[40px]">
                Parent questions
              </h2>
              <p className="text-[15px] text-[#3E4C63]">
                Everything to know before your child&apos;s visit at {clinic.name}.
              </p>
            </div>
            <div className="lg:col-span-8">
              <LandingAccordionGroup groupName="pediatric-faq" items={parentFaqItems} />
            </div>
          </div>
        </section>

        {/* 10. Location & Clinic Hours */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          hoursHeading="Clinic hours"
          contactHeading="Family clinic contact"
          ctaLabel="Book a Gentle First Visit"
          className="bg-[#FFFDF6]"
        />
      </main>

      <LandingFooter
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/pediatric/logo.webp'}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        contactInfo={landing.contact_info}
        hasMobileStickyCta
      />

      <LandingMobileStickyCta
        signupPath={signupPath}
        ctaLabel="Book first visit"
        callLabel="Call"
        phone={landing.contact_info.phone}
      />
    </div>
  )
}

export default PediatricCareTemplate
