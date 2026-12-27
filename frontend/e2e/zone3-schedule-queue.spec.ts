import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { IS_PROD_READONLY, clinicUrl } from './helpers/tenantUrl'

function futureUtcDate(daysAhead: number): string {
  const dt = new Date(Date.now() + daysAhead * 86_400_000)
  return dt.toISOString().slice(0, 10)
}

test.describe('Zone 3 — Schedule & Walk-In Queue', () => {
  test('@prod-smoke Weekly/Monthly calendar toggle, period navigation, Dentist Filter Pills, and Draggable Patient Queue Board render cleanly with zero overflow', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Schedule & Queue' }).click()
      await expect(page.getByRole('heading', { name: 'Schedule & Queue' })).toBeVisible()

      // 1. Draggable Patient Queue Board columns (Waiting, In Chair, Completed)
      const queueBoard = page.locator('section[aria-label="Draggable Patient Queue Board"]')
      await expect(queueBoard).toBeVisible()
      await expect(queueBoard.locator('[data-queue-column="waiting"]')).toBeVisible()
      await expect(queueBoard.locator('[data-queue-column="in_chair"]')).toBeVisible()
      await expect(queueBoard.locator('[data-queue-column="completed"]')).toBeVisible()
      await expect(queueBoard.getByText('Waiting', { exact: true })).toBeVisible()
      await expect(queueBoard.getByText('In Chair', { exact: true })).toBeVisible()
      await expect(queueBoard.getByText('Completed', { exact: true })).toBeVisible()

      // 2. Dentist Upcoming Schedules — Weekly / Monthly calendar toggle
      const calendarSection = page.locator('section[aria-label="Dentist Upcoming Schedules"]')
      await expect(calendarSection).toBeVisible()

      const calendarToggleGroup = calendarSection.getByRole('group', { name: 'Calendar view' })
      const weeklyBtn = calendarToggleGroup.getByRole('button', { name: 'Weekly', exact: true })
      const monthlyBtn = calendarToggleGroup.getByRole('button', { name: 'Monthly', exact: true })
      await expect(weeklyBtn).toHaveAttribute('aria-pressed', 'true')
      await expect(monthlyBtn).toHaveAttribute('aria-pressed', 'false')

      // 3. Period < / > navigation updates the period badge
      const periodNavGroup = calendarSection.getByRole('group', {
        name: 'Navigate calendar period',
      })
      const periodBadge = periodNavGroup.locator('span').first()
      const initialWeeklyBadge = (await periodBadge.innerText()).trim()

      await periodNavGroup.getByRole('button', { name: 'Next period' }).click()
      await expect(periodBadge).not.toHaveText(initialWeeklyBadge)
      await periodNavGroup.getByRole('button', { name: 'Previous period' }).click()
      await expect(periodBadge).toHaveText(initialWeeklyBadge)

      // Toggle to Monthly view and verify weekday headers + period navigation
      await monthlyBtn.click()
      await expect(monthlyBtn).toHaveAttribute('aria-pressed', 'true')
      await expect(weeklyBtn).toHaveAttribute('aria-pressed', 'false')
      await expect(calendarSection.getByText('Sun', { exact: true })).toBeVisible()
      await expect(calendarSection.getByText('Sat', { exact: true })).toBeVisible()

      const initialMonthlyBadge = (await periodBadge.innerText()).trim()
      await periodNavGroup.getByRole('button', { name: 'Next period' }).click()
      await expect(periodBadge).not.toHaveText(initialMonthlyBadge)
      await periodNavGroup.getByRole('button', { name: 'Previous period' }).click()
      await expect(periodBadge).toHaveText(initialMonthlyBadge)

      // Switch back to Weekly
      await weeklyBtn.click()
      await expect(weeklyBtn).toHaveAttribute('aria-pressed', 'true')

      // 4. Dentist Filter Pills
      const dentistPillsGroup = calendarSection.getByRole('group', {
        name: 'Filter schedule by dentist',
      })
      const allDentistsPill = dentistPillsGroup.getByRole('button', {
        name: 'All Dentists',
        exact: true,
      })
      await expect(allDentistsPill).toBeVisible()
      await expect(allDentistsPill).toHaveAttribute('aria-pressed', 'true')

      const pillCount = await dentistPillsGroup.getByRole('button').count()
      if (pillCount > 1) {
        const firstDentistPill = dentistPillsGroup.getByRole('button').nth(1)
        await firstDentistPill.click()
        await expect(firstDentistPill).toHaveAttribute('aria-pressed', 'true')
        await expect(allDentistsPill).toHaveAttribute('aria-pressed', 'false')
        await allDentistsPill.click()
        await expect(allDentistsPill).toHaveAttribute('aria-pressed', 'true')
      }

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@mutating Incoming Online Booking Requests (pending_approval -> Approve and Decline)', async ({
    browser,
    request,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const uniqueTag = Date.now().toString(36)
    const approveDate = futureUtcDate(8)
    const approveNotes = `E2E Approve Req ${uniqueTag}`
    const declineNotes = `E2E Decline Req ${uniqueTag}`

    try {
      const owner = getDemoCredentials('owner', 'smilecare')

      // Authenticate via API and seed two pending_approval online booking requests
      const loginRes = await request.post(clinicUrl('smilecare', '/api/v1/auth/login'), {
        headers: { Accept: 'application/json', 'X-Clinic-Slug': 'smilecare' },
        data: { email: owner.email, password: owner.password },
      })
      expect(loginRes.status()).toBe(200)
      const { token } = (await loginRes.json()) as { token: string }
      expect(token).toBeTruthy()

      const patientsRes = await request.get(clinicUrl('smilecare', '/api/v1/patients'), {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Clinic-Slug': 'smilecare',
        },
      })
      expect(patientsRes.status()).toBe(200)
      const patientsJson = (await patientsRes.json()) as { data: Array<{ id: string }> }
      const patientId = patientsJson.data[0]?.id
      expect(patientId).toBeTruthy()

      const createReq1 = await request.post(clinicUrl('smilecare', '/api/v1/appointments'), {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Clinic-Slug': 'smilecare',
        },
        data: {
          patient_id: patientId,
          scheduled_start: `${approveDate}T09:00:00.000Z`,
          scheduled_end: `${approveDate}T09:45:00.000Z`,
          visit_type: 'appointment',
          status: 'pending_approval',
          notes: approveNotes,
        },
      })
      expect([200, 201]).toContain(createReq1.status())

      const createReq2 = await request.post(clinicUrl('smilecare', '/api/v1/appointments'), {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Clinic-Slug': 'smilecare',
        },
        data: {
          patient_id: patientId,
          scheduled_start: `${approveDate}T10:30:00.000Z`,
          scheduled_end: `${approveDate}T11:15:00.000Z`,
          visit_type: 'appointment',
          status: 'pending_approval',
          notes: declineNotes,
        },
      })
      expect([200, 201]).toContain(createReq2.status())

      const page = await context.newPage()
      const guards = attachErrorGuards(page)

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Schedule & Queue' }).click()
      await expect(page.getByRole('heading', { name: 'Schedule & Queue' })).toBeVisible()

      const incomingSection = page.locator('section[aria-label="Incoming Online Booking Requests"]')
      await expect(incomingSection).toBeVisible()

      // 1. Approve the first pending_approval request
      const approveCard = incomingSection.locator('article').filter({ hasText: approveNotes })
      await expect(approveCard).toBeVisible()
      await approveCard.getByRole('button', { name: 'Approve', exact: true }).click()
      await expect(approveCard).toHaveCount(0)

      // 2. Decline the second pending_approval request with a reason
      const declineCard = incomingSection.locator('article').filter({ hasText: declineNotes })
      await expect(declineCard).toBeVisible()
      await declineCard.getByRole('button', { name: 'Decline', exact: true }).click()
      await declineCard
        .locator('input[aria-label^="Decline reason for"]')
        .fill('Slot unavailable — E2E')
      await declineCard.getByRole('button', { name: 'Confirm Decline', exact: true }).click()
      await expect(declineCard).toHaveCount(0)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@mutating Create appointment, reschedule via modal with persistence, and transition queue statuses (scheduled -> checked_in -> in_chair -> completed & cancelled)', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const uniqueTag = Date.now().toString(36)
    const testDate = futureUtcDate(6)
    const initialNotes = `E2E Initial Appt ${uniqueTag}`
    const updatedNotes = `E2E Rescheduled Appt ${uniqueTag}`
    const cancelNotes = `E2E Cancel Flow ${uniqueTag}`

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Schedule & Queue' }).click()
      await expect(page.getByRole('heading', { name: 'Schedule & Queue' })).toBeVisible()

      // Switch to a clean future date to avoid colliding with seeded today visits
      const scheduleDateInput = page.getByLabel('Schedule date')
      await scheduleDateInput.fill(testDate)
      await expect(page.getByText(`Daily Schedule · ${testDate}`)).toBeVisible()

      // 1. Create a scheduled appointment
      await page.getByRole('button', { name: 'New Appointment' }).last().click()
      await page.locator('#sched_patient').selectOption({ index: 1 })
      await page.locator('#sched_dentist').selectOption({ index: 1 })
      await page.fill('#sched_chair', 'Chair 1')
      await page.fill('#sched_start', '10:00')
      await page.fill('#sched_end', '10:45')
      await page.fill('#sched_notes', initialNotes)
      await page.getByRole('button', { name: 'Book Appointment' }).click()

      const dailySchedule = page.locator('section[aria-label="Daily Schedule"]')
      const apptCard = dailySchedule.locator('article').filter({ hasText: initialNotes })
      await expect(apptCard).toBeVisible()
      await expect(apptCard).toContainText('Scheduled')
      await expect(apptCard).toContainText('Chair 1')

      // 2. Open the Reschedule / Edit modal (`aria-labelledby="reschedule-appt-title"`)
      await apptCard.getByRole('button', { name: 'Reschedule' }).click()

      const modal = page.locator('[role="dialog"][aria-labelledby="reschedule-appt-title"]')
      await expect(modal).toBeVisible()
      await expect(modal.locator('#reschedule-appt-title')).toHaveText(
        'Edit / Reschedule Appointment',
      )

      await modal.locator('#reschedule_start').fill('11:00')
      await modal.locator('#reschedule_end').fill('11:45')
      await modal.locator('#reschedule_chair').fill('Chair 3')
      await modal.locator('#reschedule_notes').fill(updatedNotes)
      await modal.getByRole('button', { name: 'Save Changes' }).click()

      await expect(modal).toBeHidden()
      const updatedCard = dailySchedule.locator('article').filter({ hasText: updatedNotes })
      await expect(updatedCard).toBeVisible()
      await expect(updatedCard).toContainText('Chair 3')

      // 3. Reload and verify rescheduled slot & notes persisted
      await page.goto(clinicUrl('smilecare', '/app'))
      await moduleNav.getByRole('button', { name: 'Schedule & Queue' }).click()
      await page.getByLabel('Schedule date').fill(testDate)

      const persistedCard = dailySchedule.locator('article').filter({ hasText: updatedNotes })
      await expect(persistedCard).toBeVisible()
      await expect(persistedCard).toContainText('Chair 3')
      await expect(persistedCard).toContainText('Scheduled')

      // 4. Transition queue statuses: scheduled -> checked_in -> in_chair -> completed
      await persistedCard.getByRole('button', { name: 'Check In' }).click()
      await expect(persistedCard).toContainText('Checked In')

      await persistedCard.getByRole('button', { name: 'Seat in Chair' }).click()
      await expect(persistedCard).toContainText('In Chair')

      await persistedCard.getByRole('button', { name: 'Complete Visit' }).click()
      await expect(persistedCard).toContainText('Completed')

      // 5. Create a second appointment and transition it to Cancelled
      await page.getByRole('button', { name: 'New Appointment' }).last().click()
      await page.locator('#sched_patient').selectOption({ index: 1 })
      await page.fill('#sched_chair', 'Chair 2')
      await page.fill('#sched_start', '14:00')
      await page.fill('#sched_end', '14:30')
      await page.fill('#sched_notes', cancelNotes)
      await page.getByRole('button', { name: 'Book Appointment' }).click()

      const cancelCard = dailySchedule.locator('article').filter({ hasText: cancelNotes })
      await expect(cancelCard).toBeVisible()
      await cancelCard.getByRole('button', { name: 'Cancel' }).click()
      await expect(cancelCard).toContainText('Cancelled')

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
