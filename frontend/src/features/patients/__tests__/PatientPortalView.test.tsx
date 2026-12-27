import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, apiRequest, fetchMyPatientProfile } from '../../../lib/api'
import { PatientPortalView } from '../PatientPortalView'

vi.mock('../../../lib/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../lib/api')>()
  return {
    ...actual,
    fetchMyPatientProfile: vi.fn(),
    apiRequest: vi.fn(),
  }
})

const mockFetchMyPatientProfile = vi.mocked(fetchMyPatientProfile)
const mockApiRequest = vi.mocked(apiRequest)

const SAMPLE_PATIENT = {
  id: 'pat-1',
  clinic_id: 'clinic-1',
  user_id: 'user-1',
  first_name: 'Clarissa',
  last_name: 'Mendoza',
  birthdate: '1992-04-12',
  sex: 'female' as const,
  phone: '+639175001122',
  email: 'clarissa.mendoza@example.test',
  guardian_name: null,
  life_threatening_allergies: ['Penicillin', 'Latex'],
  medical_history_json: {
    hypertension: false,
    diabetes: false,
    asthma: true,
    notes: 'Mild seasonal asthma',
  },
  is_walk_in: false,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  deleted_at: null,
  consents: [
    {
      id: 'consent-1',
      consent_version: 'ra10173-v1.0',
      consented_at: '2026-12-01T08:00:00Z',
      sealed_pdf_file_id: 'file-consent-1',
    },
  ],
}

const SAMPLE_APPOINTMENTS_RESPONSE = {
  data: [
    {
      id: 'appt-upcoming-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      dentist_user_id: 'dentist-1',
      chair_label: 'Chair 1',
      scheduled_start: '2026-12-30T09:00:00Z',
      scheduled_end: '2026-12-30T09:45:00Z',
      status: 'scheduled',
      visit_type: 'appointment',
      notes: 'Routine oral prophylaxis',
      can_cancel: true,
      dentist: {
        id: 'dentist-1',
        name: 'Dr. Maria Santos, DMD',
        role: 'owner',
        specialty: 'General Dentistry',
      },
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
    },
  ],
  upcoming: [
    {
      id: 'appt-upcoming-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      dentist_user_id: 'dentist-1',
      chair_label: 'Chair 1',
      scheduled_start: '2026-12-30T09:00:00Z',
      scheduled_end: '2026-12-30T09:45:00Z',
      status: 'scheduled',
      visit_type: 'appointment',
      notes: 'Routine oral prophylaxis',
      can_cancel: true,
      dentist: {
        id: 'dentist-1',
        name: 'Dr. Maria Santos, DMD',
        role: 'owner',
        specialty: 'General Dentistry',
      },
      created_at: '2026-12-20T00:00:00Z',
      updated_at: '2026-12-20T00:00:00Z',
    },
  ],
  past: [],
  meta: {
    patient_id: 'pat-1',
    total: 1,
    upcoming_count: 1,
    past_count: 0,
    providers: [],
  },
}

const SAMPLE_TREATMENTS_RESPONSE = {
  treatment_plans: [
    {
      id: 'plan-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      created_by_name: 'Dr. Maria Santos, DMD',
      title: 'Comprehensive Restorative Plan',
      status: 'approved',
      notes: 'Phase 1 this month.',
      approved_at: '2026-12-20T08:00:00Z',
      total_estimated_centavos: 250000,
      phase_summaries: [{ phase_number: 1, item_count: 1, estimated_cost_centavos: 250000 }],
      items: [
        {
          id: 'item-1',
          phase_number: 1,
          tooth_fdi: 16,
          notation: {
            fdi: '16',
            universal: '3',
            palmer: 'UR6',
            palmer_symbol: '6┘',
            dentition: 'permanent',
          },
          procedure_code: 'D2391',
          description: 'Composite Restoration #16 Occlusal',
          estimated_cost_centavos: 250000,
          status: 'planned',
          sort_order: 0,
        },
      ],
      created_at: '2026-12-20T08:00:00Z',
      updated_at: '2026-12-20T08:00:00Z',
    },
  ],
  odontogram_summary: {
    default_tooth_notation: 'fdi',
    total_entries: 1,
    teeth_charted_count: 1,
    condition_counts: { caries: 1 },
    entries: [
      {
        id: 'odo-1',
        tooth_fdi: 16,
        display_tooth: '16',
        notation: {
          fdi: '16',
          universal: '3',
          palmer: 'UR6',
          palmer_symbol: '6┘',
          dentition: 'permanent',
        },
        surface: 'occlusal',
        condition_code: 'caries',
        notes: 'Occlusal pit caries',
        recorded_by_name: 'Dr. Maria Santos, DMD',
        recorded_at: '2026-12-20T08:00:00Z',
      },
    ],
  },
  meta: {
    patient_id: 'pat-1',
    total_plans: 1,
    total_estimated_centavos: 250000,
    total_odontogram_entries: 1,
  },
}

