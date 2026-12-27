import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as apiModule from '../../../lib/api'
import { BookVisitTab } from '../../patients/portal/BookVisitTab'
import { ClinicProfilePanel } from '../../settings/ClinicProfilePanel'
import { NotificationsBell } from '../../workspace/NotificationsBell'

function createWrapper(withRouter = false) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  })

  return function Wrapper({ children }: { children: React.ReactNode }) {
    const content = <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    return withRouter ? <MemoryRouter>{content}</MemoryRouter> : content
  }
}

describe('Features 2 & 6 Frontend — Live Slots, Notifications action_url, & Timezone/Workflow Settings', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('BookVisitTab loads live available slots and submits exact slot timestamps', async () => {
    const onBooked = vi.fn()
    const requestSpy = vi.spyOn(apiModule, 'apiRequest').mockImplementation(async (path, options) => {
      if (path === '/api/v1/clinic/dentists') {
        return {
          data: [
            {
              user_id: 'dentist-1',
              name: 'Dr. Maria Santos, DMD',
              role: 'owner',
              specialty: 'General Dentistry',
              prc_license_number: 'PRC-123',
              chair_assignment: 'Chair 1',
              availability_json: [{ day: 'Mon', start: '09:00', end: '17:00' }],
            },
          ],
          meta: { total: 1 },
        }
      }
      if (path.startsWith('/api/v1/appointments/available-slots')) {
        return {
          date: '2027-01-18',
          timezone: 'Asia/Manila',
          duration_minutes: 45,
          step_minutes: 30,
          dentist_user_id: null,
          has_configured_schedule: true,
          slots: [
            {
              start: '2027-01-18T01:00:00Z',
              end: '2027-01-18T01:45:00Z',
              local_start: '09:00',
              local_end: '09:45',
              label: '09:00 AM',
              dentist_user_ids: ['dentist-1'],
            },
            {
              start: '2027-01-18T02:30:00Z',
              end: '2027-01-18T03:15:00Z',
              local_start: '10:30',
              local_end: '11:15',
              label: '10:30 AM',
              dentist_user_ids: ['dentist-1'],
            },
          ],
        }
      }
      if (path === '/api/v1/patient/me/appointments' && options?.method === 'POST') {
        return {
          message: 'Appointment request submitted and pending clinic approval.',
          appointment: {
            id: 'appt-1',
            status: 'pending_approval',
          },
        }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    const Wrapper = createWrapper()
    render(
      <Wrapper>
        <BookVisitTab
          token="test-token"
          clinicSlug="smilecare"
          clinicName="SmileCare Dental Studio"
          onBooked={onBooked}
        />
      </Wrapper>,
    )

    const grid = await screen.findByTestId('live-slots-grid')
    expect(grid).toBeInTheDocument()
    expect(screen.getByText('Asia/Manila')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '10:30 AM' }))
    fireEvent.click(screen.getByRole('button', { name: /Confirm Appointment/i }))

    await waitFor(() => {
      expect(onBooked).toHaveBeenCalledWith(
        'Appointment request submitted and pending clinic approval.',
      )
    })

    const postCall = requestSpy.mock.calls.find(
      ([path, opts]) => path === '/api/v1/patient/me/appointments' && opts?.method === 'POST',
    )
    expect(postCall?.[1]?.body).toMatchObject({
      scheduled_start: '2027-01-18T02:30:00Z',
      scheduled_end: '2027-01-18T03:15:00Z',
    })
  })

  it('NotificationsBell navigates when clicking a notification with action_url', async () => {
    const onNavigate = vi.fn()
    vi.spyOn(apiModule, 'apiRequest').mockImplementation(async (path, options) => {
      if (path === '/api/v1/notifications') {
        return {
          data: [
            {
              id: 'notif-1',
              clinic_id: 'clinic-1',
              user_id: 'user-1',
              title: 'New Online Booking Request',
              body: 'Clarissa requested a dental visit.',
              category: 'appointment',
              action_url: '/app?tab=schedule',
              read_at: null,
              created_at: '2027-01-18T01:00:00Z',
            },
          ],
          meta: { unread_count: 1, total: 1 },
        }
      }
      if (path === '/api/v1/notifications/notif-1/read' && options?.method === 'POST') {
        return { message: 'Notification marked as read.', unread_count: 0 }
      }
      throw new Error(`Unexpected path: ${path}`)
    })

    const Wrapper = createWrapper(true)
    render(
      <Wrapper>
        <NotificationsBell token="test-token" clinicSlug="smilecare" onNavigate={onNavigate} />
      </Wrapper>,
    )

    await screen.findByTestId('notifications-unread-badge')
    fireEvent.click(screen.getByRole('button', { name: 'Notifications' }))
    fireEvent.click(await screen.findByText('New Online Booking Request'))

    expect(onNavigate).toHaveBeenCalledWith('/app?tab=schedule')
  })

  it('ClinicProfilePanel renders timezone & workflow automation toggles and submits updates', async () => {
    vi.spyOn(apiModule, 'fetchClinicSettings').mockResolvedValue({
      clinic: {
        id: 'clinic-1',
        slug: 'smilecare',
        name: 'SmileCare Dental Studio',
        tax_status: 'non_vat',
        default_tooth_notation: 'fdi',
        timezone: 'Asia/Manila',
        workflow_settings_json: {
          require_online_booking_approval: false,
          auto_schedule_24h_reminder: true,
          auto_schedule_6m_recall: true,
          default_reminder_channel: 'sms',
        },
        plan_tier: 'reverse_trial',
        trial_ends_at: null,
        patient_cap: 50,
        logo_url: null,
        updated_at: null,
      },
    })

    const updateSpy = vi.spyOn(apiModule, 'updateClinicSettings').mockResolvedValue({
      message: 'Clinic profile settings updated.',
      clinic: {
        id: 'clinic-1',
        slug: 'smilecare',
        name: 'SmileCare Dental Studio',
        tax_status: 'non_vat',
        default_tooth_notation: 'fdi',
        timezone: 'Asia/Singapore',
        workflow_settings_json: {
          require_online_booking_approval: true,
          auto_schedule_24h_reminder: true,
          auto_schedule_6m_recall: true,
          default_reminder_channel: 'email',
        },
        plan_tier: 'reverse_trial',
        trial_ends_at: null,
        patient_cap: 50,
        logo_url: null,
        updated_at: null,
      },
    })

    const Wrapper = createWrapper()
    render(
      <Wrapper>
        <ClinicProfilePanel token="test-token" clinicSlug="smilecare" />
      </Wrapper>,
    )

    const tzSelect = (await screen.findByLabelText(/Clinic Timezone/i)) as HTMLSelectElement
    expect(tzSelect.value).toBe('Asia/Manila')

    fireEvent.change(tzSelect, { target: { value: 'Asia/Singapore' } })
    fireEvent.click(screen.getByLabelText(/Require front-desk approval for online bookings/i))
    fireEvent.change(screen.getByLabelText(/Default Automated Reminder Channel/i), {
      target: { value: 'email' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Save Clinic Settings/i }))

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'test-token',
        'smilecare',
        expect.objectContaining({
          timezone: 'Asia/Singapore',
          workflow_settings_json: {
            require_online_booking_approval: true,
            auto_schedule_24h_reminder: true,
            auto_schedule_6m_recall: true,
            default_reminder_channel: 'email',
          },
        }),
      )
    })
  })
})
