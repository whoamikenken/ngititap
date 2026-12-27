import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, apiRequest } from '../../../lib/api'
import type { WorkspaceModuleViewProps } from '../../workspace/workspaceTypes'
import { OperationsOverviewView } from '../OperationsOverviewView'
import { DentistsRosterView } from '../../roster/DentistsRosterView'
import { ReportsCommissionsView } from '../../reports/ReportsCommissionsView'
import { buildReportsCsv } from '../../reports/reportsApi'

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>()
  return {
    ...actual,
    apiRequest: vi.fn(),
  }
})

const mockedApiRequest = vi.mocked(apiRequest)

function makeBaseProps(
  overrides: Partial<WorkspaceModuleViewProps> = {},
): WorkspaceModuleViewProps {
  return {
    token: 'test-token-123',
    clinicId: 'clinic-uuid-1',
    clinicSlug: 'smilecare',
    clinicName: 'SmileCare Dental Studio',
    role: 'owner',
    currentUserId: 'user-owner-1',
    currentUserName: 'Dr. Maria Santos, DMD',
    defaultToothNotation: 'fdi',
    onNavigateTab: vi.fn(),
    onOpenPatientChart: vi.fn(),
    ...overrides,
  }
}

function renderWithQuery(ui: ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <div className="hc-workspace-scope" data-workspace-theme="light">
        {ui}
      </div>
    </QueryClientProvider>,
  )
}

const MOCK_OVERVIEW = {
  patients: {
    active_count: 34,
    archived_count: 3,
    patient_cap: 50,
    plan_tier: 'reverse_trial',
  },
  today: {
    date: '2026-12-27',
    appointments_total: 9,
    checked_in_count: 2,
    in_chair_count: 1,
    completed_count: 4,
    walk_in_count: 2,
    upcoming: [
      {
        id: 'appt-1',
        patient_id: 'pat-1',
        patient_name: 'Clarissa Mendoza',
        life_threatening_allergies: ['Penicillin'],
        dentist_user_id: 'user-owner-1',
        dentist_name: 'Dr. Maria Santos, DMD',
        chair_label: 'Chair 1',
        scheduled_start: '2026-12-27T09:00:00+08:00',
        scheduled_end: '2026-12-27T09:45:00+08:00',
        status: 'in_chair',
        visit_type: 'appointment',
        notes: 'Scaling and polishing',
      },
    ],
  },
  financial: {
    today_collected_centavos: 1250000,
    month_collected_centavos: 18540050,
    outstanding_ar_centavos: 4250000,
    month_billed_centavos: 22790050,
  },
  reminders: {
    pending_count: 5,
    due_now_count: 2,
  },
  inventory: {
    low_stock_count: 3,
    total_items: 24,
  },
  lab_cases: {
    active_count: 4,
    overdue_count: 1,
  },
  consents: {
    total_consents: 31,
    patients_missing_consent_count: 2,
  },
  recent_activity: [
    {
      id: 'audit-1',
      action: 'invoice.payment_recorded',
      actor_name: 'Dr. Maria Santos, DMD',
      created_at: '2026-12-27T02:30:00Z',
      auditable_type: 'Invoice',
      auditable_id: 'inv-1',
    },
  ],
  my_today: {
    assigned_appointments_count: 4,
    next_appointment: null,
    month_completed_count: 19,
  },
}

const MOCK_STAFF_ROSTER = {
  data: [
    {
      id: 'mem-owner-1',
      clinic_id: 'clinic-uuid-1',
      user_id: 'user-owner-1',
      role: 'owner',
      is_active: true,
      prc_license_number: 'PRC-0045128',
      specialty: 'General & Family Dentistry',
      commission_rate_bps: 4000,
      chair_assignment: 'Chair 1',
      availability_json: [{ day: 'Mon', start: '09:00', end: '17:00' }],
      user: {
        id: 'user-owner-1',
        name: 'Dr. Maria Santos, DMD',
        email: 'admin@smilecare.com',
        phone: '+639171234567',
      },
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
    },
    {
      id: 'mem-assoc-1',
      clinic_id: 'clinic-uuid-1',
      user_id: 'user-assoc-1',
      role: 'associate_dentist',
      is_active: true,
      prc_license_number: 'PRC-0088192',
      specialty: 'Orthodontics',
      commission_rate_bps: 3550,
      chair_assignment: 'Chair 2',
      availability_json: [{ day: 'Wed', start: '10:00', end: '18:00' }],
      user: {
        id: 'user-assoc-1',
        name: 'Dr. Paolo Reyes, DMD',
        email: 'paolo@smilecare.com',
        phone: '+639179998877',
      },
      created_at: '2026-12-05T00:00:00Z',
      updated_at: '2026-12-05T00:00:00Z',
    },
  ],
  meta: {
    total: 2,
    active_count: 2,
    active_owner_count: 1,
  },
}

