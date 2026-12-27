import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as apiModule from '../../../lib/api'
import { DigitalConsentIntakeView } from '../../consents/DigitalConsentIntakeView'
import type { WorkspaceModuleViewProps } from '../../workspace/workspaceTypes'
import { InventoryLabView } from '../InventoryLabView'

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>()
  return {
    ...actual,
    apiRequest: vi.fn(),
    fetchPatients: vi.fn(),
  }
})

const mockedApiRequest = vi.mocked(apiModule.apiRequest)
const mockedFetchPatients = vi.mocked(apiModule.fetchPatients)

const baseProps: WorkspaceModuleViewProps = {
  token: 'test-token',
  clinicId: 'clinic-1',
  clinicSlug: 'smilecare',
  clinicName: 'SmileCare Dental Studio',
  role: 'owner',
  currentUserId: 'user-1',
  currentUserName: 'Dr. Maria Santos, DMD',
  defaultToothNotation: 'fdi',
  onNavigateTab: vi.fn(),
  onOpenPatientChart: vi.fn(),
}

function renderWithQuery(ui: React.ReactElement) {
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

const sampleInventoryResponse = {
  data: [
    {
      id: 'inv-1',
      clinic_id: 'clinic-1',
      sku: 'COMP-A2-SYR',
      name: '3M Filtek Z350 XT Composite Syringe (A2)',
      category: 'consumable',
      unit: 'syringe',
      quantity_on_hand: 2,
      reorder_level: 5,
      is_low_stock: true,
      unit_cost_centavos: 185000,
      total_value_centavos: 370000,
      supplier_name: 'Manila Dental Supply Corp.',
      expires_at: '2027-08-31',
      notes: 'Primary restorative composite syringe.',
      created_at: '2026-12-27T00:00:00+00:00',
      updated_at: '2026-12-27T00:00:00+00:00',
      deleted_at: null,
    },
  ],
  meta: {
    total: 1,
    low_stock_count: 1,
    total_value_centavos: 370000,
  },
}

const sampleLabCasesResponse = {
  data: [
    {
      id: 'lab-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      dentist_user_id: 'user-1',
      lab_name: 'Precision Dental Lab Makati',
      case_type: 'Zirconia Crown',
      tooth_fdi: 16,
      notation: {
        fdi: '16',
        universal: '3',
        palmer: 'UR6',
        palmer_symbol: '6┘',
        dentition: 'permanent',
      },
      shade: 'A2',
      status: 'in_production',
      is_overdue: true,
      sent_at: '2026-12-20T00:00:00+00:00',
      due_at: '2026-12-24T00:00:00+00:00',
      received_at: null,
      delivered_at: null,
      lab_fee_centavos: 650000,
      notes: 'Verify occlusal clearance on stone cast.',
      patient: {
        id: 'pat-1',
        first_name: 'Clarissa',
        last_name: 'Mendoza',
        phone: '+639175001122',
      },
      dentist: {
        id: 'user-1',
        name: 'Dr. Maria Santos, DMD',
      },
    },
  ],
  meta: {
    total: 1,
    active_count: 1,
    overdue_count: 1,
  },
}

const samplePatientsResponse = {
  data: [
    {
      id: 'pat-1',
      clinic_id: 'clinic-1',
      user_id: null,
      first_name: 'Clarissa',
      last_name: 'Mendoza',
      birthdate: '1990-05-12',
      sex: 'female' as const,
      phone: '+639175001122',
      email: 'clarissa@example.test',
      guardian_name: null,
      life_threatening_allergies: ['Penicillin'],
      medical_history_json: {},
      is_walk_in: false,
      created_at: null,
      updated_at: null,
      deleted_at: null,
      consents: [],
    },
  ],
  meta: {
    active_count: 1,
    patient_cap: 50,
    plan_tier: 'reverse_trial',
    cap_enforced: false,
  },
}

const sampleConsentsResponse = {
  data: [
    {
      id: 'consent-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      consent_version: 'ra10173-v1.0',
      consented_at: '2026-12-27T09:00:00+00:00',
      ip_address: '127.0.0.1',
      user_agent: 'NgitiTapChairsideTablet/1.0',
      sealed_pdf_file_id: 'file-1',
      sealed_pdf_url: 'https://storage.example.test/sealed-consent-1.pdf?sig=abc',
      sealed_pdf_expires_at: '2026-12-27T09:05:00+00:00',
      sealed_pdf_sha256: 'a'.repeat(64),
      created_at: '2026-12-27T09:00:00+00:00',
      patient: {
        id: 'pat-1',
        first_name: 'Clarissa',
        last_name: 'Mendoza',
        phone: '+639175001122',
        email: 'clarissa@example.test',
        life_threatening_allergies: ['Penicillin', 'Latex'],
      },
    },
  ],
  patients_missing_consent: [
    {
      id: 'pat-2',
      first_name: 'Mateo',
      last_name: 'Villanueva',
      phone: '+639175003344',
      email: null,
      birthdate: '2016-04-07',
      sex: 'male',
      guardian_name: 'Elena Villanueva (Mother)',
      life_threatening_allergies: [],
      is_walk_in: true,
      created_at: '2026-12-27T00:00:00+00:00',
    },
  ],
  meta: {
    total_consents: 1,
    patients_with_consent: 1,
    patients_missing_consent: 1,
    signed_url_ttl_seconds: 300,
  },
}

describe('InventoryLabView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedFetchPatients.mockResolvedValue(samplePatientsResponse)
    mockedApiRequest.mockImplementation(async (path, options) => {
      if (path.startsWith('/api/v1/inventory') && (!options?.method || options.method === 'GET')) {
        return sampleInventoryResponse
      }
      if (path.startsWith('/api/v1/lab-cases') && (!options?.method || options.method === 'GET')) {
        return sampleLabCasesResponse
      }
      if (path === '/api/v1/inventory' && options?.method === 'POST') {
        return {
          message: 'Inventory item created successfully.',
          item: { ...sampleInventoryResponse.data[0], id: 'inv-2', name: 'Lidocaine 2%' },
        }
      }
      if (path === '/api/v1/inventory/inv-1/adjust' && options?.method === 'POST') {
        const body = options.body as { delta: number; reason: string }
        if (body.delta < -2) {
          throw new apiModule.ApiRequestError(
            'Stock adjustment would result in negative inventory.',
            422,
            { delta: ['Insufficient stock on hand (current: 2).'] },
          )
        }
        return {
          message: 'Inventory stock adjusted.',
          item: { ...sampleInventoryResponse.data[0], quantity_on_hand: 2 + body.delta },
        }
      }
      if (path === '/api/v1/inventory/inv-1' && options?.method === 'DELETE') {
        return { message: 'Inventory item archived.' }
      }
      if (path === '/api/v1/lab-cases' && options?.method === 'POST') {
        return {
          message: 'Lab case created successfully.',
          lab_case: sampleLabCasesResponse.data[0],
        }
      }
      if (path === '/api/v1/lab-cases/lab-1/status' && options?.method === 'PATCH') {
        return {
          message: 'Lab case transitioned to received.',
          lab_case: { ...sampleLabCasesResponse.data[0], status: 'received', is_overdue: false },
        }
      }
      if (path === '/api/v1/lab-cases/lab-1' && options?.method === 'DELETE') {
        return { message: 'Lab case archived.' }
      }
      return {}
    })
  })

  it('renders inventory KPIs, filters low-stock items, adds item, handles 422 stock adjust, and archives', async () => {
    const user = userEvent.setup()
    renderWithQuery(<InventoryLabView {...baseProps} />)

    expect(
      await screen.findAllByText('3M Filtek Z350 XT Composite Syringe (A2)'),
    ).not.toHaveLength(0)
    expect(screen.getByText('Total SKUs')).toBeVisible()
    expect(screen.getByText('Low-Stock Alerts')).toBeVisible()
    expect(screen.getAllByText('₱3,700.00').length).toBeGreaterThan(0)

    // Toggle low stock filter
    await user.click(screen.getByLabelText('Low stock only'))
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/inventory?low_stock=true',
        expect.objectContaining({ clinicSlug: 'smilecare' }),
      )
    })

    // Add new item
    await user.click(screen.getByRole('button', { name: 'Add Item' }))
    const addDialog = screen.getByRole('dialog', { name: 'Add Inventory Item' })
    await user.type(within(addDialog).getByLabelText(/Item Name/), 'Lidocaine 2% Cartridges')
    await user.selectOptions(within(addDialog).getByLabelText(/Category/), 'medication')
    const costInput = within(addDialog).getByLabelText('Unit Cost (PHP)')
    await user.clear(costInput)
    await user.type(costInput, '1250.50')
    await user.click(within(addDialog).getByRole('button', { name: 'Save Item' }))

    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/inventory',
        expect.objectContaining({
          method: 'POST',
          clinicSlug: 'smilecare',
          body: expect.objectContaining({
            name: 'Lidocaine 2% Cartridges',
            category: 'medication',
            unit_cost_centavos: 125050,
          }),
        }),
      )
    })

    // Adjust stock -> trigger 422 negative stock first, then valid restock
    await user.click(screen.getAllByRole('button', { name: 'Adjust Stock' })[0])
    const adjustDialog = screen.getByRole('dialog', {
      name: '3M Filtek Z350 XT Composite Syringe (A2)',
    })
    await user.click(within(adjustDialog).getByRole('button', { name: 'Consume (-)' }))
    const qtyInput = within(adjustDialog).getByLabelText(/Quantity/)
    await user.clear(qtyInput)
    await user.type(qtyInput, '5')
    await user.type(within(adjustDialog).getByLabelText(/Reason for Audit Log/), 'Chairside usage')
    await user.click(within(adjustDialog).getByRole('button', { name: 'Deduct -5' }))

    expect(
      await within(adjustDialog).findByText('Insufficient stock on hand (current: 2).'),
    ).toBeVisible()

    // Switch to Restock (+) and submit valid adjustment
    await user.click(within(adjustDialog).getByRole('button', { name: 'Restock (+)' }))
    await user.click(within(adjustDialog).getByRole('button', { name: 'Add +5' }))

    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/inventory/inv-1/adjust',
        expect.objectContaining({
          method: 'POST',
          body: { delta: 5, reason: 'Chairside usage' },
        }),
      )
    })

    // Archive inventory item
    await user.click(
      screen.getByRole('button', { name: 'Archive 3M Filtek Z350 XT Composite Syringe (A2)' }),
    )
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/inventory/inv-1',
        expect.objectContaining({ method: 'DELETE', clinicSlug: 'smilecare' }),
      )
    })
  })

  it('switches to Dental Lab Cases tab, creates a lab case, transitions status, and archives', async () => {
    const user = userEvent.setup()
    renderWithQuery(<InventoryLabView {...baseProps} />)

    await user.click(screen.getByRole('tab', { name: /Dental Lab Cases/ }))

    expect(await screen.findByText('Zirconia Crown')).toBeVisible()
    expect(screen.getByText('Overdue Cases')).toBeVisible()
    expect(screen.getByText('Overdue')).toBeVisible()
    expect(screen.getByText('₱6,500.00')).toBeVisible()

    // Transition status from in_production -> received
    await user.click(screen.getByRole('button', { name: 'Mark Received' }))
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/lab-cases/lab-1/status',
        expect.objectContaining({
          method: 'PATCH',
          clinicSlug: 'smilecare',
          body: { status: 'received' },
        }),
      )
    })

    // Create new lab case
    await user.click(screen.getByRole('button', { name: 'New Lab Case' }))
    const labDialog = screen.getByRole('dialog', { name: 'New Dental Lab Case' })
    await waitFor(() => {
      expect(within(labDialog).getByRole('option', { name: /Clarissa Mendoza/ })).toBeInTheDocument()
    })
    await user.selectOptions(within(labDialog).getByLabelText(/Patient/), 'pat-1')
    await user.type(within(labDialog).getByLabelText(/Dental Lab Name/), 'Metro Ceramics Lab')
    await user.type(within(labDialog).getByLabelText(/Case Type/), 'Clear Aligner')
    await user.type(within(labDialog).getByLabelText(/Tooth \(FDI/), '16')
    await user.type(within(labDialog).getByLabelText(/Shade/), 'A2')
    const feeInput = within(labDialog).getByLabelText('Lab Fee (PHP)')
    await user.clear(feeInput)
    await user.type(feeInput, '8500')
    await user.click(within(labDialog).getByRole('button', { name: 'Create Lab Case' }))

    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/lab-cases',
        expect.objectContaining({
          method: 'POST',
          clinicSlug: 'smilecare',
          body: expect.objectContaining({
            patient_id: 'pat-1',
            lab_name: 'Metro Ceramics Lab',
            case_type: 'Clear Aligner',
            tooth_fdi: 16,
            shade: 'A2',
            lab_fee_centavos: 850000,
          }),
        }),
      )
    })

    // Archive lab case
    await user.click(
      screen.getByRole('button', { name: 'Archive Zirconia Crown for Clarissa Mendoza' }),
    )
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/lab-cases/lab-1',
        expect.objectContaining({ method: 'DELETE', clinicSlug: 'smilecare' }),
      )
    })
  })
})

