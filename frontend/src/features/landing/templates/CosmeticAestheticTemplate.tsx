import {
  ArrowRight,
  Award,
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
  Sparkles,
  Star,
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

const ROMAN_NUMERALS = ['I.', 'II.', 'III.', 'IV.', 'V.', 'VI.', 'VII.', 'VIII.'] as const

const AESTHETIC_DENTISTS = [
  {
    name: 'Dr. Camille Vance, DMD',
    credentials: 'UP Manila · Porcelain Veneers',
    bio: '14 years crafting ultra-thin, natural-looking veneers and digital smile architecture.',
    photo: '/landing-assets/cosmetic/img-03.webp',
    alt: 'Dr. Camille Vance, Lead Cosmetic Dentist',
  },
  {
    name: 'Dr. Rafael Tan, DMD, MSc',
    credentials: 'UE Dentistry · Prosthodontics',
    bio: 'Specialist in ceramic crowns, zirconia implants, and full-mouth bite rehabilitation.',
    photo: '/landing-assets/cosmetic/img-04.webp',
    alt: 'Dr. Rafael Tan, Prosthodontist',
  },
  {
    name: 'Dr. Sofia Lim, DMD',
    credentials: 'CEU Manila · Aligners & Bonding',
    bio: 'Conservative edge bonding and clear aligner therapy for camera-ready symmetry.',
    photo: '/landing-assets/cosmetic/img-05.webp',
    alt: 'Dr. Sofia Lim, Clear Aligner and Bonding Specialist',
  },
] as const

const BEFORE_AFTER_CASES = [
  {
    title: 'Clinical Brightening + Bonding',
    quote:
      '“Subtle, natural, and zero zingers. Everyone thinks I just came back from vacation.” — Alyssa G.',
    afterBadge: 'After · 1 Visit',
    photo: '/landing-assets/cosmetic/img-06.webp',
    alt: 'Before and after clinical whitening and edge bonding',
  },
  {
    title: 'Clear Aligners + 4 Veneers',
    quote: '“The 3D smile preview convinced me immediately. Worth every peso.” — Marco V.',
    afterBadge: 'After · 8 Mos',
    photo: '/landing-assets/cosmetic/img-07.webp',
    alt: 'Before and after aesthetic clear aligners and veneers',
  },
  {
    title: 'Ceramic Braces + Contouring',
    quote:
      '“Discreet ceramic brackets aligned my arch before subtle edge shaping.” — Katrina R.',
    afterBadge: 'After · 14 Mos',
    photo: '/landing-assets/cosmetic/img-08.webp',
    alt: 'Before and after ceramic braces and enamel contouring',
  },
] as const

const VERIFIED_REVIEWS = [
  {
    quote:
      '“Calm boutique atmosphere—feels more like an architectural gallery than a dental clinic.”',
    author: '★★★★★ · Isabelle C. · Google Review',
  },
  {
    quote:
      '“Used 12-month 0% installment for my porcelain veneers. Transparent pricing from day one.”',
    author: '★★★★★ · Patricia N. · Facebook Review',
  },
  {
    quote:
      '“My two front veneers match so naturally that even my close friends cannot tell.”',
    author: '★★★★★ · Lorenzo S. · Google Review',
  },
] as const

const ACCEPTED_HMOS = [
  'Maxicare',
  'Medicard',
  'Intellicare',
  'Avega',
  '0% Card Installment',
] as const

const FACILITY_SLIDES = [
  {
    src: '/landing-assets/cosmetic/img-09.webp',
    alt: 'Aesthetic dental suite with 3D digital scanner',
    caption: '1 / 3 · Main Aesthetic Suite',
  },
  {
    src: '/landing-assets/cosmetic/img-10.webp',
    alt: '3D CBCT digital imaging and scanning room',
    caption: '2 / 3 · 3D CBCT & Scanning Room',
  },
  {
    src: '/landing-assets/cosmetic/img-11.webp',
    alt: 'Boutique studio waiting lounge with warm wood seating',
    caption: '3 / 3 · Private Penthouse Lounge',
  },
] as const

const STUDIO_TECH_FEATURES = [
  {
    title: '3D Facial & Intraoral Scan',
    description: 'Preview your veneer proportions on screen before treatment.',
  },
  {
    title: 'Low-Dose Digital X-Rays',
    description: 'Instant high-definition diagnostics with minimal exposure.',
  },
  {
    title: 'Painless Comfort Protocol',
    description: 'Buffered numbing, noise-canceling audio, and gentle sedation.',
  },
  {
    title: 'Private Penthouse Lounge',
    description: 'Discreet waiting suites designed for quiet, unhurried visits.',
  },
] as const

export function CosmeticAestheticTemplate({
  clinic,
  landing,
  monogram,
  signupPath,
  loginPath,
}: LandingTemplateProps) {
  const [slideIdx, setSlideIdx] = useState(0)

  const hasAbout = Boolean(landing.about_text?.trim())
  const hasServices = landing.services.length > 0
  const notationLabel = (clinic.default_tooth_notation || 'fdi').toUpperCase()
  const activeSlide = FACILITY_SLIDES[slideIdx] ?? FACILITY_SLIDES[0]

  function moveSlide(delta: number) {
    setSlideIdx((prev) => (prev + delta + FACILITY_SLIDES.length) % FACILITY_SLIDES.length)
  }

  const navLinks: LandingNavLink[] = [
    ...(hasServices ? [{ label: 'Services', href: '#services' }] : []),
    ...(landing.show_doctors_section ? [{ label: 'Dentists', href: '#dentists' }] : []),
    { label: 'Reviews', href: '#reviews' },
    { label: 'Financing', href: '#insurance' },
    { label: 'FAQ', href: '#faq' },
    { label: 'Hours', href: '#contact' },
  ]

  const faqItems: LandingFaqItem[] = [
    {
      id: 'cosmetic-dsd',
      question: 'Can I preview my smile design before any tooth preparation?',
      answer: `Yes. Every aesthetic plan at ${clinic.name} begins with studio photography, 3D intraoral scanning, and a reversible digital smile simulation so you can approve proportion and shade before any enamel is touched.`,
    },
    {
      id: 'cosmetic-hmo',
      question: 'Can I use my HMO for diagnostics and cleaning?',
      answer:
        'Yes. Maxicare, Medicard, Intellicare, and Avega cover preventive exams, digital X-rays, and prophylaxis; cosmetic veneers and aligners are eligible for 0% APR installment plans.',
    },
    {
      id: 'cosmetic-enamel',
      question: 'Are porcelain veneers and whitening safe for natural enamel?',
      answer:
        'We prioritize minimally invasive dentistry—preserving healthy tooth structure with ultra-thin E-max ceramic designs and mineral-buffered desensitizing whitening protocols.',
    },
    {
      id: 'cosmetic-privacy',
      question: 'How are treatment estimates and clinical photographs handled?',
      answer: `You receive a clear, itemized Philippine Peso quote before any procedure begins. All dental records and clinical photography at ${clinic.name} are securely stored under Philippine RA 10173 Data Privacy standards.`,
    },
  ]

  return (
    <div
      data-landing-template="cosmetic_aesthetic"
      className="min-h-screen bg-[#FCFBF9] text-[#161616]"
    >
      {/* Top Clinic Accent Hairline */}
      <div
        className="h-1 w-full"
        style={{ backgroundColor: 'var(--clinic-accent)' }}
        aria-hidden="true"
      />

      <LandingHeader
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/cosmetic/logo.webp'}
        signupPath={signupPath}
        loginPath={loginPath}
        navLinks={navLinks}
        subtitle="Cosmetic & aesthetic studio"
        ctaLabel="Book Appointment"
        loginLabel="Sign in"
        monogramShape="rounded-xl"
        phone={landing.contact_info.phone}
      />

      <main id="top">
        {/* 1. Centered Editorial Hero + Full-Width Studio Photography */}
        <section className="mx-auto max-w-[1280px] px-5 pt-8 pb-12 sm:px-8 lg:px-12 lg:pt-12 lg:pb-14">
          <div className="mx-auto mb-8 flex max-w-3xl flex-col items-center gap-4 text-center md:mb-10 md:gap-5">
            <span
              className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.16em] sm:text-[13px]"
              style={{ color: 'var(--clinic-accent)' }}
            >
              Cosmetic &amp; Aesthetic Dentistry
            </span>

            <h1 className="dc-font-display text-[34px] font-medium leading-[40px] tracking-[-0.25px] text-[#161616] text-balance md:text-[56px] md:leading-[62px] md:tracking-[-0.5px]">
              {landing.hero_title || clinic.name}
            </h1>

            {landing.hero_subtitle ? (
              <p className="max-w-xl text-[15px] leading-[24px] text-[#4F4B45] text-pretty md:text-[17px] md:leading-[27px]">
                {landing.hero_subtitle}
              </p>
            ) : null}

            <div className="flex w-full flex-col items-center justify-center gap-3 pt-1 sm:w-auto sm:flex-row">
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
                href={hasServices ? '#services' : '#reviews'}
                variant="secondary"
                size="lg"
                className="w-full sm:w-auto"
              >
                Explore Treatments
              </LandingPillButton>
            </div>
          </div>

          <div className="relative overflow-hidden rounded-xl border border-[#E2DDD5] bg-[#F4F0EA]">
            <img
              src="/landing-assets/cosmetic/img-02.webp"
              alt={`Confident patient with a natural radiant smile at ${clinic.name}`}
              loading="eager"
              className="w-full aspect-[4/3] object-cover object-center md:aspect-auto md:max-h-[500px]"
            />
            <div className="flex flex-col gap-1.5 border-t border-[#E2DDD5] bg-[#FCFBF9] p-4 md:absolute md:right-6 md:bottom-6 md:max-w-sm md:border md:p-5">
              <span
                className="dc-font-mono text-[11px] font-medium uppercase tracking-[0.14em]"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Private 3D Smile Preview
              </span>
              <p className="text-[14px] leading-[22px] text-[#161616] md:text-[15px]">
                See a digital simulation of your new smile before any enamel is touched.
              </p>
            </div>
          </div>
        </section>

        {/* 2. Studio Trust Signals Bar */}
        <section
          aria-label="Studio trust signals"
          className="border-y border-[#E2DDD5] bg-[#F4F0EA]"
        >
          <div className="mx-auto grid max-w-[1280px] grid-cols-2 items-center gap-5 px-5 py-5 sm:px-8 lg:grid-cols-4 lg:gap-6 lg:px-12">
            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Star
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-accent)' }}
                aria-hidden="true"
              />
              <div>
                <p className="text-[15px] font-semibold text-[#161616] tabular-nums sm:text-[17px]">
                  4.9 ★ Google Rating
                </p>
                <p className="text-[12px] text-[#4F4B45]">340+ aesthetic studio reviews</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <BadgeCheck
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              <div>
                <p className="text-[15px] font-semibold text-[#161616] tabular-nums sm:text-[17px]">
                  14+ Years Experience
                </p>
                <p className="text-[12px] text-[#4F4B45]">{notationLabel} digital charting</p>
              </div>
            </div>

            <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
              <Award
                className="mt-0.5 h-5 w-5 shrink-0 sm:mt-0 sm:h-6 sm:w-6"
                style={{ color: 'var(--clinic-primary)' }}
                aria-hidden="true"
              />
              <div>
                <p className="text-[15px] font-semibold text-[#161616] sm:text-[17px]">
                  PDA &amp; AACD Craft
                </p>
                <p className="text-[12px] text-[#4F4B45]">RA 10173 private records</p>
              </div>
            </div>

            <div className="flex items-center">
              <span
                className="inline-flex items-center gap-2 rounded-sm px-3.5 py-2 text-[12px] font-medium text-[#4A3619]"
                style={{ backgroundColor: '#EFE6D8' }}
              >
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

        {/* Optional Clinic Philosophy / About Band */}
        {hasAbout ? (
          <section id="about" className="border-b border-[#E2DDD5] bg-white py-12 lg:py-16">
            <div className="mx-auto grid max-w-[1280px] grid-cols-1 items-start gap-8 px-5 sm:px-8 lg:grid-cols-12 lg:gap-12 lg:px-12">
              <div className="lg:col-span-5">
                <div
                  className="space-y-2 border-l-2 pl-5"
                  style={{ borderColor: 'var(--clinic-accent)' }}
                >
                  <p
                    className="dc-font-mono text-[12px] font-medium uppercase tracking-[0.14em]"
                    style={{ color: 'var(--clinic-accent)' }}
                  >
                    Aesthetic Philosophy
                  </p>
                  <blockquote className="dc-font-display text-[26px] font-medium leading-[32px] text-[#161616] md:text-[32px] md:leading-[38px]">
                    &ldquo;Natural proportion, balanced translucency, never overdone.&rdquo;
                  </blockquote>
                </div>
              </div>
              <div className="space-y-4 lg:col-span-7">
                <p className="text-[15px] leading-[25px] text-[#4F4B45] md:text-[17px] md:leading-[27px]">
                  {landing.about_text}
                </p>
                <div className="flex flex-wrap items-center gap-4 text-[13px] font-medium text-[#4F4B45]">
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    Minimally invasive veneers
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--clinic-primary)' }}
                      aria-hidden="true"
                    />
                    RA 9484 longitudinal charting
                  </span>
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* 3. Services & Treatments Overview */}
        {hasServices ? (
          <section id="services" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
            <div className="mb-8 flex flex-col justify-between gap-3 md:mb-10 md:flex-row md:items-end">
              <div>
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em]"
                  style={{ color: 'var(--clinic-accent)' }}
                >
                  Signature Menu
                </span>
                <h2 className="dc-font-display mt-1 text-[28px] font-medium leading-[34px] text-[#161616] md:text-[38px] md:leading-[44px]">
                  Aesthetic &amp; restorative treatments
                </h2>
              </div>
              <p className="text-[15px] text-[#4F4B45]">
                Transparent Philippine Peso fees with itemized timelines.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3 lg:gap-6">
              {landing.services.map((service, index) => (
                <article
                  key={`${service.name}-${index}`}
                  className="flex flex-col justify-between gap-4 rounded-md border border-[#E2DDD5] bg-white p-5 sm:p-6"
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="dc-font-display text-[24px] font-medium leading-none"
                        style={{ color: 'var(--clinic-accent)' }}
                      >
                        {ROMAN_NUMERALS[index] ?? `${index + 1}.`}
                      </span>
                      <span
                        className="dc-font-mono text-[13px] font-medium tabular-nums"
                        style={{ color: 'var(--clinic-primary)' }}
                      >
                        {service.duration_minutes} mins
                      </span>
                    </div>
                    <h3 className="dc-font-display text-[22px] font-semibold leading-[28px] text-[#161616]">
                      {service.name}
                    </h3>
                    <p className="text-[15px] leading-[23px] text-[#4F4B45]">
                      {service.description}
                    </p>
                  </div>

                  <Link
                    to={signupPath}
                    className="w-fit text-[14px] font-medium underline underline-offset-4 transition-opacity hover:opacity-80"
                    style={{ color: 'var(--clinic-primary)' }}
                  >
                    Request consultation
                  </Link>
                </article>
              ))}
            </div>
          </section>
        ) : null}

        {/* 4. Meet our Aesthetic Dentists (Toggled by show_doctors_section) */}
        {landing.show_doctors_section ? (
          <section
            id="dentists"
            className="border-y border-[#E2DDD5] bg-[#F4F0EA]"
          >
            <div className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
              <div className="mb-8 max-w-2xl md:mb-10">
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em]"
                  style={{ color: 'var(--clinic-accent)' }}
                >
                  Clinical Artisans
                </span>
                <h2 className="dc-font-display mt-1 text-[28px] font-medium leading-[34px] text-[#161616] md:text-[38px] md:leading-[44px]">
                  Meet our aesthetic dentists
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-6 md:grid-cols-3 lg:gap-8">
                {AESTHETIC_DENTISTS.map((dentist) => (
                  <article
                    key={dentist.name}
                    className="overflow-hidden rounded-md border border-[#E2DDD5] bg-white"
                  >
                    <img
                      src={dentist.photo}
                      alt={dentist.alt}
                      loading="lazy"
                      className="aspect-[4/3] w-full object-cover object-top"
                    />
                    <div className="flex flex-col gap-1.5 p-5 sm:p-6">
                      <h3 className="dc-font-display text-[22px] font-semibold leading-[28px] text-[#161616]">
                        {dentist.name}
                      </h3>
                      <p
                        className="dc-font-mono text-[13px] font-medium"
                        style={{ color: 'var(--clinic-accent)' }}
                      >
                        {dentist.credentials}
                      </p>
                      <p className="text-[15px] leading-[23px] text-[#4F4B45]">{dentist.bio}</p>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ) : null}

        {/* 5. Before & After Gallery + Verified Reviews */}
        <section id="reviews" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
          <div className="mb-8 flex flex-col justify-between gap-3 md:mb-10 md:flex-row md:items-end">
            <div>
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em]"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Smile Transformations
              </span>
              <h2 className="dc-font-display mt-1 text-[28px] font-medium leading-[34px] text-[#161616] md:text-[38px] md:leading-[44px]">
                Before &amp; after gallery + verified reviews
              </h2>
            </div>
            <span
              className="text-[14px] font-semibold"
              style={{ color: 'var(--clinic-primary)' }}
            >
              4.9 ★ Google &amp; Facebook
            </span>
          </div>

          <div className="mb-6 grid grid-cols-1 gap-5 md:mb-8 md:grid-cols-3 lg:gap-6">
            {BEFORE_AFTER_CASES.map((item) => (
              <article
                key={item.title}
                className="overflow-hidden rounded-md border border-[#E2DDD5] bg-white"
              >
                <div className="relative">
                  <img
                    src={item.photo}
                    alt={item.alt}
                    loading="lazy"
                    className="aspect-[16/9] w-full object-cover"
                  />
                  <span className="dc-font-mono absolute bottom-3 left-3 rounded-sm bg-[#FCFBF9]/90 px-2.5 py-1 text-[12px] font-medium text-[#161616]">
                    Before
                  </span>
                  <span
                    className="dc-font-mono absolute right-3 bottom-3 rounded-sm border border-[#E2DDD5] bg-[#FCFBF9]/95 px-2.5 py-1 text-[12px] font-medium"
                    style={{ color: 'var(--clinic-primary)' }}
                  >
                    {item.afterBadge}
                  </span>
                </div>
                <div className="p-5 sm:p-6">
                  <h3 className="text-[18px] font-semibold leading-[24px] text-[#161616]">
                    {item.title}
                  </h3>
                  <p className="mt-1.5 text-[15px] leading-[23px] text-[#4F4B45]">{item.quote}</p>
                </div>
              </article>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:gap-6">
            {VERIFIED_REVIEWS.map((review) => (
              <blockquote
                key={review.author}
                className="rounded-md border border-[#E2DDD5] bg-[#F4F0EA] p-5 sm:p-6"
              >
                <p className="text-[15px] leading-[23px] text-[#161616]">{review.quote}</p>
                <footer className="mt-3 text-[12px] font-medium text-[#4F4B45]">
                  {review.author}
                </footer>
              </blockquote>
            ))}
          </div>
        </section>

        {/* 6. Accepted HMOs & 0% Installment Plans */}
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
              <span className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em] text-white/80">
                HMO &amp; 0% Financing
              </span>
              <h2 className="dc-font-display text-[28px] font-medium leading-[34px] text-white md:text-[38px] md:leading-[44px]">
                Accepted HMOs &amp; flexible aesthetic installments
              </h2>
              <p className="max-w-xl text-[15px] leading-[23px] text-white/85">
                We accept major Philippine HMOs for preventive diagnostics and offer 0% APR
                installments up to 24 months for veneers and aligners.
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {ACCEPTED_HMOS.map((hmo) => (
                  <span
                    key={hmo}
                    className="rounded-sm border border-white/15 bg-white/10 px-4 py-2 text-[14px] font-medium text-white"
                  >
                    {hmo}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-md bg-[#FCFBF9] p-6 text-[#161616] sm:p-7 lg:col-span-5">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em]"
                style={{ color: 'var(--clinic-accent)' }}
              >
                New Patient Studio Offer
              </span>
              <h3 className="dc-font-display text-[26px] font-medium leading-[32px] text-[#161616]">
                3D Smile Design + Cleaning
              </h3>
              <p
                className="dc-font-mono text-[34px] font-semibold leading-none tabular-nums"
                style={{ color: 'var(--clinic-primary)' }}
              >
                ₱2,500
              </p>
              <p className="text-[15px] leading-[23px] text-[#4F4B45]">
                Includes Airflow hygiene, digital X-rays, 3D intraoral scan, and a mock-up preview.
              </p>
              <div className="pt-1">
                <LandingPillButton
                  to={signupPath}
                  variant="primary"
                  size="md"
                  className="w-full sm:w-auto"
                >
                  Claim Studio Package
                </LandingPillButton>
              </div>
            </div>
          </div>
        </section>

        {/* 7. Digital Precision Studio Technology & Facility Carousel */}
        <section id="technology" className="mx-auto max-w-[1280px] px-5 py-12 sm:px-8 lg:px-12 lg:py-16">
          <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12 lg:gap-10">
            <div className="flex flex-col gap-3 lg:col-span-6">
              <div className="relative overflow-hidden rounded-md border border-[#E2DDD5] bg-[#F4F0EA]">
                <img
                  src={activeSlide.src}
                  alt={activeSlide.alt}
                  loading="lazy"
                  className="aspect-[16/9] w-full object-cover"
                />
                <div className="absolute inset-x-0 bottom-0 flex items-center justify-between border-t border-[#E2DDD5] bg-[#FCFBF9]/90 px-4 py-2.5 backdrop-blur-sm">
                  <span className="dc-font-mono text-[12px] font-medium text-[#161616]">
                    {activeSlide.caption}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => moveSlide(-1)}
                      aria-label="Previous facility photo"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-[#E2DDD5] bg-white text-[#161616] transition-colors hover:border-[#161616] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)]"
                    >
                      <ChevronLeft className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveSlide(1)}
                      aria-label="Next facility photo"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-sm border border-[#E2DDD5] bg-white text-[#161616] transition-colors hover:border-[#161616] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--clinic-primary)]"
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
                      idx === slideIdx ? 'w-6' : 'w-2 bg-[#E2DDD5]'
                    }`}
                    style={
                      idx === slideIdx ? { backgroundColor: 'var(--clinic-primary)' } : undefined
                    }
                  />
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-5 lg:col-span-6">
              <div>
                <span
                  className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em]"
                  style={{ color: 'var(--clinic-accent)' }}
                >
                  Studio Technology
                </span>
                <h2 className="dc-font-display mt-1 text-[28px] font-medium leading-[34px] text-[#161616] md:text-[38px] md:leading-[44px]">
                  Digital precision, spa-quiet comfort
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {STUDIO_TECH_FEATURES.map((feature) => (
                  <div
                    key={feature.title}
                    className="rounded-md border border-[#E2DDD5] bg-white p-4"
                  >
                    <h3 className="text-[17px] font-semibold leading-[24px] text-[#161616]">
                      {feature.title}
                    </h3>
                    <p className="mt-1 text-[14px] leading-[22px] text-[#4F4B45]">
                      {feature.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 8. FAQ Accordion */}
        <section id="faq" className="border-y border-[#E2DDD5] bg-[#F4F0EA]">
          <div className="mx-auto grid max-w-[1280px] grid-cols-1 gap-8 px-5 py-12 sm:px-8 lg:grid-cols-12 lg:gap-10 lg:px-12 lg:py-16">
            <div className="flex flex-col gap-2 lg:col-span-4">
              <span
                className="dc-font-mono text-[13px] font-medium uppercase tracking-[0.14em]"
                style={{ color: 'var(--clinic-accent)' }}
              >
                Studio FAQ
              </span>
              <h2 className="dc-font-display text-[28px] font-medium leading-[34px] text-[#161616] md:text-[38px] md:leading-[44px]">
                Questions before your consultation
              </h2>
            </div>
            <div className="lg:col-span-8">
              <LandingAccordionGroup groupName="cosmetic-faq" items={faqItems} />
            </div>
          </div>
        </section>

        {/* 9. Location & Clinic Hours */}
        <LandingHoursContactSection
          clinic={clinic}
          clinicHours={landing.clinic_hours}
          contactInfo={landing.contact_info}
          signupPath={signupPath}
          loginPath={loginPath}
          hoursHeading="Studio hours"
          contactHeading="Private studio contact"
          ctaLabel="Request Smile Consultation"
          className="bg-[#FCFBF9]"
        />
      </main>

      <LandingFooter
        clinic={clinic}
        monogram={monogram}
        logoSrc={clinic.logo_url || '/landing-assets/cosmetic/logo.webp'}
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