const MOCK_DENTISTS_READONLY = {
  data: [
    {
      user_id: 'user-owner-1',
      name: 'Dr. Maria Santos, DMD',
      role: 'owner',
      specialty: 'General & Family Dentistry',
      prc_license_number: 'PRC-0045128',
      chair_assignment: 'Chair 1',
      availability_json: [{ day: 'Mon', start: '09:00', end: '17:00' }],
    },
  ],
  meta: {
    total: 1,
  },
}

const MOCK_REPORTS_SUMMARY = {
  period: { from: '2026-12-01', to: '2026-12-31' },
  revenue: {
    billed_centavos: 1200000,
    collected_centavos: 950000,
    outstanding_centavos: 250000,
    vat_centavos: 101786,
    sc_pwd_discount_centavos: 50000,
    invoice_count: 12,
    paid_invoice_count: 9,
    sc_pwd_invoice_count: 2,
  },
  collections_by_method: {
    cash: { amount_centavos: 450000, count: 5 },
    gcash: { amount_centavos: 350000, count: 3 },
    maya: { amount_centavos: 150000, count: 1 },
    bank_transfer: { amount_centavos: 0, count: 0 },
    card: { amount_centavos: 0, count: 0 },
    hmo: { amount_centavos: 0, count: 0 },
  },
  appointments: {
    total: 20,
    completed: 16,
    cancelled: 2,
    no_show: 1,
    walk_in: 4,
  },
  daily_collections: [{ date: '2026-12-27', amount_centavos: 350000, payment_count: 3 }],
}

const MOCK_OWNER_COMMISSIONS = {
  period: { from: '2026-12-01', to: '2026-12-31' },
  data: [
    {
      user_id: 'user-owner-1',
      name: 'Dr. Maria Santos, DMD',
      role: 'owner',
      specialty: 'General & Family Dentistry',
      prc_license_number: 'PRC-0045128',
      commission_rate_bps: 4000,
      completed_visits: 10,
      gross_collections_centavos: 600000,
      commission_centavos: 240000,
    },
    {
      user_id: 'user-assoc-1',
      name: 'Dr. Paolo Reyes, DMD',
      role: 'associate_dentist',
      specialty: 'Orthodontics',
      prc_license_number: 'PRC-0088192',
      commission_rate_bps: 3500,
      completed_visits: 6,
      gross_collections_centavos: 350000,
      commission_centavos: 122500,
    },
  ],
  totals: {
    completed_visits: 16,
    gross_collections_centavos: 950000,
    commission_centavos: 362500,
    unassigned_collections_centavos: 0,
  },
}

const MOCK_MY_COMMISSIONS = {
  period: { from: '2026-12-01', to: '2026-12-31' },
  practitioner: {
    user_id: 'user-assoc-1',
    name: 'Dr. Paolo Reyes, DMD',
    role: 'associate_dentist',
    specialty: 'Orthodontics',
    prc_license_number: 'PRC-0088192',
    commission_rate_bps: 3500,
    completed_visits: 6,
    gross_collections_centavos: 350000,
    commission_centavos: 122500,
    chair_assignment: 'Chair 2',
  },
  completed_appointments: [
    {
      id: 'appt-done-1',
      patient_id: 'pat-9',
      patient_name: 'Mateo Villanueva',
      chair_label: 'Chair 2',
      scheduled_start: '2026-12-20T10:00:00+08:00',
      scheduled_end: '2026-12-20T10:45:00+08:00',
      visit_type: 'appointment',
      notes: 'Braces adjustment',
    },
  ],
}

