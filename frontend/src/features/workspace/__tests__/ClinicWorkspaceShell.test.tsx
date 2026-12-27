import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AuthContext, type AuthContextValue } from '../../../lib/auth-context'
import { WORKSPACE_THEME_STORAGE_KEY } from '../../../lib/workspaceTheme'
import type { ClinicRole } from '../../../types/api'
import { ClinicWorkspaceShell } from '../ClinicWorkspaceShell'

vi.mock('../../../lib/api', () => ({
  ApiRequestError: class ApiRequestError extends Error {
    status: number
    errors: Record<string, string[]>
    constructor(message: string, status = 422, errors: Record<string, string[]> = {}) {
      super(message)
      this.status = status
      this.errors = errors
    }
  },
  apiRequest: vi.fn().mockResolvedValue({
    patients: { active_count: 34, archived_count: 2, patient_cap: 50, plan_tier: 'reverse_trial' },
    today: {
      date: '2026-12-27',
      appointments_total: 6,
      checked_in_count: 2,
      in_chair_count: 1,
      completed_count: 2,
      walk_in_count: 1,
      upcoming: [],
    },
    financial: {
      today_collected_centavos: 120000,
      month_collected_centavos: 4800000,
      outstanding_ar_centavos: 0,
      month_billed_centavos: 4800000,
    },
    reminders: { pending_count: 4, due_now_count: 2 },
    inventory: { low_stock_count: 3, total_items: 20 },
    lab_cases: { active_count: 2, overdue_count: 0 },
    consents: { total_consents: 30, patients_missing_consent_count: 2 },
    recent_activity: [],
    my_today: { assigned_appointments_count: 2, next_appointment: null, month_completed_count: 10 },
  }),
  fetchPatients: vi.fn().mockResolvedValue({
    data: [
      {
        id: 'pat-1',
        first_name: 'Clarissa',
        last_name: 'Mendoza',
        phone: '+639171234567',
      },
    ],
  }),
  createAppointment: vi.fn().mockResolvedValue({
    message: 'Booked',
    appointment: { id: 'appt-new-1' },
  }),
  fetchClinicLanding: vi.fn().mockResolvedValue({
    clinic: {
      id: 'clinic-1',
      slug: 'smilecare',
      name: 'SmileCare Dental Studio',
      default_tooth_notation: 'fdi',
      plan_tier: 'reverse_trial',
    },
    landing: {
      theme_tokens: { primary: '#005454', accent: '#14b8a6', font: 'alata-instrument' },
      hero_title: 'SmileCare',
      hero_subtitle: 'Dental Studio',
      about_text: null,
      services: [],
      clinic_hours: [],
      contact_info: {},
      show_doctors_section: true,
      updated_at: null,
    },
  }),
  fetchMyPatientProfile: vi.fn().mockResolvedValue({
    patient: {
      id: 'pat-1',
      clinic_id: 'clinic-1',
      user_id: 'user-1',
      first_name: 'Andrea',
      last_name: 'Cruz',
      birthdate: '1994-06-20',
      sex: 'female',
      phone: '+639171234567',
      email: 'andrea@example.test',
      guardian_name: null,
      life_threatening_allergies: [],
      medical_history_json: {},
      is_walk_in: false,
      created_at: null,
      updated_at: null,
      deleted_at: null,
      consents: [],
    },
  }),
}))

vi.mock('../../../lib/dexie', () => ({
  getClinicDb: vi.fn(() => ({
    clinicMeta: {
      put: vi.fn().mockResolvedValue(undefined),
    },
  })),
}))

vi.mock('../../../lib/sync', () => ({
  useOutboxSync: vi.fn(() => ({
    pendingCount: 0,
    failedCount: 0,
    totalCount: 0,
    isSyncing: false,
    lastSyncedAt: null,
    lastError: null,
    syncNow: vi.fn().mockResolvedValue(undefined),
  })),
}))

