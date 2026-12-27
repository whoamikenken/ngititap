import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../lib/api'
import type { ClinicLandingResponse } from '../../../types/api'
import { LandingBuilderPanel } from '../../settings/LandingBuilderPanel'
import { LandingAccordionGroup } from '../components/LandingAccordionGroup'
import { LandingFooter } from '../components/LandingFooter'
import { LandingHeader } from '../components/LandingHeader'
import { LandingHoursContactSection } from '../components/LandingHoursContactSection'
import { LandingMobileStickyCta } from '../components/LandingMobileStickyCta'
import { LandingServiceCard } from '../components/LandingServiceCard'

const MOCK_CLINIC: ClinicLandingResponse['clinic'] = {
  id: '00000000-0000-0000-0000-000000000001',
  slug: 'smilecare',
  name: 'SmileCare Dental Studio',
  default_tooth_notation: 'fdi',
  plan_tier: 'reverse_trial',
}

describe('Zone 1 shared landing primitives', () => {
  it('toggles accessible mobile navigation drawer in LandingHeader and preserves Zone 2 links', () => {
    render(
      <MemoryRouter>
        <LandingHeader
          clinic={MOCK_CLINIC}
          monogram="SD"
          signupPath="/patient/signup?clinic=smilecare"
          loginPath="/login?clinic=smilecare"
          navLinks={[
            { label: 'Treatments', href: '#services' },
            { label: 'Hours', href: '#contact' },
          ]}
          phone="+639171234567"
        />
      </MemoryRouter>,
    )

    const toggle = screen.getByRole('button', { name: 'Open navigation menu' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')

    fireEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('navigation', { name: 'Mobile clinic navigation' })).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
  })

  it('renders native semantic <details name> accordions in LandingAccordionGroup', () => {
    const { container } = render(
      <LandingAccordionGroup
        groupName="family-faq"
        items={[
          { id: 'q1', question: 'What happens first?', answer: 'A gentle exam.' },
          { id: 'q2', question: 'Are emergencies seen?', answer: 'Yes, same day.' },
        ]}
      />,
    )

    const detailsList = container.querySelectorAll('details[name="family-faq"]')
    expect(detailsList).toHaveLength(2)
    expect(detailsList[0]).toHaveAttribute('open')
    expect(detailsList[1]).not.toHaveAttribute('open')
  })

  it('renders service card, hours/contact, mobile sticky CTA, and footer safely', () => {
    render(
      <MemoryRouter>
        <LandingServiceCard
          variant="action"
          index={0}
          service={{
            name: 'Preventive Hygiene',
            description: 'Gentle ultrasonic scaling and oral wellness check.',
            duration_minutes: 45,
          }}
          ctaLabel="Book visit"
          ctaTo="/patient/signup?clinic=smilecare"
        />
        <LandingHoursContactSection
          clinic={MOCK_CLINIC}
          clinicHours={[{ day: 'Mon–Fri', hours: '09:00 AM – 06:00 PM' }]}
          contactInfo={{
            address: 'Makati City',
            phone: '+639171234567',
            email: 'hello@smilecare.test',
          }}
          signupPath="/patient/signup?clinic=smilecare"
          loginPath="/login?clinic=smilecare"
        />
        <LandingFooter
          clinic={MOCK_CLINIC}
          monogram="SD"
          signupPath="/patient/signup?clinic=smilecare"
          loginPath="/login?clinic=smilecare"
        />
        <LandingMobileStickyCta
          signupPath="/patient/signup?clinic=smilecare"
          phone="+639171234567"
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('Preventive Hygiene')).toBeInTheDocument()
    expect(screen.getByText('09:00 AM – 06:00 PM')).toBeInTheDocument()
    expect(screen.getByText(/Secured by NgitiTap Multi-Tenant Dental Cloud/)).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Quick clinic actions' })).toBeInTheDocument()
  })
})

describe('Zone 3 LandingBuilderPanel template & font selector', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('lets clinic owners select among 5 templates and alata-instrument font and saves theme_tokens', async () => {
    const initialLanding: ClinicLandingResponse = {
      clinic: MOCK_CLINIC,
      landing: {
        theme_tokens: {
          primary: '#005454',
          accent: '#14B8A6',
          font: 'inter',
          template: 'classic',
        },
        hero_title: 'Gentle Dental Care',
        hero_subtitle: 'Preventive care for the whole family.',
        about_text: 'Trusted dental studio.',
        services: [
          {
            name: 'Cleaning',
            description: 'Routine prophylaxis.',
            duration_minutes: 45,
          },
        ],
        clinic_hours: [{ day: 'Mon–Fri', hours: '9:00 AM – 6:00 PM' }],
        contact_info: { phone: '+639171234567' },
        show_doctors_section: true,
        updated_at: null,
      },
    }

    vi.spyOn(api, 'fetchClinicLanding').mockResolvedValue(initialLanding)
    const updateSpy = vi.spyOn(api, 'updateClinicLandingConfig').mockResolvedValue({
      message: 'Clinic landing configuration updated.',
      landing: {
        ...initialLanding.landing,
        theme_tokens: {
          primary: '#005454',
          accent: '#14B8A6',
          font: 'alata-instrument',
          template: 'pediatric_care',
        },
      },
    })

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <LandingBuilderPanel token="test-token" clinicSlug="smilecare" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const pediatricBtn = await screen.findByRole('button', { name: /Pediatric Dental Care/i })
    expect(screen.getByRole('link', { name: /Open Live Page/i })).toHaveAttribute(
      'href',
      '/?clinic=smilecare',
    )

    fireEvent.click(pediatricBtn)
    expect(pediatricBtn).toHaveAttribute('aria-pressed', 'true')

    const fontSelect = screen.getByLabelText('Allowlisted Font Token')
    fireEvent.change(fontSelect, { target: { value: 'alata-instrument' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save & Bust Clinic Cache' }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'test-token',
        'smilecare',
        expect.objectContaining({
          theme_tokens: {
            template: 'pediatric_care',
            primary: '#005454',
            accent: '#14B8A6',
            font: 'alata-instrument',
          },
        }),
      )
    })
  })
})