describe('Zone 3 Admin Modules — Operations Overview, Dentists & Roster, Reports & Commissions', () => {
  beforeEach(() => {
    mockedApiRequest.mockReset()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('OperationsOverviewView renders 4 KPI bento cards, interactive Patient Flow Board with allergy badge, cross-module summaries, operational alerts, and audit activity', async () => {
    const user = userEvent.setup()
    const props = makeBaseProps()
    mockedApiRequest.mockResolvedValueOnce(MOCK_OVERVIEW)

    renderWithQuery(<OperationsOverviewView {...props} />)

    expect(await screen.findAllByText('₱185,400.50')).toHaveLength(2)
    expect(screen.getAllByText('₱42,500.00').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('34')).toBeVisible()
    expect(screen.getByText('/ 50 cap')).toBeVisible()
    expect(screen.getByText('Clarissa Mendoza')).toBeVisible()
    expect(screen.getByText(/Allergy: Penicillin/i)).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Patient Flow Board' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Billing Ledger & SC/PWD Math' })).toBeVisible()
    expect(screen.getByRole('heading', { name: '5-Surface FDI Odontogram' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Treatment Plans' })).toBeVisible()
    expect(screen.getByRole('heading', { name: 'Reminders & Recall' })).toBeVisible()
    expect(screen.getByText('Invoice · Payment Recorded')).toBeVisible()

    // Click upcoming patient -> opens patient chart
    await user.click(screen.getByRole('button', { name: 'Clarissa Mendoza' }))
    expect(props.onOpenPatientChart).toHaveBeenCalledWith('pat-1', 'odontogram')

    // Click Schedule & Queue button
    await user.click(screen.getByRole('button', { name: /Schedule & Queue/i }))
    expect(props.onNavigateTab).toHaveBeenCalledWith('schedule')

    // Click Operational Alert -> jumps to consents
    await user.click(screen.getByRole('button', { name: /Missing RA 10173 Consents/i }))
    expect(props.onNavigateTab).toHaveBeenCalledWith('consents')
  })

  it('DentistsRosterView (owner) renders PRC & commission %, invites staff, and handles last-active-owner 422 protection', async () => {
    const user = userEvent.setup()
    const props = makeBaseProps({ role: 'owner' })

    mockedApiRequest.mockImplementation(async (path, options) => {
      if (path === '/api/v1/clinic/staff' && (!options?.method || options.method === 'GET')) {
        return MOCK_STAFF_ROSTER
      }
      if (path === '/api/v1/clinic/staff/invite' && options?.method === 'POST') {
        return {
          message: 'Staff member invited successfully.',
          staff: MOCK_STAFF_ROSTER.data[1],
          user_created: true,
          reactivated: false,
          temporary_password: 'TempPass!2026',
        }
      }
      if (path === '/api/v1/clinic/staff/mem-owner-1' && options?.method === 'PATCH') {
        throw new ApiRequestError(
          'Cannot demote or deactivate the last active owner of the clinic.',
          422,
          { is_active: ['Cannot deactivate the last active owner of the clinic.'] },
        )
      }
      throw new Error(`Unexpected apiRequest: ${path}`)
    })

    renderWithQuery(<DentistsRosterView {...props} />)

    expect(await screen.findByText('PRC-0045128')).toBeVisible()
    expect(screen.getByText('40%')).toBeVisible()
    expect(screen.getByText('35.5%')).toBeVisible()
    expect(screen.getByText('Mon 09:00–17:00')).toBeVisible()

    // Invite Practitioner modal
    await user.click(screen.getByRole('button', { name: /Invite Practitioner \/ Staff/i }))
    const dialog = screen.getByRole('dialog', { name: /Invite Practitioner or Staff/i })
    await user.type(within(dialog).getByLabelText(/Full Name/i), 'Dr. Elena Cruz, DMD')
    await user.type(within(dialog).getByLabelText(/Work Email/i), 'elena@smilecare.com')
    await user.click(within(dialog).getByRole('button', { name: /Send Staff Invite/i }))

    expect(await screen.findByText('TempPass!2026')).toBeVisible()

    // Edit Profile modal -> attempt to deactivate last active owner -> 422 error shown
    const editButtons = screen.getAllByRole('button', { name: /Edit Profile/i })
    await user.click(editButtons[0])
    const editDialog = screen.getByRole('dialog', { name: /Edit Practitioner Profile/i })
    expect(within(editDialog).getByText(/Last Active Owner Protection/i)).toBeVisible()

    await user.click(within(editDialog).getByLabelText(/Active Clinic Membership/i))
    await user.click(within(editDialog).getByRole('button', { name: /Save Profile Changes/i }))

    expect(
      await within(editDialog).findByText(
        /Cannot demote or deactivate the last active owner of the clinic/i,
      ),
    ).toBeVisible()
  })

  it('DentistsRosterView (non-owner) fetches read-only /api/v1/clinic/dentists without commission rates', async () => {
    const props = makeBaseProps({ role: 'associate_dentist' })
    mockedApiRequest.mockResolvedValueOnce(MOCK_DENTISTS_READONLY)

    renderWithQuery(<DentistsRosterView {...props} />)

    expect(await screen.findByText('Dr. Maria Santos, DMD')).toBeVisible()
    expect(screen.getByText('PRC-0045128')).toBeVisible()
    expect(screen.getByText('Mon 09:00–17:00')).toBeVisible()
    expect(screen.queryByText(/Commission Rate/i)).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Invite Practitioner \/ Staff/i }),
    ).not.toBeInTheDocument()
    expect(mockedApiRequest).toHaveBeenCalledWith(
      '/api/v1/clinic/dentists',
      expect.objectContaining({ clinicSlug: 'smilecare' }),
    )
  })

  it('ReportsCommissionsView (owner) renders summary, BIR/SC-PWD breakdown, per-dentist commissions, and exports CSV', async () => {
    const props = makeBaseProps({ role: 'owner' })
    mockedApiRequest.mockImplementation(async (path) => {
      if (path.startsWith('/api/v1/reports/summary')) return MOCK_REPORTS_SUMMARY
      if (path.startsWith('/api/v1/reports/commissions')) return MOCK_OWNER_COMMISSIONS
      throw new Error(`Unexpected path: ${path}`)
    })

    renderWithQuery(<ReportsCommissionsView {...props} />)

    expect(await screen.findByText('₱12,000.00')).toBeVisible()
    expect(screen.getAllByText('₱9,500.00').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('₱1,017.86')).toBeVisible()
    expect(screen.getByText('₱500.00')).toBeVisible()
    expect(screen.getAllByText('₱3,625.00').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Dr. Paolo Reyes, DMD').length).toBeGreaterThanOrEqual(1)

    // Verify CSV generation helper contains summary and commission totals
    const csv = buildReportsCsv({
      clinicName: 'SmileCare Dental Studio',
      from: '2026-12-01',
      to: '2026-12-31',
      summary: MOCK_REPORTS_SUMMARY,
      ownerCommissions: MOCK_OWNER_COMMISSIONS,
    })
    expect(csv).toContain('SmileCare Dental Studio')
    expect(csv).toContain('Gross Billed,12000.00,12')
    expect(csv).toContain('Dr. Maria Santos, DMD')
    expect(csv).toContain('TOTALS,,,16,9500.00,,3625.00')
  })

  it('ReportsCommissionsView (associate_dentist) fetches my-commissions only and renders personal statement', async () => {
    const props = makeBaseProps({ role: 'associate_dentist' })
    mockedApiRequest.mockImplementation(async (path) => {
      if (path.startsWith('/api/v1/reports/summary')) return MOCK_REPORTS_SUMMARY
      if (path.startsWith('/api/v1/reports/my-commissions')) return MOCK_MY_COMMISSIONS
      throw new Error(`Unexpected path: ${path}`)
    })

    renderWithQuery(<ReportsCommissionsView {...props} />)

    expect(await screen.findByText('My Commission Statement')).toBeVisible()
    expect(await screen.findByText('₱1,225.00')).toBeVisible()
    expect(screen.getByText('Mateo Villanueva')).toBeVisible()

    const requestedPaths = mockedApiRequest.mock.calls.map(([path]) => path)
    expect(requestedPaths.some((p) => p.startsWith('/api/v1/reports/my-commissions'))).toBe(true)
    expect(requestedPaths.some((p) => p.startsWith('/api/v1/reports/commissions'))).toBe(false)
  })

  it('ReportsCommissionsView (receptionist) fetches financial summary only without commissions endpoints', async () => {
    const props = makeBaseProps({ role: 'receptionist' })
    mockedApiRequest.mockResolvedValueOnce(MOCK_REPORTS_SUMMARY)

    renderWithQuery(<ReportsCommissionsView {...props} />)

    expect(await screen.findByText('₱12,000.00')).toBeVisible()
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledTimes(1)
    })
    const requestedPaths = mockedApiRequest.mock.calls.map(([path]) => path)
    expect(requestedPaths[0]).toMatch(/^\/api\/v1\/reports\/summary/)
    expect(screen.queryByText('Per-Practitioner Commission Payouts')).not.toBeInTheDocument()
    expect(screen.queryByText('My Commission Statement')).not.toBeInTheDocument()
  })
})
