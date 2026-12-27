import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import type { ClinicLandingPayload, ClinicSummary } from '../../../types/api'
import type { LandingTemplateProps } from '../components/types'
import { CosmeticAestheticTemplate } from '../templates/CosmeticAestheticTemplate'
import { PediatricCareTemplate } from '../templates/PediatricCareTemplate'

const LUMINA_CLINIC: ClinicSummary = {
  id: '00000000-0000-0000-0000-000000000003',
  slug: 'lumina',
  name: 'Lumina Aesthetic & Cosmetic Dentistry',
  default_tooth_notation: 'fdi',
  plan_tier: 'clinic',
}

const LUMINA_LANDING: ClinicLandingPayload = {
  theme_tokens: {
    primary: '#1E293B',
    accent: '#C2854C',
    font: 'alata-instrument',
    template: 'cosmetic_aesthetic',
  },
  hero_title: 'Bespoke Smile Design & Aesthetic Dentistry in BGC',
  hero_subtitle:
    'Handcrafted porcelain veneers, laser teeth whitening, and digital smile planning tailored to your facial harmony.',
  about_text:
    'Lumina Aesthetic & Cosmetic Dentistry pairs minimally invasive restorative artistry with 3D digital smile simulation in BGC.',
  services: [
    {
      name: 'Porcelain Veneers',
      description: 'Ultra-thin E-max ceramic veneers custom-shaded for natural translucency.',
      duration_minutes: 90,
    },
    {
      name: 'Laser Teeth Whitening',
      description: 'Chairside diode-laser brightening with desensitizing enamel protection.',
      duration_minutes: 60,
    },
    {
      name: 'Digital Smile Design',
      description: '3D intraoral scanning and mock-up preview before preparation begins.',
      duration_minutes: 45,
    },
    {
      name: 'Gum Contouring',
      description: 'Precision laser gingival sculpting to balance asymmetrical smile lines.',
      duration_minutes: 45,
    },
  ],
  clinic_hours: [
    { day: 'Monday – Friday', hours: '10:00 AM – 07:00 PM' },
    { day: 'Saturday', hours: '09:00 AM – 05:00 PM' },
  ],
  contact_info: {
    phone: '+639178204455',
    email: 'concierge@lumina.test',
    address: 'Unit 1804, High Street South Corporate Plaza, BGC, Taguig City',
  },
  show_doctors_section: true,
  updated_at: null,
}

const LITTLESMILES_CLINIC: ClinicSummary = {
  id: '00000000-0000-0000-0000-000000000004',
  slug: 'littlesmiles',
  name: 'LittleSmiles Pediatric Dental Clinic',
  default_tooth_notation: 'fdi',
  plan_tier: 'solo',
}

const LITTLESMILES_LANDING: ClinicLandingPayload = {
  theme_tokens: {
    primary: '#0F6E6E',
    accent: '#D97757',
    font: 'alata-instrument',
    template: 'pediatric_care',
  },
  hero_title: 'Happy, Fear-Free Dental Visits for Growing Smiles',
  hero_subtitle:
    'Gentle pediatric specialists creating positive first dental memories with tell-show-do care in Alabang.',
  about_text:
    'LittleSmiles Pediatric Dental Clinic is designed from the ground up for infants, toddlers, and kids.',
  services: [
    {
      name: 'First Dental Checkup',
      description: 'Gentle knee-to-knee infant and toddler oral assessment with parent coaching.',
      duration_minutes: 30,
    },
    {
      name: 'Fluoride Varnish',
      description: 'Quick, painless remineralizing varnish to strengthen developing teeth.',
      duration_minutes: 20,
    },
    {
      name: 'Pit-and-Fissure Sealants',
      description: 'Protective tooth-colored shields placed over back molars.',
      duration_minutes: 30,
    },
    {
      name: 'Pediatric Space Maintainers',
      description: 'Custom appliances holding space for incoming permanent teeth.',
      duration_minutes: 45,
    },
  ],
  clinic_hours: [
    { day: 'Tuesday – Saturday', hours: '09:00 AM – 05:30 PM' },
    { day: 'Sunday', hours: '10:00 AM – 03:00 PM' },
  ],
  contact_info: {
    phone: '+639176309988',
    email: 'hello@littlesmiles.test',
    address: '2F Molito Lifestyle Center, Madrigal Ave, Alabang, Muntinlupa City',
  },
  show_doctors_section: true,
  updated_at: null,
}

