import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { IS_PROD_READONLY } from './helpers/tenantUrl'

test.describe('Zone 3 — Reminders Queue', () => {
  test('@mutating Schedule patient appointment reminder, verify listing in RemindersQueueView, and test status filtering + cancellation', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const uniqueTag = Date.now().toString(36)
    const reminderMessage = `E2E 24h Appointment Reminder ${uniqueTag}`

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Reminders' }).click()
      await expect(page.getByRole('heading', { name: 'Reminders' })).toBeVisible()

      // 1. Schedule a new 24h appointment reminder
      await page.getByRole('button', { name: 'Schedule Reminder' }).click()
      await expect(
        page.getByRole('heading', { name: /Schedule New Patient Reminder/i }),
      ).toBeVisible()

      await page.locator('#reminder_type').selectOption('appointment_24h')
      await page.locator('#reminder_channel').selectOption('sms')
      await page.fill('#reminder_message', reminderMessage)
      await page.getByRole('button', { name: 'Create Reminder' }).click()

      // 2. Verify reminder appears in RemindersQueueView
      await page.fill('#reminder_search', reminderMessage)
      const reminderCard = page.locator('article').filter({ hasText: reminderMessage })
      await expect(reminderCard).toBeVisible()
      await expect(reminderCard).toContainText('24h Appointment')
      await expect(reminderCard).toContainText('sms')
      await expect(reminderCard).toContainText('pending')

      // 3. Test status filtering
      await page.selectOption('#reminder_status_filter', 'pending')
      await expect(reminderCard).toBeVisible()

      await page.selectOption('#reminder_status_filter', 'cancelled')
      await expect(reminderCard).toHaveCount(0)
      await expect(page.getByText('No reminders match the current filters')).toBeVisible()

      // Switch back to Pending and cancel the reminder
      await page.selectOption('#reminder_status_filter', 'pending')
      await expect(reminderCard).toBeVisible()

      await reminderCard.getByRole('button', { name: 'Cancel' }).click()
      await expect(page.getByRole('status')).toContainText(/cancelled/i)

      // 4. Verify cancelled reminder now appears under Cancelled status filter
      await page.selectOption('#reminder_status_filter', 'cancelled')
      const cancelledCard = page.locator('article').filter({ hasText: reminderMessage })
      await expect(cancelledCard).toBeVisible()
      await expect(cancelledCard).toContainText('cancelled')
      await expect(cancelledCard.getByRole('button', { name: 'Cancel' })).toHaveCount(0)

      // 5. Schedule a pending SMS reminder and verify bulk "Send N Pending SMS" dispatch button
      const bulkSmsMessage = `E2E Bulk SMS Dispatch ${uniqueTag}`
      await page.fill('#reminder_search', '')
      await page.selectOption('#reminder_status_filter', 'all')

      await page.getByRole('button', { name: 'Schedule Reminder' }).click()
      await page.locator('#reminder_type').selectOption('appointment_24h')
      await page.locator('#reminder_channel').selectOption('sms')
      await page.fill('#reminder_message', bulkSmsMessage)
      await page.getByRole('button', { name: 'Create Reminder' }).click()

      const bulkDispatchBtn = page.getByRole('button', { name: /Send \d+ Pending SMS/i })
      await expect(bulkDispatchBtn).toBeVisible()
      await expect(bulkDispatchBtn).toBeEnabled()
      await bulkDispatchBtn.click()
      await expect(page.getByRole('status')).toContainText(/dispatch|queued|sent/i)

      await page.fill('#reminder_search', bulkSmsMessage)
      const dispatchedCard = page.locator('article').filter({ hasText: bulkSmsMessage })
      await expect(dispatchedCard).toBeVisible()
      await expect(dispatchedCard).not.toContainText('pending')

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
