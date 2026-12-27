import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { ClinicLandingPayload, ClinicSummary } from '../../../types/api'
import { FamilyGeneralTemplate } from '../templates/FamilyGeneralTemplate'
import { OrthodonticsImplantsTemplate } from '../templates/OrthodonticsImplantsTemplate'

const SMILECARE_CLINIC: ClinicSummary = {
  id: '00000000-0000-0000-0000-000000000001',
  slug: 'smilecare',
  name: 'SmileCare Dental Studio',
  default_tooth_notation: 'fdi',
  plan_tier: 'clinic',
}

const SMILECARE_LANDING: ClinicLandingPayload = {
  theme_tokens: {
    primary: '#005454',
    accent: '#14B8A6',
    font: 'alata-instrument',
    template: 'family_general',
  },
  hero_title: 'Calm, Modern Family Dentistry in Makati',
  hero_subtitle: 'Gentle preventive hygiene, digital tooth mapping, and transparent Philippine care.',
  about_text: 'SmileCare Dental Studio welcomes children, adults, and seniors with unhurried visits.',
  services: [
    {
      name: 'Oral Prophylaxis & Wellness Exam',
      description: 'Gentle ultrasonic scaling and comprehensive 5-surface exam.',
      duration_minutes: 45,
    },
    {
      name: 'Tooth-Colored Restorations',
      description: 'Minimally invasive composite fillings matched to natural enamel.',
      duration_minutes: 60,
    },
    {
      name: 'Preventive Fluoride Care',
      description: 'Enamel-strengthening varnish for cavity protection.',
      duration_minutes: 30,
    },
  ],
  clinic_hours: [
    { day: 'Mon–Fri', hours: '09:00 AM – 06:00 PM' },
    { day: 'Saturday', hours: '09:00 AM – 04:00 PM' },
  ],
  contact_info: {
    address: 'Unit 402 Legazpi Village, Makati City',
    phone: '+639171234567',
    email: 'care@smilecare.test',
  },
  show_doctors_section: true,
  updated_at: '2026-01-01T00:00:00Z',
}

const BRIGHTTOOTH_CLINIC: ClinicSummary = {
  id: '00000000-0000-0000-0000-000000000002',
  slug: 'brighttooth',
  name: 'BrightTooth Family & Braces',
  default_tooth_notation: 'universal',
  plan_tier: 'clinic',
}

const BRIGHTTOOTH_LANDING: ClinicLandingPayload = {
  theme_tokens: {
    primary: '#4338CA',
    accent: '#F59E0B',
    font: 'alata-instrument',
    template: 'orthodontics_implants',
  },
  hero_title: 'Precision Braces, Aligners & Dental Implants',
  hero_subtitle: '3D scan diagnostics, structured monthly installments, and tracked clinical milestones.',
  about_text: 'BrightTooth specializes in structured orthodontic alignment and implant rehabilitation.',
  services: [
    {
      name: 'Orthodontic Diagnostic & 3D Scan',
      description: 'Complete bite assessment and treatment roadmap with written fees.',
      duration_minutes: 60,
    },
    {
      name: 'Clear Aligner Assessment',
      description: 'Digital tooth-movement simulation and tray progression plan.',
      duration_minutes: 45,
    },
    {
      name: 'Single-Tooth Implant Evaluation',
      description: 'Surgical & prosthetic planning for long-term tooth replacement.',
      duration_minutes: 60,
    },
  ],
  clinic_hours: [
    { day: 'Mon–Sat', hours: '10:00 AM – 07:00 PM' },
  ],
  contact_info: {
    address: 'Ortigas Center, Pasig City',
    phone: '+639179876543',
    email: 'ortho@brighttooth.test',
  },
  show_doctors_section: true,
  updated_at: '2026-01-01T00:00:00Z',
}