function makeProps(
  clinic: ClinicSummary,
  landing: ClinicLandingPayload,
  monogram: string,
): LandingTemplateProps {
  return {
    clinic,
    landing,
    primaryColor: landing.theme_tokens.primary,
    accentColor: landing.theme_tokens.accent,
    fontToken: landing.theme_tokens.font,
    monogram,
    signupPath: `/patient/signup?clinic=${clinic.slug}`,
    loginPath: `/login?clinic=${clinic.slug}`,
  }
}

describe('CosmeticAestheticTemplate', () => {
  it('renders Stitch editorial hero photography, trust bar, services, dentists portraits, before/after gallery, HMOs, interactive facility carousel, and cosmetic-faq', () => {
    const props = makeProps(LUMINA_CLINIC, LUMINA_LANDING, 'LA')
    const { container } = render(
      <MemoryRouter>
        <CosmeticAestheticTemplate {...props} />
      </MemoryRouter>,
    )

    const root = container.querySelector('[data-landing-template="cosmetic_aesthetic"]')
    expect(root).not.toBeNull()

    // Editorial hero & eager hero photography
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Bespoke Smile Design & Aesthetic Dentistry in BGC',
      }),
    ).toBeInTheDocument()
    const heroImg = container.querySelector('img[src="/landing-assets/cosmetic/img-02.webp"]')
    expect(heroImg).not.toBeNull()
    expect(heroImg).toHaveAttribute('loading', 'eager')
    expect(screen.getByText('Private 3D Smile Preview')).toBeInTheDocument()

    // Philosophy section hydrated from about_text
    expect(screen.getByText(LUMINA_LANDING.about_text!)).toBeInTheDocument()

    // Roman-numeral Signature Menu hydrated from landing.services
    const servicesSection = container.querySelector<HTMLElement>('#services')
    expect(servicesSection).not.toBeNull()
    expect(within(servicesSection!).getByText('I.')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('II.')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('Porcelain Veneers')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('90 mins')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('Gum Contouring')).toBeInTheDocument()

    // Meet our aesthetic dentists with real portrait photos (visible when show_doctors_section is true)
    const dentistsSection = container.querySelector<HTMLElement>('#dentists')
    expect(dentistsSection).not.toBeNull()
    expect(within(dentistsSection!).getByText('Dr. Camille Vance, DMD')).toBeInTheDocument()
    expect(
      dentistsSection!.querySelector('img[src="/landing-assets/cosmetic/img-03.webp"]'),
    ).toHaveAttribute('loading', 'lazy')
    expect(
      dentistsSection!.querySelector('img[src="/landing-assets/cosmetic/img-04.webp"]'),
    ).not.toBeNull()
    expect(
      dentistsSection!.querySelector('img[src="/landing-assets/cosmetic/img-05.webp"]'),
    ).not.toBeNull()

    // Before & after gallery + verified reviews
    const reviewsSection = container.querySelector<HTMLElement>('#reviews')
    expect(reviewsSection).not.toBeNull()
    expect(
      reviewsSection!.querySelector('img[src="/landing-assets/cosmetic/img-06.webp"]'),
    ).not.toBeNull()
    expect(
      reviewsSection!.querySelector('img[src="/landing-assets/cosmetic/img-07.webp"]'),
    ).not.toBeNull()
    expect(
      reviewsSection!.querySelector('img[src="/landing-assets/cosmetic/img-08.webp"]'),
    ).not.toBeNull()

    // Accepted HMOs & 0% financing
    const insuranceSection = container.querySelector<HTMLElement>('#insurance')
    expect(insuranceSection).not.toBeNull()
    expect(within(insuranceSection!).getByText('Maxicare')).toBeInTheDocument()
    expect(within(insuranceSection!).getByText('₱2,500')).toBeInTheDocument()

    // Interactive Studio Technology facility carousel
    const techSection = container.querySelector<HTMLElement>('#technology')
    expect(techSection).not.toBeNull()
    expect(within(techSection!).getByText('1 / 3 · Main Aesthetic Suite')).toBeInTheDocument()
    fireEvent.click(within(techSection!).getByRole('button', { name: 'Next facility photo' }))
    expect(within(techSection!).getByText('2 / 3 · 3D CBCT & Scanning Room')).toBeInTheDocument()
    expect(
      techSection!.querySelector('img[src="/landing-assets/cosmetic/img-10.webp"]'),
    ).not.toBeNull()

    // Native <details name="cosmetic-faq"> accordion
    const faqDetails = container.querySelectorAll('details[name="cosmetic-faq"]')
    expect(faqDetails.length).toBeGreaterThanOrEqual(4)
    expect(faqDetails[0]).toHaveAttribute('open')

    // All consultation / signup links use tenant-scoped signupPath and sign-in uses loginPath
    const consultationLinks = screen.getAllByRole('link', {
      name: /Request Smile Consultation|Request consultation|Book Appointment|Claim Studio Package/i,
    })
    expect(consultationLinks.length).toBeGreaterThanOrEqual(6)
    for (const link of consultationLinks) {
      expect(link).toHaveAttribute('href', '/patient/signup?clinic=lumina')
    }

    const signInLinks = screen.getAllByRole('link', { name: /Sign in/i })
    expect(signInLinks.length).toBeGreaterThanOrEqual(2)
    for (const link of signInLinks) {
      expect(link).toHaveAttribute('href', '/login?clinic=lumina')
    }
  })

  it('gracefully hides optional sections when about_text, services, and show_doctors_section are empty/false and safely escapes text', () => {
    const minimalLanding: ClinicLandingPayload = {
      ...LUMINA_LANDING,
      hero_title: '<img src=x onerror=alert(1)> Quiet Studio',
      about_text: null,
      services: [],
      show_doctors_section: false,
    }
    const props = makeProps(LUMINA_CLINIC, minimalLanding, 'LA')
    const { container } = render(
      <MemoryRouter>
        <CosmeticAestheticTemplate {...props} />
      </MemoryRouter>,
    )

    expect(container.querySelector('#about')).toBeNull()
    expect(container.querySelector('#services')).toBeNull()
    expect(container.querySelector('#dentists')).toBeNull()
    expect(container.querySelector('img[src="x"]')).toBeNull()
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('src')).toMatch(/^\/landing-assets\/cosmetic\/(logo|img-\d{2})\.webp$/)
    }
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: '<img src=x onerror=alert(1)> Quiet Studio',
      }),
    ).toBeInTheDocument()
  })
})

