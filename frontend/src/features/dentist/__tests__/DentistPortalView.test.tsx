import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { apiRequest, createOdontogramEntry, fetchPatientOdontogram, fetchPatients } from '../../../lib/api'
import type { WorkspaceModuleViewProps } from '../../workspace/workspaceTypes'
import { DentistPortalView } from '../DentistPortalView'

vi.mock('../../../lib/api', () => ({
  apiRequest: vi.fn(),
  fetchPatients: vi.fn(),
  fetchPatientOdontogram: vi.fn(),
  createOdontogramEntry: vi.fn(),
  ApiRequestError: class extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
}))

vi.mock('../../odontogram/OdontogramChartView', () => ({
  OdontogramChartView: ({
    initialPatientId,
    defaultToothNotation,
    role,
  }: {
    initialPatientId?: string | null
    defaultToothNotation: string
    role: string
  }) => (
    <div data-testid="embedded-odontogram">
      <span>Embedded Odontogram</span>
      <span>Patient: {initialPatientId ?? 'none'}</span>
      <span>Notation: {defaultToothNotation}</span>
      <span>Role: {role}</span>
    </div>
  ),
}))

const mockedApiRequest = vi.mocked(apiRequest)
const mockedFetchPatients = vi.mocked(fetchPatients)
const mockedFetchPatientOdontogram = vi.mocked(fetchPatientOdontogram)
const mockedCreateOdontogramEntry = vi.mocked(createOdontogramEntry)

const OVERVIEW_MOCK = {
  patients: {
    active_count: 14,
    archived_count: 1,
    patient_cap: 50,
    plan_tier: 'reverse_trial',
  },
  today: {
    date: '2026-12-27',
    appointments_total: 4,
    checked_in_count: 1,
    in_chair_count: 1,
    completed_count: 1,
    walk_in_count: 1,
    upcoming: [],
  },
  financial: {
    today_collected_centavos: 350000,
    month_collected_centavos: 1200000,
    outstanding_ar_centavos: 150000,
    month_billed_centavos: 1350000,
  },
  my_today: {
    assigned_appointments_count: 3,
    next_appointment: {
      id: 'appt-1',
      patient_id: 'pat-1',
      patient_name: 'Clarissa Mendoza',
      dentist_user_id: 'doc-1',
      dentist_name: 'Dr. Maria Santos',
      chair_label: 'Chair 1',
      scheduled_start: '2026-12-27T09:00:00+08:00',
      scheduled_end: '2026-12-27T09:45:00+08:00',
      status: 'checked_in',
      visit_type: 'appointment',
      notes: 'Composite restoration #16 occlusal',
    },
    month_completed_count: 18,
  },
}

const COMMISSIONS_MOCK = {
  period: {
    from: '2026-12-01',
    to: '2026-12-31',
  },
  practitioner: {
    user_id: 'doc-1',
    name: 'Dr. Maria Santos',
    role: 'associate_dentist',
    specialty: 'General & Family Dentistry',
    prc_license_number: 'PRC-0045128',
    chair_assignment: 'Chair 1',
    commission_rate_bps: 4000,
    completed_visits: 5,
    gross_collections_centavos: 500000,
    commission_centavos: 200000,
  },
  completed_appointments: [
    {
      id: 'appt-done-1',
      patient_id: 'pat-1',
      patient_name: 'Clarissa Mendoza',
      chair_label: 'Chair 1',
      scheduled_start: '2026-12-20T10:00:00+08:00',
      scheduled_end: '2026-12-20T10:45:00+08:00',
      visit_type: 'appointment',
      notes: 'Scaling and polishing',
    },
  ],
}