describe('FamilyGeneralTemplate', () => {
  it('renders the full Stitch Family & General Dentistry layout with real assets, hydrated API data, and Zone 2 routes', () => {
    const { container } = render(
      <MemoryRouter>
        <FamilyGeneralTemplate
          clinic={SMILECARE_CLINIC}
          landing={SMILECARE_LANDING}
          primaryColor="#005454"
          accentColor="#14B8A6"
          fontToken="alata-instrument"
          monogram="SD"
          signupPath="/patient/signup?clinic=smilecare"
          loginPath="/login?clinic=smilecare"
        />
      </MemoryRouter>,
    )

    expect(container.querySelector('[data-landing-template="family_general"]')).not.toBeNull()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Calm, Modern Family Dentistry in Makati' }),
    ).toBeInTheDocument()

    // Header logo + hero image eager, below-the-fold images + footer logo lazy, all local /landing-assets/family/*.webp
    const images = Array.from(container.querySelectorAll('img'))
    expect(images).toHaveLength(12)
    expect(images[0]).toHaveAttribute('src', '/landing-assets/family/logo.webp')
    expect(images[0]).toHaveAttribute('loading', 'eager')
    expect(images[1]).toHaveAttribute('src', '/landing-assets/family/img-02.webp')
    expect(images[1]).toHaveAttribute('loading', 'eager')
    for (const img of images.slice(2)) {
      expect(img.getAttribute('src')).toMatch(/^\/landing-assets\/family\/(logo|img-\d{2})\.webp$/)
      expect(img).toHaveAttribute('loading', 'lazy')
    }

    // Trust signals bar
    expect(screen.getByText('4.9 ★ Google Rating')).toBeInTheDocument()
    expect(screen.getByText('PDA Accredited')).toBeInTheDocument()
    expect(screen.getByText('Accepting New Patients')).toBeInTheDocument()

    // Hydrated services & durations
    expect(screen.getByText('Oral Prophylaxis & Wellness Exam')).toBeInTheDocument()
    expect(screen.getByText('45 mins')).toBeInTheDocument()

    // About + Meet the Dentists portraits
    expect(screen.getByRole('heading', { name: 'About SmileCare Dental Studio' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Friendly faces who listen first' })).toBeInTheDocument()
    expect(screen.getByText('Dr. Elena Santos, DMD')).toBeInTheDocument()
    expect(screen.getByText('Dr. Marcus Reyes, DMD, MSc')).toBeInTheDocument()
    expect(screen.getByText('Dr. Claire Bautista, DMD')).toBeInTheDocument()

    // Before & After gallery + HMO & 0% Installment + Comfort Technology
    expect(screen.getByRole('heading', { name: /Patient stories & smile transformations/i })).toBeInTheDocument()
    expect(screen.getByText('Maxicare')).toBeInTheDocument()
    expect(screen.getByText('Intellicare')).toBeInTheDocument()
    expect(screen.getByText('Exam + Cleaning Package')).toBeInTheDocument()
    expect(screen.getByText('3D Intraoral Scanner')).toBeInTheDocument()

    // Native <details name="family-faq"> accordion
    const faqItems = container.querySelectorAll('details[name="family-faq"]')
    expect(faqItems.length).toBeGreaterThanOrEqual(4)
    expect(faqItems[0]).toHaveAttribute('open')

    // All Zone 2 signup and login links preserve tenant query path
    const signupLinks = screen
      .getAllByRole('link')
      .filter((el) => el.getAttribute('href') === '/patient/signup?clinic=smilecare')
    expect(signupLinks.length).toBeGreaterThanOrEqual(5)

    const loginLinks = screen
      .getAllByRole('link')
      .filter((el) => el.getAttribute('href') === '/login?clinic=smilecare')
    expect(loginLinks.length).toBeGreaterThanOrEqual(3)
  })

  it('renders graceful services empty state and omits optional sections when disabled', () => {
    render(
      <MemoryRouter>
        <FamilyGeneralTemplate
          clinic={SMILECARE_CLINIC}
          landing={{
            ...SMILECARE_LANDING,
            about_text: null,
            services: [],
            show_doctors_section: false,
          }}
          primaryColor="#005454"
          accentColor="#14B8A6"
          fontToken="alata-instrument"
          monogram="SD"
          signupPath="/patient/signup?clinic=smilecare"
          loginPath="/login?clinic=smilecare"
        />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { name: 'Personalized treatment menu on consultation' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /About SmileCare/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Friendly faces who listen first' }),
    ).not.toBeInTheDocument()
  })
})

describe('OrthodonticsImplantsTemplate', () => {
  it('renders the full Stitch Orthodontics & Implants layout with real assets, specialists, HMO/0% plans, and native ortho-faq', () => {
    const { container } = render(
      <MemoryRouter>
        <OrthodonticsImplantsTemplate
          clinic={BRIGHTTOOTH_CLINIC}
          landing={BRIGHTTOOTH_LANDING}
          primaryColor="#4338CA"
          accentColor="#F59E0B"
          fontToken="alata-instrument"
          monogram="BF"
          signupPath="/patient/signup?clinic=brighttooth"
          loginPath="/login?clinic=brighttooth"
        />
      </MemoryRouter>,
    )

    expect(container.querySelector('[data-landing-template="orthodontics_implants"]')).not.toBeNull()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Precision Braces, Aligners & Dental Implants' }),
    ).toBeInTheDocument()

    // Header logo + hero image eager, below-the-fold images + footer logo lazy, all local /landing-assets/ortho/*.webp
    const images = Array.from(container.querySelectorAll('img'))
    expect(images).toHaveLength(12)
    expect(images[0]).toHaveAttribute('src', '/landing-assets/ortho/logo.webp')
    expect(images[0]).toHaveAttribute('loading', 'eager')
    expect(images[1]).toHaveAttribute('src', '/landing-assets/ortho/img-02.webp')
    expect(images[1]).toHaveAttribute('loading', 'eager')
    for (const img of images.slice(2)) {
      expect(img.getAttribute('src')).toMatch(/^\/landing-assets\/ortho\/(logo|img-\d{2})\.webp$/)
      expect(img).toHaveAttribute('loading', 'lazy')
    }

    // 3-column action-variant service cards
    const actionCards = container.querySelectorAll('[data-component-type="card"][data-component-variant="action"]')
    expect(actionCards).toHaveLength(3)
    expect(screen.getByText('Orthodontic Diagnostic & 3D Scan')).toBeInTheDocument()

    // Specialists + About + Documented Outcomes + HMO & 0% APR + Digital Diagnostics
    expect(screen.getByRole('heading', { name: 'About BrightTooth Family & Braces' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: /Board-certified specialists at BrightTooth Family & Braces/i }),
    ).toBeInTheDocument()
    expect(screen.getByText('Dr. Paolo Mendoza, DMD, MSc')).toBeInTheDocument()
    expect(screen.getByText('Dr. Bianca Aquino, DMD')).toBeInTheDocument()
    expect(screen.getByText('Dr. Patricia Navarro, DMD')).toBeInTheDocument()
    expect(screen.getByText('3D CBCT + Ortho Scan Package')).toBeInTheDocument()
    expect(screen.getByText('3D CBCT Imaging')).toBeInTheDocument()

    // Native <details name="ortho-faq"> accordion
    const faqItems = container.querySelectorAll('details[name="ortho-faq"]')
    expect(faqItems.length).toBeGreaterThanOrEqual(4)
    expect(faqItems[0]).toHaveAttribute('open')

    // All Zone 2 links route with brighttooth tenant param
    const signupLinks = screen
      .getAllByRole('link')
      .filter((el) => el.getAttribute('href') === '/patient/signup?clinic=brighttooth')
    expect(signupLinks.length).toBeGreaterThanOrEqual(6)

    const loginLinks = screen
      .getAllByRole('link')
      .filter((el) => el.getAttribute('href') === '/login?clinic=brighttooth')
    expect(loginLinks.length).toBeGreaterThanOrEqual(3)
  })

  it('filters treatment and installment plans interactively across All Plans, Orthodontics, and Implants', () => {
    const { container } = render(
      <MemoryRouter>
        <OrthodonticsImplantsTemplate
          clinic={BRIGHTTOOTH_CLINIC}
          landing={BRIGHTTOOTH_LANDING}
          primaryColor="#4338CA"
          accentColor="#F59E0B"
          fontToken="alata-instrument"
          monogram="BF"
          signupPath="/patient/signup?clinic=brighttooth"
          loginPath="/login?clinic=brighttooth"
        />
      </MemoryRouter>,
    )

    const allBtn = screen.getByRole('button', { name: 'All Plans' })
    const orthoBtn = screen.getByRole('button', { name: 'Orthodontics' })
    const implantsBtn = screen.getByRole('button', { name: 'Implants' })

    expect(allBtn).toHaveAttribute('aria-pressed', 'true')
    expect(container.querySelectorAll('[data-plan-category]')).toHaveLength(3)

    // Filter to Orthodontics
    fireEvent.click(orthoBtn)
    expect(orthoBtn).toHaveAttribute('aria-pressed', 'true')
    expect(allBtn).toHaveAttribute('aria-pressed', 'false')
    expect(container.querySelectorAll('[data-plan-category]')).toHaveLength(2)
    expect(screen.getByRole('heading', { name: 'Conventional & Ceramic Braces' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Clear Aligner Program' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Dental Implants & Crowns' })).not.toBeInTheDocument()

    // Filter to Implants
    fireEvent.click(implantsBtn)
    expect(implantsBtn).toHaveAttribute('aria-pressed', 'true')
    expect(orthoBtn).toHaveAttribute('aria-pressed', 'false')
    expect(container.querySelectorAll('[data-plan-category]')).toHaveLength(1)
    expect(screen.getByRole('heading', { name: 'Dental Implants & Crowns' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Clear Aligner Program' })).not.toBeInTheDocument()

    // Back to All Plans
    fireEvent.click(allBtn)
    expect(container.querySelectorAll('[data-plan-category]')).toHaveLength(3)
  })

  it('escapes dynamic text safely without HTML injection and hides optional sections when disabled', () => {
    const xssTitle = '<script>alert("xss")</script> Orthodontics'
    const { container } = render(
      <MemoryRouter>
        <OrthodonticsImplantsTemplate
          clinic={BRIGHTTOOTH_CLINIC}
          landing={{
            ...BRIGHTTOOTH_LANDING,
            hero_title: xssTitle,
            about_text: null,
            services: [],
            show_doctors_section: false,
          }}
          primaryColor="#4338CA"
          accentColor="#F59E0B"
          fontToken="alata-instrument"
          monogram="BF"
          signupPath="/patient/signup?clinic=brighttooth"
          loginPath="/login?clinic=brighttooth"
        />
      </MemoryRouter>,
    )

    expect(container.querySelector('script')).toBeNull()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(xssTitle)
    expect(
      screen.getByRole('heading', { name: 'Diagnostic assessment & custom treatment planning' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /About BrightTooth/i })).not.toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: /Board-certified specialists/i }),
    ).not.toBeInTheDocument()
  })
})
