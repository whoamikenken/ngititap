import {
  ArrowRight,
  Award,
  Baby,
  CalendarClock,
  CheckCircle2,
  HeartHandshake,
  MapPin,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  Users,
} from 'lucide-react'
import { type KeyboardEvent, useId, useRef, useState } from 'react'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingPillButton } from '../components/LandingPillButton'
import { LandingServiceCard } from '../components/LandingServiceCard'
import type { LandingFaqItem, LandingNavLink, LandingTemplateProps } from '../components/types'

interface AgeStageGuide {
  id: 'ages-1-3' | 'ages-4-7' | 'ages-8-12'
  ageRange: string
  shortTitle: string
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
    shortTitle: 'First Tooth & Lap Exam',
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
    shortTitle: 'Cavity Shield & Happy Brushing',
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
    shortTitle: 'Growing Smiles & Sealants',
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

const COMFORT_PILLARS = [
  {
    id: 'tell-show-do',
    title: 'Tell-Show-Do Pacing',
    description:
      'We explain each step in friendly words, show how gentle tools feel on a finger, and move at your child’s pace.',
    tone: 'primary' as const,
    icon: Smile,
  },
  {
    id: 'parent-beside-chair',
    title: 'Parent-Beside-Chair Policy',
    description:
      'Parents and guardians are always welcome right beside the dental chair so children feel calm and supported.',
    tone: 'accent' as const,
    icon: Users,
  },
  {
    id: 'allergy-safety',
    title: 'Allergy-First Pediatric Safety',
    description:
      'Food, latex, and medication allergies plus guardian details are captured in Zone 2 intake and highlighted for every visit.',
    tone: 'primary' as const,
    icon: ShieldAlert,
  },
  {
    id: 'milestone-rewards',
    title: 'Positive Milestone Rewards',
    description:
      'Encouraging praise and gentle milestone celebrations build lifelong confidence around routine dental checkups.',
    tone: 'accent' as const,
    icon: Award,
  },
] as const

const SERVICE_ICONS = [Baby, ShieldCheck, Sparkles, Smile] as const

export function PediatricCareTemplate({
  clinic,
  landing,
  monogram,
  signupPath,
  loginPath,
}: LandingTemplateProps) {
  const [activeStageId, setActiveStageId] = useState<AgeStageGuide['id']>('ages-1-3')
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

  const activeStage =
    AGE_STAGE_GUIDES.find((stage) => stage.id === activeStageId) ?? AGE_STAGE_GUIDES[0]
  const hasAbout = Boolean(landing.about_text?.trim())
  const hasServices = landing.services.length > 0
  const primaryHours = landing.clinic_hours[0] ?? null
  const notationLabel = (clinic.default_tooth_notation || 'fdi').toUpperCase()

  const navLinks: LandingNavLink[] = [
    { label: 'Age guide', href: '#age-guide' },
    { label: 'Comfort', href: '#comfort' },
    ...(hasServices ? [{ label: 'Treatments', href: '#services' }] : []),
    { label: 'Parent FAQ', href: '#faq' },
    { label: 'Hours & visit', href: '#contact' },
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
      id: 'pediatric-nervous',
      question: 'What if my child feels shy or nervous at the dentist?',
      answer:
        'We never rush a child. Our team uses calm tell-show-do pacing, lets children explore friendly instruments first, and celebrates small comfort steps so trust builds naturally.',
    },
    {
      id: 'pediatric-guardian-intake',
      question: 'How do guardian consent and allergy alerts work during registration?',
      answer: `When you register online for ${clinic.name}, you can enter guardian details and any food, latex, or medication allergies under Philippine RA 10173 privacy protection so our care team sees safety alerts before your child even enters the room.`,
    },
  ]

  const parentVoices = [
    {
      id: 'parent-voice-1',
      quote: `Our three-year-old actually smiled through her first exam! Staying right beside her at ${clinic.name} made all the difference.`,
      author: 'Mother of a 3-year-old first-time patient',
    },
    {
      id: 'parent-voice-2',
      quote:
        'They noticed our son’s latex allergy right from online intake and explained every brush and mirror before starting.',
      author: 'Father of a 6-year-old patient',
    },
    {
      id: 'parent-voice-3',
      quote:
        'Molar sealants were completely painless and done in minutes. No tears—my kids now look forward to their six-month visits.',
      author: 'Parent of 8- and 10-year-old siblings',
    },
  ]