const APPOINTMENTS_MOCK = {
  data: [
    {
      id: 'appt-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      dentist_user_id: 'doc-1',
      chair_label: 'Chair 1',
      scheduled_start: '2026-12-27T09:00:00+08:00',
      scheduled_end: '2026-12-27T09:45:00+08:00',
      status: 'scheduled',
      visit_type: 'appointment',
      notes: 'Composite restoration #16 occlusal',
      created_at: null,
      updated_at: null,
      deleted_at: null,
      patient: {
        id: 'pat-1',
        first_name: 'Clarissa',
        last_name: 'Mendoza',
        phone: '+639175001122',
        life_threatening_allergies: ['Penicillin', 'Latex'],
      },
      dentist: {
        id: 'doc-1',
        name: 'Dr. Maria Santos',
      },
    },
    {
      id: 'appt-2',
      clinic_id: 'clinic-1',
      patient_id: 'pat-2',
      dentist_user_id: 'doc-1',
      chair_label: 'Chair 2',
      scheduled_start: '2026-12-27T10:00:00+08:00',
      scheduled_end: '2026-12-27T10:30:00+08:00',
      status: 'in_chair',
      visit_type: 'walk_in',
      notes: 'Emergency toothache evaluation',
      created_at: null,
      updated_at: null,
      deleted_at: null,
      patient: {
        id: 'pat-2',
        first_name: 'Mateo',
        last_name: 'Villanueva',
        phone: '+639175003344',
        life_threatening_allergies: [],
      },
      dentist: {
        id: 'doc-1',
        name: 'Dr. Maria Santos',
      },
    },
  ],
  meta: {
    total: 2,
    walk_in_waiting_count: 0,
    in_chair_count: 1,
    completed_count: 0,
    providers: [{ id: 'doc-1', name: 'Dr. Maria Santos', role: 'associate_dentist' }],
  },
}

const PATIENTS_MOCK = {
  data: [
    {
      id: 'pat-1',
      clinic_id: 'clinic-1',
      user_id: 'u-pat-1',
      first_name: 'Clarissa',
      last_name: 'Mendoza',
      birthdate: '1992-04-12',
      sex: 'female',
      phone: '+639175001122',
      email: 'clarissa@example.test',
      guardian_name: null,
      life_threatening_allergies: ['Penicillin', 'Latex'],
      medical_history_json: {},
      is_walk_in: false,
      created_at: null,
      updated_at: null,
      deleted_at: null,
      consents: [{ id: 'c-1', consent_version: 'ra10173-v1.0', consented_at: '2026-12-01T00:00:00Z' }],
    },
  ],
  meta: {
    active_count: 1,
    patient_cap: 50,
    plan_tier: 'reverse_trial',
    cap_enforced: false,
  },
}

const TREATMENT_PLANS_MOCK = {
  data: [
    {
      id: 'tp-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      created_by_user_id: 'doc-1',
      created_by_name: 'Dr. Maria Santos',
      title: 'Comprehensive Restorative Plan',
      status: 'approved',
      notes: 'Phase 1 this month.',
      approved_at: '2026-12-20T00:00:00Z',
      total_estimated_centavos: 250000,
      phase_summaries: [{ phase_number: 1, item_count: 1, estimated_cost_centavos: 250000 }],
      items: [
        {
          id: 'item-1',
          clinic_id: 'clinic-1',
          treatment_plan_id: 'tp-1',
          phase_number: 1,
          tooth_fdi: 16,
          notation: null,
          procedure_code: 'D2391',
          description: 'Composite Restoration #16 Occlusal',
          estimated_cost_centavos: 250000,
          status: 'planned',
          sort_order: 0,
          created_at: null,
          updated_at: null,
          deleted_at: null,
        },
      ],
      created_at: null,
      updated_at: null,
      deleted_at: null,
    },
  ],
  meta: {
    patient_id: 'pat-1',
    total_plans: 1,
    total_estimated_centavos: 250000,
  },
}

const CLINICAL_NOTES_MOCK = {
  data: [
    {
      id: 'note-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      author_user_id: 'doc-1',
      author_name: 'Dr. Maria Santos',
      appointment_id: 'appt-1',
      appointment: null,
      subjective: 'Cold sensitivity on upper right molar.',
      objective: 'Occlusal pit caries on #16.',
      assessment: 'Dentinal caries #16.',
      plan: 'Composite filling #16 occlusal.',
      recorded_at: '2026-12-26T09:30:00+08:00',
      created_at: '2026-12-26T09:30:00+08:00',
      updated_at: '2026-12-26T09:30:00+08:00',
      deleted_at: null,
    },
  ],
  meta: {
    patient_id: 'pat-1',
    total_notes: 1,
  },
}

function renderDentistPortal(overrides: Partial<WorkspaceModuleViewProps> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const props: WorkspaceModuleViewProps = {
    token: 'test-token',
    clinicId: 'clinic-1',
    clinicSlug: 'smilecare',
    clinicName: 'SmileCare Dental Studio',
    role: 'associate_dentist',
    currentUserId: 'doc-1',
    currentUserName: 'Dr. Maria Santos',
    defaultToothNotation: 'fdi',
    onNavigateTab: vi.fn(),
    onOpenPatientChart: vi.fn(),
    ...overrides,
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <div className="hc-workspace-scope" data-workspace-theme="light">
        <DentistPortalView {...props} />
      </div>
    </QueryClientProvider>,
  )
}

