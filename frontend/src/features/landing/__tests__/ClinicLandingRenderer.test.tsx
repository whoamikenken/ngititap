import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../../../lib/api'
import type { ClinicLandingResponse } from '../../../types/api'
import { AllergyAlertBanner } from '../../patients/AllergyAlertBanner'
import { ClinicLandingRenderer } from '../ClinicLandingRenderer'

function renderLanding(initialEntry: string) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  })

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <ClinicLandingRenderer />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ClinicLandingRenderer theme sanitization & 404 handling', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
  })

  afterEach(() => {
    window.sessionStorage.clear()
    vi.restoreAllMocks()
  })

  it('sanitizes malicious theme tokens to safe defaults while rendering clinic branding', async () => {
    const payload: ClinicLandingResponse = {
      clinic: {
        id: '00000000-0000-0000-0000-000000000001',
        slug: 'smilecare',
        name: 'SmileCare Dental Studio',
        default_tooth_notation: 'fdi',
        plan_tier: 'reverse_trial',
      },
      landing: {
        theme_tokens: {
          primary: 'rgb(255, 0, 0); background: url(javascript:alert(1))',
          accent: 'var(--evil)',
          font: 'comic-sans' as ClinicLandingResponse['landing']['theme_tokens']['font'],
        },
        hero_title: 'Gentle, Modern Dental Care in Metro Manila',
        hero_subtitle: 'Digital FDI charting and transparent care.',
        about_text: null,
        services: [],
        clinic_hours: [],
        contact_info: {},
        show_doctors_section: false,
        updated_at: null,
      },
    }

    vi.spyOn(api, 'fetchClinicLanding').mockResolvedValueOnce(payload)

    const { container } = renderLanding('/?clinic=smilecare')

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: 'Gentle, Modern Dental Care in Metro Manila',
      }),
    ).toBeInTheDocument()

    const themedRoot = container.querySelector<HTMLElement>('[style*="--clinic-primary"]')
    expect(themedRoot).not.toBeNull()
    expect(themedRoot?.style.getPropertyValue('--clinic-primary')).toBe('#0F766E')
    expect(themedRoot?.style.getPropertyValue('--clinic-accent')).toBe('#14B8A6')
    expect(themedRoot?.className).toContain('font-clinic-inter')
  })

  it('renders a clean 404 Clinic Not Found alert when the clinic does not exist', async () => {
    vi.spyOn(api, 'fetchClinicLanding').mockRejectedValueOnce(
      new api.ApiRequestError('Clinic not found.', 404),
    )

    renderLanding('/?clinic=ghost-clinic')

    const alert = await screen.findByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Clinic Not Found' })).toBeInTheDocument()
    expect(alert).toHaveTextContent('ghost-clinic')
  })
})

describe('AllergyAlertBanner', () => {
  it('renders nothing when allergies list is empty', () => {
    const { container } = render(<AllergyAlertBanner allergies={[]} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('renders a high-contrast red alert banner for life-threatening allergies', () => {
    render(<AllergyAlertBanner allergies={['Penicillin', 'Lidocaine']} />)

    const alert = screen.getByRole('alert')
    expect(alert).toBeInTheDocument()
    expect(alert).toHaveTextContent('Life-Threatening Allergy Alert')
    expect(alert).toHaveTextContent('Penicillin · Lidocaine')
    expect(alert).toHaveClass('bg-red-600')
  })
})