const SAMPLE_FILES_RESPONSE = {
  data: [
    {
      id: 'file-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      uploaded_by_name: 'Dr. Maria Santos, DMD',
      category: 'xray',
      original_filename: 'panoramic-xray-2026.png',
      mime_type: 'image/png',
      size_bytes: 512000,
      sha256_hash: 'abcdef1234567890abcdef1234567890abcdef1234567890abcdef1234567890',
      notes: 'Baseline panoramic radiograph',
      signed_url: 'https://minio.local/private/panoramic-xray-2026.png?signature=abc',
      signed_url_expires_at: '2026-12-27T08:05:00Z',
      created_at: '2026-12-21T08:00:00Z',
    },
  ],
  meta: {
    patient_id: 'pat-1',
    total_files: 1,
    signed_url_ttl_seconds: 300,
  },
}

const SAMPLE_DENTISTS_RESPONSE = {
  data: [
    {
      user_id: 'dentist-1',
      name: 'Dr. Maria Santos, DMD',
      role: 'owner',
      specialty: 'General & Family Dentistry',
      prc_license_number: 'PRC-0045128',
      chair_assignment: 'Chair 1',
      availability_json: [],
    },
  ],
  meta: { total: 1 },
}

const SAMPLE_CONSENTS_RESPONSE = {
  data: [
    {
      id: 'consent-1',
      clinic_id: 'clinic-1',
      patient_id: 'pat-1',
      consent_version: 'ra10173-v1.0',
      consented_at: '2026-12-01T08:00:00Z',
      ip_address: '127.0.0.1',
      user_agent: 'Mozilla/5.0',
      sealed_pdf_file_id: 'file-consent-1',
      sealed_pdf_url: 'https://minio.local/private/consent-1.pdf?signature=xyz',
      sealed_pdf_expires_at: '2026-12-27T08:05:00Z',
      sealed_pdf_sha256: '1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcdef',
      created_at: '2026-12-01T08:00:00Z',
    },
  ],
  meta: {
    patient_id: 'pat-1',
    total_consents: 1,
    signed_url_ttl_seconds: 300,
  },
}

const SAMPLE_CARE_PACKET = {
  id: 'packet-1',
  clinic_id: 'clinic-1',
  patient_id: 'pat-1',
  dentist_user_id: 'dentist-1',
  dentist_name: 'Dr. Maria Santos, DMD',
  procedure_title: 'Crown Prep & Temp Crown (#16)',
  tooth_fdi: 16,
  medications_json: [
    {
      name: 'Mefenamic Acid 500 mg',
      dosage: '9 tabs',
      frequency: '1 tablet every 8 hours as needed for pain',
      duration: '3 days',
      notes: 'Take after meals.',
    },
    {
      name: 'Chlorhexidine 0.12% Oral Rinse',
      dosage: '120 mL',
      frequency: 'Gargle 15 mL twice daily for 30 seconds',
      duration: '7 days',
      notes: 'Do not swallow.',
    },
  ],
  care_instructions_json: [
    {
      title: 'Recommended',
      detail: 'Chew on your left side until final cementation.',
      is_warning: false,
    },
    {
      title: 'Avoid for 48 Hours',
      detail: 'Avoid sticky foods and hard nuts on the upper right side.',
      is_warning: true,
    },
  ],
  acknowledged_at: null as string | null,
  notes: 'Next visit: Mon, Dec 28 at 11:30 AM',
  created_at: '2026-12-26T08:00:00Z',
}