describe('DentistPortalView — 5-View Dentist Portal & Mobile Navigation', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset()
    mockedFetchPatients.mockReset()
    mockedFetchPatientOdontogram.mockReset()
    mockedCreateOdontogramEntry.mockReset()

    mockedFetchPatients.mockResolvedValue(PATIENTS_MOCK as never)
    mockedFetchPatientOdontogram.mockResolvedValue({
      data: [
        {
          id: 'od-1',
          clinic_id: 'clinic-1',
          patient_id: 'pat-1',
          recorded_by_user_id: 'doc-1',
          recorded_by_name: 'Dr. Maria Santos',
          tooth_fdi: 16,
          display_tooth: '16',
          notation: {
            fdi: '16',
            universal: '3',
            palmer: 'UR6',
            palmer_symbol: '6┘',
            dentition: 'permanent',
          },
          surface: 'whole',
          condition_code: 'crown',
          notes: 'Zirconia Crown Phase 2/3 · Shade A2',
          recorded_at: '2026-12-26T09:00:00Z',
          created_at: '2026-12-26T09:00:00Z',
          updated_at: '2026-12-26T09:00:00Z',
          deleted_at: null,
        },
        {
          id: 'od-2',
          clinic_id: 'clinic-1',
          patient_id: 'pat-1',
          recorded_by_user_id: 'doc-1',
          recorded_by_name: 'Dr. Maria Santos',
          tooth_fdi: 11,
          display_tooth: '11',
          notation: {
            fdi: '11',
            universal: '8',
            palmer: 'UR1',
            palmer_symbol: '1┘',
            dentition: 'permanent',
          },
          surface: 'mesial',
          condition_code: 'caries',
          notes: 'Incipient mesial enamel lesion',
          recorded_at: '2026-12-26T09:05:00Z',
          created_at: '2026-12-26T09:05:00Z',
          updated_at: '2026-12-26T09:05:00Z',
          deleted_at: null,
        },
      ],
      meta: {
        patient_id: 'pat-1',
        default_tooth_notation: 'fdi',
        display_notation: 'fdi',
        total_entries: 2,
      },
    })
    mockedCreateOdontogramEntry.mockResolvedValue({
      message: 'Odontogram entry recorded.',
      entry: {
        id: 'od-3',
        clinic_id: 'clinic-1',
        patient_id: 'pat-1',
        recorded_by_user_id: 'doc-1',
        recorded_by_name: 'Dr. Maria Santos',
        tooth_fdi: 16,
        display_tooth: '16',
        notation: {
          fdi: '16',
          universal: '3',
          palmer: 'UR6',
          palmer_symbol: '6┘',
          dentition: 'permanent',
        },
        surface: 'mesial',
        condition_code: 'composite_filling',
        notes: 'Shade A2 composite placed',
        recorded_at: '2026-12-27T10:00:00Z',
        created_at: '2026-12-27T10:00:00Z',
        updated_at: '2026-12-27T10:00:00Z',
        deleted_at: null,
      },
    })

    mockedApiRequest.mockImplementation(async (path, options) => {
      if (path.startsWith('/api/v1/notifications')) {
        return { data: [], meta: { unread_count: 0 } }
      }
      if (path.startsWith('/api/v1/dashboard/overview')) {
        return OVERVIEW_MOCK
      }
      if (path.startsWith('/api/v1/reports/my-commissions')) {
        return COMMISSIONS_MOCK
      }
      if (path.match(/^\/api\/v1\/appointments\/[^/]+\/status$/) && options?.method === 'PATCH') {
        return {
          message: 'Appointment transitioned.',
          appointment: {
            ...APPOINTMENTS_MOCK.data[0],
            status: (options.body as { status: string }).status,
          },
        }
      }
      if (path.startsWith('/api/v1/appointments')) {
        return APPOINTMENTS_MOCK
      }
      if (path.match(/^\/api\/v1\/patients\/[^/]+\/treatment-plans/)) {
        return TREATMENT_PLANS_MOCK
      }
      if (
        path.match(/^\/api\/v1\/patients\/[^/]+\/clinical-notes/) &&
        options?.method === 'POST'
      ) {
        return {
          message: 'Clinical SOAP note recorded.',
          clinical_note: {
            ...CLINICAL_NOTES_MOCK.data[0],
            id: 'note-2',
            ...(options.body as Record<string, string>),
          },
        }
      }
      if (path.match(/^\/api\/v1\/patients\/[^/]+\/clinical-notes/)) {
        return CLINICAL_NOTES_MOCK
      }
      if (path.startsWith('/api/v1/patients')) {
        return PATIENTS_MOCK
      }
      throw new Error(`Unhandled mock path: ${path}`)
    })
  })

  it('renders My Dashboard by default with greeting, KPIs, Next Patient hero card, and both desktop/mobile navigation bars', async () => {
    const user = userEvent.setup()
    renderDentistPortal()

    expect(screen.getByRole('heading', { name: 'Good day, Dr. Maria Santos' })).toBeVisible()
    expect(screen.getByRole('heading', { name: /Chairside Workbench/ })).toBeVisible()

    // Desktop pill nav & Mobile 5-icon bottom nav
    const desktopNav = screen.getByRole('navigation', { name: 'Dentist portal navigation' })
    expect(within(desktopNav).getByRole('button', { name: 'My Dashboard' })).toHaveAttribute(
      'data-active',
      'true',
    )
    const mobileNav = screen.getByRole('navigation', { name: 'Dentist mobile navigation' })
    expect(within(mobileNav).getByRole('button', { name: 'Dashboard' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('button', { name: 'Schedule' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('button', { name: 'Patients' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('button', { name: 'Chart' })).toBeInTheDocument()
    expect(within(mobileNav).getByRole('button', { name: 'Pay' })).toBeInTheDocument()

    // Wait for KPI & Next Patient data
    expect(await screen.findByText('₱2,000.00')).toBeVisible()
    expect(screen.getByText('18')).toBeVisible()
    const nextHero = screen.getByRole('region', { name: 'Next Patient in Chair' })
    expect(within(nextHero).getByText('Clarissa Mendoza')).toBeVisible()

    // Quick Start Chairside Odontogram jumps directly to Odontogram with pat-1
    await user.click(within(nextHero).getByRole('button', { name: /Start Chairside Odontogram/ }))
    expect(screen.getByTestId('embedded-odontogram')).toHaveTextContent('Patient: pat-1')
    expect(screen.getByTestId('embedded-odontogram')).toHaveTextContent('Notation: fdi')
  })

  it('supports My Schedule scope toggle, quick chairside status transitions, and Open Odontogram shortcut', async () => {
    const user = userEvent.setup()
    renderDentistPortal()

    const desktopNav = screen.getByRole('navigation', { name: 'Dentist portal navigation' })
    await user.click(within(desktopNav).getByRole('button', { name: 'My Schedule' }))

    expect(await screen.findByText('Clarissa Mendoza')).toBeVisible()
    expect(screen.getByText('Allergy: Penicillin, Latex')).toBeVisible()

    // Quick status transition: Check In on scheduled appointment
    await user.click(screen.getByRole('button', { name: 'Check In' }))
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/appointments/appt-1/status',
        expect.objectContaining({
          method: 'PATCH',
          body: { status: 'checked_in' },
          clinicSlug: 'smilecare',
        }),
      )
    })

    // Toggle to All Clinic Appointments (no dentist_user_id query param)
    await user.click(screen.getByRole('button', { name: 'All Clinic Appointments' }))
    await waitFor(() => {
      const clinicCalls = mockedApiRequest.mock.calls.filter(
        ([path]) =>
          path.startsWith('/api/v1/appointments?date=') && !path.includes('dentist_user_id='),
      )
      expect(clinicCalls.length).toBeGreaterThan(0)
    })

    // Open Odontogram directly from appointment card
    const openButtons = screen.getAllByRole('button', { name: 'Open Odontogram' })
    await user.click(openButtons[0])
    expect(screen.getByTestId('embedded-odontogram')).toHaveTextContent('Patient: pat-1')
  })

  it('displays My Patients & History with persistent AllergyAlertBanner, Treatment Plans, and Private SOAP Notes creation', async () => {
    const user = userEvent.setup()
    renderDentistPortal()

    const desktopNav = screen.getByRole('navigation', { name: 'Dentist portal navigation' })
    await user.click(within(desktopNav).getByRole('button', { name: 'My Patients & History' }))

    // Persistent high-contrast red AllergyAlertBanner
    expect(await screen.findByRole('alert')).toHaveTextContent('Life-Threatening Allergy Alert')
    expect(screen.getByRole('alert')).toHaveTextContent('Penicillin · Latex')

    // Treatment plans & existing SOAP note
    expect(await screen.findByText('Comprehensive Restorative Plan')).toBeVisible()
    expect(await screen.findByText('Cold sensitivity on upper right molar.')).toBeVisible()

    // Create new private Clinical SOAP Note
    await user.click(screen.getByRole('button', { name: 'New SOAP Note' }))
    await user.type(screen.getByLabelText(/Subjective/), 'Follow-up post filling')
    await user.type(screen.getByLabelText(/Objective/), 'Restoration margins intact')
    await user.type(screen.getByLabelText(/Assessment/), 'Healing well')
    await user.type(screen.getByLabelText(/Plan/), '6-month recall')
    await user.click(screen.getByRole('button', { name: 'Save SOAP Note' }))

    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/patients/pat-1/clinical-notes',
        expect.objectContaining({
          method: 'POST',
          clinicSlug: 'smilecare',
          body: {
            subjective: 'Follow-up post filling',
            objective: 'Restoration margins intact',
            assessment: 'Healing well',
            plan: '6-month recall',
          },
        }),
      )
    })
  })

  it('displays My Reports & Commission with PRC license, specialty, bps->% rate, gross, payout, and completed visits', async () => {
    const user = userEvent.setup()
    renderDentistPortal()

    const desktopNav = screen.getByRole('navigation', { name: 'Dentist portal navigation' })
    await user.click(within(desktopNav).getByRole('button', { name: 'My Reports & Commission' }))

    expect(await screen.findByText('PRC-0045128')).toBeVisible()
    expect(screen.getByText('General & Family Dentistry')).toBeVisible()
    expect(screen.getAllByText('40%').length).toBeGreaterThan(0)
    expect(screen.getByText('₱5,000.00')).toBeVisible()
    expect(screen.getByText('₱2,000.00')).toBeVisible()
    expect(screen.getAllByText('Clarissa Mendoza').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Scaling and polishing').length).toBeGreaterThan(0)
  })

  it('renders NotificationsBell in header and MobileChairsideOdontogram with Q1-Q4 selector, 5-surface tap pills, and chairside persistence', async () => {
    const user = userEvent.setup()
    renderDentistPortal()

    // NotificationsBell mounted in Dentist Portal header
    expect(screen.getByRole('button', { name: /Notifications/i })).toBeInTheDocument()

    // Open Chairside Odontogram tab
    const desktopNav = screen.getByRole('navigation', { name: 'Dentist portal navigation' })
    await user.click(within(desktopNav).getByRole('button', { name: 'Chairside Odontogram' }))

    expect(screen.getByRole('heading', { name: 'Chairside Odontogram' })).toBeVisible()

    // Quadrant Selector Pills (Q1–Q4)
    expect(screen.getByRole('button', { name: 'Q1 (18–11)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Q2 (21–28)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Q3 (31–38)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Q4 (48–41)' })).toBeInTheDocument()

    // Tooth #16 focused inspector + status badge from mocked odontogram
    expect(await screen.findByRole('button', { name: 'Tooth #16, Crown' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tooth #16 (Upper Right 1st Molar)' })).toBeInTheDocument()

    // Tap surface M, select Composite Filling, type note, and save
    await user.click(screen.getByRole('button', { name: 'Mesial (M)' }))
    await user.selectOptions(screen.getByLabelText('Update Condition'), 'composite_filling')
    await user.clear(screen.getByLabelText('Chairside Clinical Note'))
    await user.type(screen.getByLabelText('Chairside Clinical Note'), 'Shade A2 composite placed')
    await user.click(screen.getByRole('button', { name: /Save Chairside Entry/i }))

    await waitFor(() => {
      expect(mockedCreateOdontogramEntry).toHaveBeenCalledWith(
        'test-token',
        'smilecare',
        'pat-1',
        {
          tooth_fdi: 16,
          surface: 'mesial',
          condition_code: 'composite_filling',
          notes: 'Shade A2 composite placed',
        },
        expect.any(String),
      )
    })

    expect(await screen.findByText('Chairside entry saved for Tooth #16.')).toBeInTheDocument()

    // Switch to Q2 and verify quadrant heading updates
    await user.click(screen.getByRole('button', { name: 'Q2 (21–28)' }))
    expect(screen.getByRole('heading', { name: 'Upper Left (Quadrant 2)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Tooth #26 (Upper Left 1st Molar)' })).toBeInTheDocument()
  })
})