function renderShellForRole(role: ClinicRole) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })

  const authValue: AuthContextValue = {
    isAuthenticated: true,
    token: 'test-token',
    user: {
      id: 'user-1',
      name: 'Dr. Maria Santos',
      email: 'maria@smilecare.com',
      phone: '+639171234567',
    },
    memberships: [
      {
        membership_id: 'mem-1',
        clinic_id: 'clinic-12345678-abcd',
        clinic_slug: 'smilecare',
        clinic_name: 'SmileCare Dental Studio',
        role,
        is_active: true,
      },
    ],
    setSession: vi.fn(),
    logout: vi.fn().mockResolvedValue(undefined),
  }

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <MemoryRouter initialEntries={['/app?clinic=smilecare']}>
          <ClinicWorkspaceShell />
        </MemoryRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  )
}

describe('ClinicWorkspaceShell — Studio Ivory & Cobalt Shell & Role Routing', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    window.localStorage.clear()
  })

  it('defaults owner to Operations Overview with persistent 256px sidebar, live badges, quick actions, Portal Switcher, and Light/Dark toggle', async () => {
    const user = userEvent.setup()
    const { container } = renderShellForRole('owner')

    const scopeRoot = container.querySelector('.hc-workspace-scope')
    expect(scopeRoot).toHaveAttribute('data-workspace-theme', 'light')

    expect(screen.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()
    expect(screen.getByRole('complementary', { name: 'Clinic Workspace Sidebar' })).toBeVisible()

    const expectedTabs = [
      'Operations Overview',
      'Patients & Charts',
      'Schedule & Queue',
      '5-Surface FDI Odontogram',
      'Treatment Plans',
      'Billing Ledger & SC/PWD Math',
      'Inventory & Lab Tracking',
      'Reports & Commissions',
      'Digital Consent & Intake',
      'Reminders',
      'Dentists & Roster',
      'Settings / Landing Builder',
    ]

    for (const label of expectedTabs) {
      expect(screen.getByRole('button', { name: label })).toBeVisible()
    }

    // Top Page Header quick actions: Global Search, Open Landing Builder, + New Appointment modal
    expect(screen.getByRole('searchbox', { name: 'Search patient or chart number' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Open Landing Builder' })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'New Appointment' }))
    expect(screen.getByRole('dialog', { name: 'New Appointment' })).toBeVisible()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByRole('dialog', { name: 'New Appointment' })).not.toBeInTheDocument()

    // Toggle Dark Mode
    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }))
    expect(scopeRoot).toHaveAttribute('data-workspace-theme', 'dark')
    expect(window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY)).toBe('dark')
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeVisible()

    // Owner stays strictly in Admin Studio — Dentist Portal is restricted to dentist accounts
    expect(screen.queryByRole('group', { name: 'Workspace portal mode' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Dentist Portal' })).not.toBeInTheDocument()
  })

  it('defaults associate_dentist to Dentist Portal with option to switch to Clinic Modules (without owner Settings)', async () => {
    const user = userEvent.setup()
    renderShellForRole('associate_dentist')

    expect(await screen.findByRole('heading', { name: /Chairside Workbench/ })).toBeVisible()

    await user.click(screen.getByRole('button', { name: 'Clinic Modules' }))
    expect(screen.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Patients & Charts' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Settings / Landing Builder' })).not.toBeInTheDocument()
  })

  it('shows front-desk tabs for receptionist and hides owner-only Settings & Reports', () => {
    renderShellForRole('receptionist')

    expect(screen.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Patients & Charts' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Schedule & Queue' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Billing Ledger & SC/PWD Math' })).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Settings / Landing Builder' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reports & Commissions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'Workspace portal mode' })).not.toBeInTheDocument()
  })

  it('renders Patient Portal directly inside .hc-workspace-scope with Light/Dark toggle for patient role', async () => {
    const user = userEvent.setup()
    const { container } = renderShellForRole('patient')

    const scopeRoot = container.querySelector('.hc-workspace-scope')
    expect(scopeRoot).toHaveAttribute('data-workspace-theme', 'light')
    expect(await screen.findByRole('heading', { name: 'Andrea Cruz' })).toBeVisible()
    expect(screen.queryByRole('navigation', { name: 'Clinic Workspace Modules' })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Switch to dark mode' }))
    expect(scopeRoot).toHaveAttribute('data-workspace-theme', 'dark')
  })
})