  return (
    <div
      data-landing-template="pediatric_care"
      className="min-h-screen bg-[#F7FAF9] text-[#181C1C]"
    >
      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Pediatric dental care"
        ctaLabel="Book a Gentle First Visit"
        loginLabel="Parent & staff sign in"
        monogramShape="rounded-full"
        phone={landing.contact_info.phone}
      />

      <main>
        {/* Reassuring Sunlit Pediatric Hero */}
        <section className="py-12 sm:py-16 lg:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="min-w-0 space-y-6 lg:col-span-7">
                <div
                  className="inline-flex max-w-full items-center gap-2 rounded-full border px-4 py-1.5 text-[13px] font-semibold text-[#181C1C]"
                  style={{
                    backgroundColor: 'var(--clinic-accent-soft)',
                    borderColor: 'color-mix(in srgb, var(--clinic-accent) 38%, #bec9c8)',
                  }}
                >
                  <Sparkles
                    className="h-4 w-4 shrink-0"
                    style={{ color: 'var(--clinic-primary)' }}
                    aria-hidden="true"
                  />
                  <span>Gentle, Tear-Free Visits · Ages 1–12+</span>
                </div>

                <h1 className="dc-font-display text-[32px] font-normal leading-[38px] tracking-[-0.25px] text-[#181C1C] md:text-[52px] md:leading-[58px] md:tracking-[-0.5px]">
                  {landing.hero_title || clinic.name}
                </h1>

                {landing.hero_subtitle ? (
                  <p className="max-w-xl text-[16px] leading-[26px] text-[#3E4948] md:text-[17px]">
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

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-2 text-[13px] font-medium text-[#3E4948]">
                  <span className="inline-flex items-center gap-2">
                    <ShieldCheck
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    Guardian-guided RA 10173 intake
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <HeartHandshake
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    Zero rushed appointments
                  </span>
                </div>
              </div>

              {/* Tear-Free First Visit Promise Card */}
              <div className="min-w-0 lg:col-span-5">
                <div className="rounded-[32px] border border-[#BEC9C8] bg-white p-6 shadow-[0_6px_24px_rgba(24,28,28,0.05)] sm:p-8">
                  <div className="flex items-start gap-3.5">
                    <span
                      className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl"
                      style={{
                        backgroundColor: 'var(--clinic-primary-soft)',
                        color: 'var(--clinic-primary)',
                      }}
                      aria-hidden="true"
                    >
                      <HeartHandshake className="h-6 w-6" />
                    </span>
                    <div className="space-y-1">
                      <p className="dc-font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                        Parent reassurance
                      </p>
                      <h2 className="dc-font-display text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                        Tear-Free First Visit Promise
                      </h2>
                    </div>
                  </div>

                  <ul className="mt-6 space-y-3.5">
                    <li className="flex items-start gap-3 rounded-2xl bg-[#F7FAF9] p-3.5">
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        style={{ color: 'var(--clinic-primary)' }}
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <p className="text-[14px] font-semibold text-[#181C1C]">
                          Tell-show-do pacing
                        </p>
                        <p className="text-[13px] leading-5 text-[#3E4948]">
                          Friendly explanations and playful previews before every gentle step.
                        </p>
                      </div>
                    </li>

                    <li className="flex items-start gap-3 rounded-2xl bg-[#F7FAF9] p-3.5">
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        style={{ color: 'var(--clinic-primary)' }}
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <p className="text-[14px] font-semibold text-[#181C1C]">
                          Parent stays right beside the chair
                        </p>
                        <p className="text-[13px] leading-5 text-[#3E4948]">
                          Stay close throughout the visit, with cozy knee-to-knee toddler checkups.
                        </p>
                      </div>
                    </li>

                    <li className="flex items-start gap-3 rounded-2xl bg-[#F7FAF9] p-3.5">
                      <CheckCircle2
                        className="mt-0.5 h-5 w-5 shrink-0"
                        style={{ color: 'var(--clinic-primary)' }}
                        aria-hidden="true"
                      />
                      <div className="space-y-0.5">
                        <p className="text-[14px] font-semibold text-[#181C1C]">
                          Allergy &amp; guardian safety intake
                        </p>
                        <p className="text-[13px] leading-5 text-[#3E4948]">
                          Built directly into secure online registration so alerts show before care.
                        </p>
                      </div>
                    </li>
                  </ul>

                  {(primaryHours || landing.contact_info.address) && (
                    <div className="mt-6 space-y-2 border-t border-[#EBEEEE] pt-4 text-[13px] text-[#3E4948]">
                      {primaryHours ? (
                        <p className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#181C1C]">
                            <CalendarClock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            {primaryHours.day}
                          </span>
                          <span className="dc-font-mono text-[12px] font-medium text-[#3E4948]">
                            {primaryHours.hours}
                          </span>
                        </p>
                      ) : null}
                      {landing.contact_info.address ? (
                        <p className="flex items-start gap-1.5 text-[#3E4948]">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span className="break-words">{landing.contact_info.address}</span>
                        </p>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive First Visit Guide — Ages 1 to 12 */}
        <section
          id="age-guide"
          className="border-y border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-24"
        >
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="max-w-2xl space-y-3">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                Parent milestone guide
              </p>
              <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                First Visit Guide — Ages 1 to 12
              </h2>
              <p className="text-[15px] leading-[22px] text-[#3E4948] md:text-[16px]">
                Select your child’s age stage to see how we tailor pacing, preventive care, and
                visit preparation.
              </p>
            </div>

            {/* Selectable Interactive Age-Stage Cards */}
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
                    className={`flex min-h-[44px] flex-col justify-between gap-3 rounded-3xl border p-6 text-left transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)] focus-visible:ring-offset-2 ${
                      isSelected
                        ? 'bg-white shadow-[0_2px_12px_rgba(24,28,28,0.06)]'
                        : 'border-[#BEC9C8] bg-[#F7FAF9] hover:bg-[#EBEEEE]'
                    }`}
                    style={
                      isSelected
                        ? { borderColor: 'var(--clinic-primary)' }
                        : undefined
                    }
                  >
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`dc-font-mono inline-flex items-center rounded-full px-3 py-1 text-[12px] font-semibold ${
                            isSelected ? 'text-white' : 'text-[#181C1C]'
                          }`}
                          style={{
                            backgroundColor: isSelected
                              ? 'var(--clinic-primary)'
                              : 'var(--clinic-accent-soft)',
                          }}
                        >
                          {stage.ageRange}
                        </span>
                        <span className="dc-font-mono text-[12px] font-medium text-[#3E4948]">
                          {stage.visitDuration}
                        </span>
                      </div>

                      <p className="text-[17px] font-semibold leading-6 text-[#181C1C]">
                        {stage.tabTitle}
                      </p>
                      <p className="text-[14px] leading-5 text-[#3E4948]">{stage.summary}</p>
                    </div>
                  </button>
                )
              })}
            </div>

            {/* Active Age-Stage Calm Parent Checklist Panel */}
            <div
              id={`${tabGroupId}-panel-${activeStage.id}`}
              role="tabpanel"
              aria-labelledby={`${tabGroupId}-tab-${activeStage.id}`}
              className="dc-surface-enter mt-6 rounded-[32px] border border-[#BEC9C8] bg-white p-6 sm:p-8"
            >
              <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
                <div className="space-y-4 lg:col-span-7">
                  <div className="flex flex-wrap items-center gap-3">
                    <h3 className="dc-font-display text-[22px] font-normal leading-[28px] text-[#181C1C] md:text-[24px] md:leading-[30px]">
                      {activeStage.tabTitle}
                    </h3>
                    <span className="dc-font-mono rounded-full bg-[#F1F4F3] px-3 py-1 text-[12px] font-medium text-[#3E4948]">
                      Typical visit: {activeStage.visitDuration}
                    </span>
                  </div>

                  <p className="text-[14px] font-semibold text-[#181C1C]">
                    What to expect at {clinic.name}
                  </p>

                  <ul className="space-y-3">
                    {activeStage.checklist.map((item) => (
                      <li
                        key={item}
                        className="flex items-start gap-3 text-[15px] leading-[22px] text-[#3E4948]"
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

                <div className="flex flex-col justify-between gap-5 rounded-3xl p-6 lg:col-span-5"
                  style={{ backgroundColor: 'var(--clinic-accent-soft)' }}
                >
                  <div className="space-y-2">
                    <p className="dc-font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#181C1C]">
                      Calm parent prep tip
                    </p>
                    <p className="text-[15px] leading-[23px] text-[#181C1C]">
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
          </div>
        </section>

        {/* 4 Kid-Friendly Comfort Pillars */}
        <section id="comfort" className="bg-[#F7FAF9] py-16 lg:py-20">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="max-w-2xl space-y-2">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                Kid-friendly comfort pillars
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Built around calm, positive first memories
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
              {COMFORT_PILLARS.map((pillar) => {
                const Icon = pillar.icon
                const isPrimaryTone = pillar.tone === 'primary'

                return (
                  <div
                    key={pillar.id}
                    className="flex flex-col gap-4 rounded-3xl border border-[#BEC9C8] bg-white p-6"
                  >
                    <span
                      className="inline-flex h-11 w-11 items-center justify-center rounded-full"
                      style={{
                        backgroundColor: isPrimaryTone
                          ? 'var(--clinic-primary-soft)'
                          : 'var(--clinic-accent-soft)',
                        color: isPrimaryTone ? 'var(--clinic-primary)' : '#181C1C',
                      }}
                      aria-hidden="true"
                    >
                      <Icon className="h-5 w-5" />
                    </span>

                    <div className="space-y-1.5">
                      <h3 className="text-[17px] font-semibold leading-6 text-[#181C1C]">
                        {pillar.title}
                      </h3>
                      <p className="text-[14px] leading-[22px] text-[#3E4948]">
                        {pillar.description}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Gentle Pediatric Treatments Grid */}
        {hasServices ? (
          <section
            id="services"
            className="border-y border-[#BEC9C8]/70 bg-[#F1F4F3] py-16 lg:py-24"
          >
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
                <div className="space-y-2">
                  <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                    Preventive pediatric care
                  </p>
                  <h2 className="dc-font-display text-[28px] font-normal leading-[34px] tracking-[-0.2px] text-[#181C1C] md:text-[40px] md:leading-[46px] md:tracking-[-0.25px]">
                    Gentle treatments for growing smiles
                  </h2>
                </div>

                <span className="dc-font-mono inline-flex w-fit items-center rounded-full border border-[#BEC9C8] bg-white px-3.5 py-1.5 text-[12px] font-medium text-[#181C1C]">
                  {landing.services.length} pediatric services
                </span>
              </div>

              <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2">
                {landing.services.map((service, index) => {
                  const Icon = SERVICE_ICONS[index % SERVICE_ICONS.length]
                  return (
                    <LandingServiceCard
                      key={`${service.name}-${index}`}
                      service={service}
                      variant="elevated"
                      icon={<Icon className="h-5 w-5" />}
                      className="rounded-[28px] p-6 sm:p-7"
                    />
                  )
                })}
              </div>

              <div className="mt-8 flex justify-start">
                <LandingPillButton
                  to={signupPath}
                  variant="primary"
                  size="md"
                  trailingIcon={<ArrowRight className="h-4 w-4" />}
                >
                  Book a Gentle First Visit
                </LandingPillButton>
              </div>
            </div>
          </section>
        ) : null}

        {/* About & Conditional Pediatric Dental Team */}
        {hasAbout || landing.show_doctors_section ? (
          <section id="about" className="bg-[#F7FAF9] py-16 lg:py-20">
            <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
              <div
                className={`grid grid-cols-1 gap-6 ${
                  hasAbout && landing.show_doctors_section ? 'lg:grid-cols-12' : ''
                }`}
              >
                {hasAbout ? (
                  <div
                    className={`rounded-[32px] border border-[#BEC9C8] bg-white p-7 sm:p-8 ${
                      landing.show_doctors_section ? 'lg:col-span-7' : 'mx-auto max-w-4xl'
                    }`}
                  >
                    <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                      About our clinic
                    </p>
                    <h2 className="dc-font-display mt-2 text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                      Welcome to {clinic.name}
                    </h2>
                    <p className="mt-4 text-[16px] leading-[26px] text-[#3E4948] md:text-[17px]">
                      {landing.about_text}
                    </p>
                    <div className="mt-6 flex flex-wrap items-center gap-3 text-[13px] font-medium text-[#3E4948]">
                      <span className="dc-font-mono rounded-full bg-[#F1F4F3] px-3 py-1 text-[12px] text-[#181C1C]">
                        {notationLabel} digital charting
                      </span>
                      <span className="rounded-full bg-[#F1F4F3] px-3 py-1 text-[12px] text-[#181C1C]">
                        RA 9484 longitudinal records
                      </span>
                    </div>
                  </div>
                ) : null}

                {landing.show_doctors_section ? (
                  <div
                    id="team"
                    className={`flex flex-col justify-between gap-6 rounded-[32px] border p-7 sm:p-8 ${
                      hasAbout ? 'lg:col-span-5' : 'mx-auto max-w-4xl'
                    }`}
                    style={{
                      backgroundColor: 'var(--clinic-primary-soft)',
                      borderColor: 'var(--clinic-primary-border)',
                    }}
                  >
                    <div className="space-y-3">
                      <p
                        className="dc-font-mono text-[12px] font-semibold uppercase tracking-[0.14em]"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        Pediatric Dental Team
                      </p>
                      <h2 className="dc-font-display text-[24px] font-normal leading-[30px] text-[#181C1C]">
                        PRC-licensed care tailored for kids
                      </h2>
                      <p className="text-[15px] leading-[23px] text-[#3E4948]">
                        Our gentle pediatric team partners closely with parents on preventive
                        protection, cavity-free habits, and stress-free chairside communication.
                      </p>
                      <ul className="space-y-2 pt-2 text-[14px] text-[#181C1C]">
                        <li className="flex items-center gap-2">
                          <CheckCircle2
                            className="h-4 w-4 shrink-0"
                            style={{ color: 'var(--clinic-primary)' }}
                            aria-hidden="true"
                          />
                          Child-friendly tell-show-do communication
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2
                            className="h-4 w-4 shrink-0"
                            style={{ color: 'var(--clinic-primary)' }}
                            aria-hidden="true"
                          />
                          Prominent allergy &amp; guardian safety tracking
                        </li>
                      </ul>
                    </div>

                    <div>
                      <LandingPillButton
                        to={signupPath}
                        variant="primary"
                        size="md"
                        trailingIcon={<ArrowRight className="h-4 w-4" />}
                      >
                        Register your child online
                      </LandingPillButton>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {/* Parent Voices */}
        <section className="border-t border-[#BEC9C8]/70 bg-[#F1F4F3] py-14 lg:py-16">
          <div className="mx-auto max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <div className="space-y-2">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                Parent stories
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Trusted by families for tear-free visits
              </h2>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
              {parentVoices.map((voice) => (
                <figure
                  key={voice.id}
                  className="flex flex-col justify-between gap-4 rounded-3xl border border-[#BEC9C8] bg-white p-6"
                >
                  <blockquote className="text-[15px] leading-[23px] text-[#181C1C]">
                    &ldquo;{voice.quote}&rdquo;
                  </blockquote>
                  <figcaption className="text-[13px] font-medium text-[#3E4948]">
                    {voice.author}
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </section>

        {/* Parent FAQ Accordion */}
        <section id="faq" className="bg-[#F7FAF9] py-16 lg:py-24">
          <div className="mx-auto max-w-3xl px-5 sm:px-8">
            <div className="mb-8 space-y-2 text-center">
              <p className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em] text-[#3E4948]">
                Parent FAQ
              </p>
              <h2 className="dc-font-display text-[26px] font-normal leading-[32px] text-[#181C1C] md:text-[32px] md:leading-[38px]">
                Questions parents ask most
              </h2>
            </div>

            <LandingAccordionGroup groupName="pediatric-faq" items={parentFaqItems} />
          </div>
        </section>

        {/* Hours & Family-Friendly Contact */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          hoursHeading="Clinic hours"
          contactHeading="Visit our family-friendly clinic"
          ctaLabel="Book a Gentle First Visit"
          className="border-t border-[#BEC9C8]/70 bg-[#F1F4F3]"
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
        ctaLabel="Book first visit"
        callLabel="Call"
        phone={landing.contact_info.phone}
      />
    </div>
  )
}

export default PediatricCareTemplate