const SAMPLE_NOTIFICATIONS = [
  {
    id: 'notif-1',
    clinic_id: 'clinic-1',
    user_id: 'user-1',
    title: 'Dr. Maria Santos issued e-Prescription',
    body: 'Mefenamic Acid 500 mg + Chlorhexidine rinse for Tooth #16',
    category: 'care_rx',
    read_at: null as string | null,
    created_at: '2026-12-26T08:15:00Z',
  },
  {
    id: 'notif-2',
    clinic_id: 'clinic-1',
    user_id: 'user-1',
    title: 'Upcoming Visit Reminder',
    body: 'Routine oral prophylaxis on Dec 30 at 9:00 AM',
    category: 'appointment',
    read_at: null as string | null,
    created_at: '2026-12-26T09:00:00Z',
  },
]

function renderPortal() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <div className="hc-workspace-scope" data-workspace-theme="light">
        <PatientPortalView
          token="patient-token"
          clinicSlug="smilecare"
          clinicName="SmileCare Dental Studio"
        />
      </div>
    </QueryClientProvider>,
  )
}

describe('PatientPortalView — 6-Tab Responsive Patient Portal', () => {
  let carePacketState = { ...SAMPLE_CARE_PACKET }
  let notificationsState = SAMPLE_NOTIFICATIONS.map((n) => ({ ...n }))

  beforeEach(() => {
    vi.clearAllMocks()
    carePacketState = { ...SAMPLE_CARE_PACKET }
    notificationsState = SAMPLE_NOTIFICATIONS.map((n) => ({ ...n }))
    mockFetchMyPatientProfile.mockResolvedValue({ patient: SAMPLE_PATIENT })
    mockApiRequest.mockImplementation(async (path, options) => {
      if (path === '/api/v1/notifications' && (!options?.method || options.method === 'GET')) {
        return {
          data: notificationsState,
          unread_count: notificationsState.filter((n) => n.read_at === null).length,
        }
      }
      if (path === '/api/v1/notifications/read-all' && options?.method === 'POST') {
        notificationsState = notificationsState.map((n) => ({
          ...n,
          read_at: n.read_at ?? '2026-12-27T09:00:00Z',
        }))
        return { message: 'All notifications marked as read.', unread_count: 0 }
      }
      if (
        path.startsWith('/api/v1/notifications/') &&
        path.endsWith('/read') &&
        options?.method === 'POST'
      ) {
        const id = path.split('/')[4]
        notificationsState = notificationsState.map((n) =>
          n.id === id ? { ...n, read_at: '2026-12-27T09:00:00Z' } : n,
        )
        return {
          message: 'Notification marked as read.',
          unread_count: notificationsState.filter((n) => n.read_at === null).length,
        }
      }
      if (
        path === '/api/v1/patient/me/care-packets' &&
        (!options?.method || options.method === 'GET')
      ) {
        return {
          data: [carePacketState],
          meta: {
            total: 1,
            unacknowledged_count: carePacketState.acknowledged_at ? 0 : 1,
          },
        }
      }
      if (
        path === '/api/v1/patient/me/care-packets/packet-1/acknowledge' &&
        options?.method === 'POST'
      ) {
        carePacketState = {
          ...carePacketState,
          acknowledged_at: '2026-12-27T10:15:00Z',
        }
        return {
          message: 'Post-procedure care instructions acknowledged.',
          care_packet: carePacketState,
        }
      }
      if (path === '/api/v1/patient/me/appointments' && (!options?.method || options.method === 'GET')) {
        return SAMPLE_APPOINTMENTS_RESPONSE
      }
      if (path === '/api/v1/patient/me/treatments') {
        return SAMPLE_TREATMENTS_RESPONSE
      }
      if (path.startsWith('/api/v1/patient/me/files')) {
        return SAMPLE_FILES_RESPONSE
      }
      if (path === '/api/v1/clinic/dentists') {
        return SAMPLE_DENTISTS_RESPONSE
      }
      if (path === '/api/v1/patient/me/consents' && (!options?.method || options.method === 'GET')) {
        return SAMPLE_CONSENTS_RESPONSE
      }
      if (path === '/api/v1/patient/me/appointments/appt-upcoming-1/cancel' && options?.method === 'POST') {
        return {
          message: 'Appointment cancelled.',
          appointment: {
            ...SAMPLE_APPOINTMENTS_RESPONSE.upcoming[0],
            status: 'cancelled',
            can_cancel: false,
          },
        }
      }
      if (path === '/api/v1/patient/me/appointments' && options?.method === 'POST') {
        return {
          message: 'Appointment booked successfully.',
          appointment: SAMPLE_APPOINTMENTS_RESPONSE.upcoming[0],
        }
      }
      if (path === '/api/v1/patient/me' && options?.method === 'PATCH') {
        return {
          message: 'Patient profile updated.',
          patient: SAMPLE_PATIENT,
        }
      }
      if (path === '/api/v1/patient/me/consents' && options?.method === 'POST') {
        return {
          message: 'RA 10173 digital consent and intake recorded successfully.',
          consent: SAMPLE_CONSENTS_RESPONSE.data[0],
          patient: SAMPLE_PATIENT,
        }
      }
      throw new Error(`Unexpected apiRequest: ${options?.method ?? 'GET'} ${path}`)
    })
  })

  it('renders Home & Schedule with persistent allergy banner, RA 10173 consent text, upcoming visit, and desktop + mobile 6-tab navigation', async () => {
    renderPortal()

    expect(await screen.findByRole('heading', { name: 'Clarissa Mendoza' })).toBeVisible()
    // Persistent red allergy banner
    expect(screen.getByRole('alert')).toHaveTextContent('Penicillin · Latex')
    // Exact E2E consent status text
    expect(screen.getByText('RA 10173 Consent (ra10173-v1.0) recorded')).toBeVisible()
    // Next upcoming visit
    expect(await screen.findByText(/Dr\. Maria Santos, DMD · General Dentistry/)).toBeVisible()
    // Desktop & mobile navigation landmarks
    expect(screen.getByRole('navigation', { name: 'Patient Portal Navigation' })).toBeInTheDocument()
    expect(
      screen.getByRole('navigation', { name: 'Patient Portal Mobile Navigation' }),
    ).toBeInTheDocument()
  })

  it('navigates across Treatment History, X-Rays & Attachments, Edit Profile, and Digital Consent tabs', async () => {
    const user = userEvent.setup()
    renderPortal()

    await screen.findByRole('heading', { name: 'Clarissa Mendoza' })

    // 1. Treatment History & Care
    await user.click(screen.getByRole('button', { name: 'Treatment History & Care' }))
    expect(await screen.findByText('Comprehensive Restorative Plan')).toBeVisible()
    expect(screen.getByText('FDI #16')).toBeVisible()
    expect(screen.getAllByText('PHP 2,500.00').length).toBeGreaterThan(0)
    expect(screen.getByText('Tooth #16')).toBeVisible()

    // 2. X-Rays & Attachments
    await user.click(screen.getByRole('button', { name: 'X-Rays & Attachments' }))
    expect(await screen.findByText('panoramic-xray-2026.png')).toBeVisible()
    expect(screen.getByText('abcdef123456')).toBeVisible()
    const secureLink = screen.getByRole('link', { name: /Open Secure File \(5-min link\)/i })
    expect(secureLink).toHaveAttribute(
      'href',
      'https://minio.local/private/panoramic-xray-2026.png?signature=abc',
    )
    expect(secureLink).toHaveAttribute('rel', 'noopener noreferrer')

    // 3. Edit Profile
    await user.click(screen.getByRole('button', { name: 'Edit Profile' }))
    const guardianInput = await screen.findByLabelText(/Guardian \/ Emergency Contact Name/i)
    await user.type(guardianInput, 'Elena Mendoza')
    await user.click(screen.getByRole('button', { name: /Save Profile Changes/i }))
    expect(await screen.findByText('Patient profile updated.')).toBeVisible()
    expect(mockApiRequest).toHaveBeenCalledWith(
      '/api/v1/patient/me',
      expect.objectContaining({
        method: 'PATCH',
        clinicSlug: 'smilecare',
      }),
    )

    // 4. Digital Consent & Intake
    await user.click(screen.getByRole('button', { name: 'Digital Consent & Intake' }))
    expect(await screen.findByRole('link', { name: /Download Sealed PDF/i })).toHaveAttribute(
      'href',
      'https://minio.local/private/consent-1.pdf?signature=xyz',
    )

    // Attempt submit without checking RA 10173 checkbox
    await user.click(screen.getByRole('button', { name: /Submit Digital Consent/i }))
    expect(
      screen.getByText(
        'You must agree to the Philippine Data Privacy Act (RA 10173) notice to continue.',
      ),
    ).toBeVisible()

    // Check consent and submit
    await user.click(screen.getByLabelText(/Philippine Data Privacy Act of 2012 \(RA 10173\)/i))
    await user.click(screen.getByRole('button', { name: /Submit Digital Consent/i }))
    expect(
      await screen.findByText('RA 10173 digital consent and intake recorded successfully.'),
    ).toBeVisible()
  })

  it('books an appointment, displays 422 dentist conflicts, and redirects to Home on success', async () => {
    const user = userEvent.setup()
    renderPortal()

    await screen.findByRole('heading', { name: 'Clarissa Mendoza' })

    // Open Book a Visit tab
    await user.click(screen.getByRole('button', { name: 'Book a Visit' }))
    expect(await screen.findByRole('heading', { name: 'Book a Dental Visit' })).toBeVisible()

    // Simulate 422 conflict on first attempt
    mockApiRequest.mockImplementationOnce(async () => {
      throw new ApiRequestError(
        'The selected dentist already has an overlapping appointment during this time slot.',
        422,
        {
          dentist_user_id: ['The selected dentist is unavailable during the requested time slot.'],
        },
      )
    })

    await user.click(screen.getByRole('button', { name: /Confirm Appointment/i }))
    expect(
      await screen.findByText(
        'The selected dentist already has an overlapping appointment during this time slot.',
      ),
    ).toBeVisible()

    // Second attempt succeeds and returns to Home & Schedule with confirmation banner
    await user.click(screen.getByRole('button', { name: /Confirm Appointment/i }))
    await waitFor(() => {
      expect(screen.getByText('Appointment booked successfully.')).toBeVisible()
    })
  })

  it('opens NotificationsBell drawer, marks individual & all notifications read, and acknowledges Post-Procedure Care & Rx', async () => {
    const user = userEvent.setup()
    renderPortal()

    await screen.findByRole('heading', { name: 'Clarissa Mendoza' })

    // NotificationsBell shows unread badge "2"
    const badge = await screen.findByTestId('notifications-unread-badge')
    expect(badge).toHaveTextContent('2')

    // Open notifications dropdown
    await user.click(screen.getByRole('button', { name: 'Notifications' }))
    expect(await screen.findByText('Dr. Maria Santos issued e-Prescription')).toBeVisible()

    // Click individual notification to mark read -> badge drops to "1"
    await user.click(screen.getByText('Dr. Maria Santos issued e-Prescription'))
    await waitFor(() => {
      expect(screen.getByTestId('notifications-unread-badge')).toHaveTextContent('1')
    })

    // Mark all read -> badge disappears
    await user.click(screen.getByRole('button', { name: /Mark all read/i }))
    await waitFor(() => {
      expect(screen.queryByTestId('notifications-unread-badge')).not.toBeInTheDocument()
    })

    // Open Post-Care & Rx tab (desktop or mobile pill)
    const careRxButtons = screen.getAllByRole('button', { name: /Post-Care & Rx/i })
    await user.click(careRxButtons[0])

    expect(await screen.findByText('Crown Prep & Temp Crown (#16)')).toBeVisible()
    expect(screen.getByText('Mefenamic Acid 500 mg')).toBeVisible()
    expect(screen.getByText('Chlorhexidine 0.12% Oral Rinse')).toBeVisible()
    expect(screen.getByText('Avoid for 48 Hours')).toBeVisible()

    // Acknowledge care packet
    await user.click(screen.getByRole('button', { name: /I Understand/i }))
    expect(await screen.findByTestId('care-packet-acknowledged-badge')).toHaveTextContent(
      /Acknowledged/,
    )
    expect(mockApiRequest).toHaveBeenCalledWith(
      '/api/v1/patient/me/care-packets/packet-1/acknowledge',
      expect.objectContaining({
        method: 'POST',
        clinicSlug: 'smilecare',
      }),
    )
  })
})