describe('DigitalConsentIntakeView', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedFetchPatients.mockResolvedValue(samplePatientsResponse)
    mockedApiRequest.mockImplementation(async (path, options) => {
      if (path.startsWith('/api/v1/consents') && (!options?.method || options.method === 'GET')) {
        return sampleConsentsResponse
      }
      if (path === '/api/v1/patients/pat-2/consents' && options?.method === 'POST') {
        return {
          message: 'Patient consent recorded and sealed PDF generated.',
          consent: {
            ...sampleConsentsResponse.data[0],
            id: 'consent-2',
            patient_id: 'pat-2',
            sealed_pdf_url: 'https://storage.example.test/sealed-consent-2.pdf?sig=xyz',
          },
        }
      }
      return {}
    })
  })

  it('renders RA 10173 KPIs, signed consents with Sealed PDF link, and captures chairside consent for missing patients', async () => {
    const user = userEvent.setup()
    renderWithQuery(<DigitalConsentIntakeView {...baseProps} />)

    expect(await screen.findAllByText('Clarissa Mendoza')).not.toHaveLength(0)
    expect(screen.getByText('Total Signed Consents')).toBeVisible()
    expect(screen.getByText('Patients Covered')).toBeVisible()
    expect(screen.getByText('Patients Missing Consent')).toBeVisible()
    expect(screen.getAllByText('Penicillin').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Latex').length).toBeGreaterThan(0)

    const pdfLinks = screen.getAllByRole('link', { name: 'View Sealed PDF' })
    expect(pdfLinks[0]).toHaveAttribute(
      'href',
      'https://storage.example.test/sealed-consent-1.pdf?sig=abc',
    )
    expect(pdfLinks[0]).toHaveAttribute('target', '_blank')
    expect(pdfLinks[0]).toHaveAttribute('rel', 'noopener noreferrer')

    // Switch to Missing Consent tab
    await user.click(screen.getByRole('tab', { name: /Missing Consent/ }))
    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/consents?missing=true',
        expect.objectContaining({ clinicSlug: 'smilecare' }),
      )
    })

    expect(await screen.findByText('Mateo Villanueva')).toBeVisible()
    expect(screen.getByText('Walk-In')).toBeVisible()

    // Click Capture Consent directly on missing-consent row
    await user.click(screen.getByRole('button', { name: 'Capture Consent' }))
    const consentDialog = screen.getByRole('dialog', {
      name: 'Digital Consent & Allergy Confirmation',
    })

    expect(within(consentDialog).getByText(/Philippine RA 10173 & RA 9484 Notice/)).toBeVisible()

    const submitButton = within(consentDialog).getByRole('button', {
      name: 'Record & Seal Consent PDF',
    })
    expect(submitButton).toBeDisabled()

    await user.type(
      within(consentDialog).getByLabelText(/Life-Threatening Allergies/),
      'Amoxicillin, Latex',
    )
    await user.click(within(consentDialog).getByRole('checkbox'))
    expect(submitButton).toBeEnabled()

    await user.click(submitButton)

    await waitFor(() => {
      expect(mockedApiRequest).toHaveBeenCalledWith(
        '/api/v1/patients/pat-2/consents',
        expect.objectContaining({
          method: 'POST',
          clinicSlug: 'smilecare',
          body: {
            ra_10173_privacy_consent: true,
            consent_version: 'ra10173-v1.0',
            life_threatening_allergies: ['Amoxicillin', 'Latex'],
          },
        }),
      )
    })

    expect(
      await within(consentDialog).findByText('Consent Recorded & Sealed PDF Generated'),
    ).toBeVisible()
    const sealedLink = within(consentDialog).getByRole('link', { name: 'View Sealed PDF' })
    expect(sealedLink).toHaveAttribute('rel', 'noopener noreferrer')
  })
})