describe('PediatricCareTemplate', () => {
  it('renders Stitch pediatric photography, trust bar, colorful services, kid-loving dentists, happy smiles gallery, HMOs, facility carousel, and pediatric-faq', () => {
    const props = makeProps(LITTLESMILES_CLINIC, LITTLESMILES_LANDING, 'LP')
    const { container } = render(
      <MemoryRouter>
        <PediatricCareTemplate {...props} />
      </MemoryRouter>,
    )

    expect(container.querySelector('[data-landing-template="pediatric_care"]')).not.toBeNull()

    // Hero badge, headline, and eager butter-framed photography
    expect(screen.getByText('Gentle, Tear-Free Visits · Ages 1–12+')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Happy, Fear-Free Dental Visits for Growing Smiles',
      }),
    ).toBeInTheDocument()
    const heroImg = container.querySelector('img[src="/landing-assets/pediatric/img-02.webp"]')
    expect(heroImg).not.toBeNull()
    expect(heroImg).toHaveAttribute('loading', 'eager')

    // Pediatric services hydrated from landing.services
    const servicesSection = container.querySelector<HTMLElement>('#services')
    expect(servicesSection).not.toBeNull()
    expect(within(servicesSection!).getByText('First Dental Checkup')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('Fluoride Varnish')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('Pit-and-Fissure Sealants')).toBeInTheDocument()
    expect(within(servicesSection!).getByText('Pediatric Space Maintainers')).toBeInTheDocument()

    // About + Kid-loving dentists portraits
    expect(screen.getByText(LITTLESMILES_LANDING.about_text!)).toBeInTheDocument()
    const dentistsSection = container.querySelector<HTMLElement>('#dentists')
    expect(dentistsSection).not.toBeNull()
    expect(within(dentistsSection!).getByText('Dr. Bea Bautista, DMD')).toBeInTheDocument()
    expect(
      dentistsSection!.querySelector('img[src="/landing-assets/pediatric/img-03.webp"]'),
    ).toHaveAttribute('loading', 'lazy')

    // Happy smiles before/after gallery + parent reviews
    const reviewsSection = container.querySelector<HTMLElement>('#reviews')
    expect(reviewsSection).not.toBeNull()
    expect(
      reviewsSection!.querySelector('img[src="/landing-assets/pediatric/img-06.webp"]'),
    ).not.toBeNull()

    // Interactive tear-free facility carousel
    const techSection = container.querySelector<HTMLElement>('#technology')
    expect(techSection).not.toBeNull()
    expect(within(techSection!).getByText('1 / 3 · Sensory-Friendly Suite')).toBeInTheDocument()
    fireEvent.click(within(techSection!).getByRole('button', { name: 'Next facility photo' }))
    expect(within(techSection!).getByText('2 / 3 · Kid-Sized Digital Scanner')).toBeInTheDocument()
    expect(
      techSection!.querySelector('img[src="/landing-assets/pediatric/img-10.webp"]'),
    ).not.toBeNull()

    // Native <details name="pediatric-faq"> accordion
    const faqDetails = container.querySelectorAll('details[name="pediatric-faq"]')
    expect(faqDetails.length).toBeGreaterThanOrEqual(4)
    expect(faqDetails[0]).toHaveAttribute('open')

    // Every booking CTA routes through tenant-scoped signupPath
    const bookingLinks = screen.getAllByRole('link', {
      name: /Book a Gentle First Visit|Book child's visit|Prepare your child’s visit|Claim Happy Visit Offer|Book first visit/i,
    })
    expect(bookingLinks.length).toBeGreaterThanOrEqual(6)
    for (const link of bookingLinks) {
      expect(link).toHaveAttribute('href', '/patient/signup?clinic=littlesmiles')
    }

    const signInLinks = screen.getAllByRole('link', { name: /sign in/i })
    expect(signInLinks.length).toBeGreaterThanOrEqual(2)
    for (const link of signInLinks) {
      expect(link).toHaveAttribute('href', '/login?clinic=littlesmiles')
    }
  })

  it('interactively switches the First Visit Guide — Ages 1 to 12 tabs and updates the parent checklist panel', () => {
    const props = makeProps(LITTLESMILES_CLINIC, LITTLESMILES_LANDING, 'LP')
    render(
      <MemoryRouter>
        <PediatricCareTemplate {...props} />
      </MemoryRouter>,
    )

    const tab1to3 = screen.getByRole('tab', { name: /Ages 1–3 · First Tooth & Lap Exam/i })
    const tab4to7 = screen.getByRole('tab', { name: /Ages 4–7 · Cavity Shield & Happy Brushing/i })
    const tab8to12 = screen.getByRole('tab', { name: /Ages 8–12 · Growing Smiles & Sealants/i })

    // Default active tab is Ages 1-3
    expect(tab1to3).toHaveAttribute('aria-selected', 'true')
    expect(tab4to7).toHaveAttribute('aria-selected', 'false')
    expect(tab8to12).toHaveAttribute('aria-selected', 'false')

    const initialPanel = screen.getByRole('tabpanel')
    expect(initialPanel).toHaveTextContent('Warm knee-to-knee exam')
    expect(initialPanel).toHaveTextContent('25–30 mins')

    // Switch to Ages 4-7
    fireEvent.click(tab4to7)
    expect(tab1to3).toHaveAttribute('aria-selected', 'false')
    expect(tab4to7).toHaveAttribute('aria-selected', 'true')
    const panel4to7 = screen.getByRole('tabpanel')
    expect(panel4to7).toHaveTextContent('tooth counter')
    expect(panel4to7).toHaveTextContent('30–40 mins')

    // Switch to Ages 8-12
    fireEvent.click(tab8to12)
    expect(tab4to7).toHaveAttribute('aria-selected', 'false')
    expect(tab8to12).toHaveAttribute('aria-selected', 'true')
    const panel8to12 = screen.getByRole('tabpanel')
    expect(panel8to12).toHaveTextContent('pit-and-fissure sealants')
    expect(panel8to12).toHaveTextContent('30–45 mins')

    const panelCta = within(panel8to12).getByRole('link', { name: /Prepare your child’s visit/i })
    expect(panelCta).toHaveAttribute('href', '/patient/signup?clinic=littlesmiles')

    // Keyboard navigation (Home returns to Ages 1-3, ArrowRight advances to Ages 4-7)
    fireEvent.keyDown(tab8to12, { key: 'Home' })
    expect(tab1to3).toHaveAttribute('aria-selected', 'true')
    fireEvent.keyDown(tab1to3, { key: 'ArrowRight' })
    expect(tab4to7).toHaveAttribute('aria-selected', 'true')
  })

  it('omits optional services, about, and pediatric team blocks cleanly when absent', () => {
    const minimalLanding: ClinicLandingPayload = {
      ...LITTLESMILES_LANDING,
      about_text: null,
      services: [],
      show_doctors_section: false,
    }
    const props = makeProps(LITTLESMILES_CLINIC, minimalLanding, 'LP')
    const { container } = render(
      <MemoryRouter>
        <PediatricCareTemplate {...props} />
      </MemoryRouter>,
    )

    expect(container.querySelector('#services')).toBeNull()
    expect(container.querySelector('#about')).toBeNull()
    expect(container.querySelector('#dentists')).toBeNull()
    for (const img of container.querySelectorAll('img')) {
      expect(img.getAttribute('src')).toMatch(/^\/landing-assets\/pediatric\/(logo|img-\d{2})\.webp$/)
    }
  })
})
