import { expect, test } from '@playwright/test'
import {
  MOBILE_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { IS_PROD_READONLY } from './helpers/tenantUrl'

test.describe('Zone 3 — New Stitch Screens (Care & Rx, Notifications Bell, Mobile Chairside Odontogram)', () => {
  test('@prod-smoke Patient Post-Care & Rx at 390×844: seeded Crown Prep packet + NotificationsBell popover (read-only)', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: MOBILE_VIEWPORT })
    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const { email, password } = getDemoCredentials('patient', 'smilecare')
      await loginToClinic(page, 'smilecare', email, password)

      await expect(page.getByRole('heading', { name: 'Clarissa Mendoza' })).toBeVisible()

      // Open NotificationsBell popover without mutating (do NOT click Mark all read)
      const bell = page.getByRole('button', { name: 'Notifications' }).first()
      await expect(bell).toBeVisible()
      await bell.click()
      const popover = page.locator('section[role="dialog"][aria-label="Notifications"]')
      await expect(popover).toBeVisible()
      await expect(popover.getByRole('heading', { name: 'Your Notifications' })).toBeVisible()
      await expect(popover.getByRole('button', { name: /Mark all read/i })).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await page.keyboard.press('Escape')
      await expect(popover).toBeHidden()

      // Navigate to Post-Procedure Care & Rx tab and select seeded Crown Prep & Temp Crown (#16) packet
      await page.getByRole('button', { name: /Post-Care/ }).first().click()
      await expect(
        page.getByRole('heading', { name: /Post-Procedure Care & Rx/i }),
      ).toBeVisible()
      await expect(page.getByText('Crown Prep & Temp Crown (#16)').first()).toBeVisible()

      const crownPacketTab = page.getByRole('tab', { name: 'Crown Prep & Temp Crown (#16)' })
      if ((await crownPacketTab.count()) > 0) {
        await crownPacketTab.first().click()
      }
      await expect(
        page
          .locator('section[aria-label="Active Care Plan"]')
          .getByRole('heading', { name: 'Crown Prep & Temp Crown (#16)' }),
      ).toBeVisible()

      const rxSection = page.locator('section[aria-label="Prescribed Medications"]')
      await expect(rxSection).toBeVisible()
      await expect(rxSection.getByText('Amoxicillin').first()).toBeVisible()

      const checklistSection = page.locator('section[aria-label="Post-Care Checklist"]')
      await expect(checklistSection).toBeVisible()
      await expect(checklistSection.getByText('Post-Care Checklist')).toBeVisible()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@prod-smoke Dentist Mobile Chairside Odontogram at 390×844: Q1–Q4 pills, tooth cards, inspector + NotificationsBell (read-only)', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: MOBILE_VIEWPORT })
    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const { email, password } = getDemoCredentials('dentist', 'smilecare')
      await loginToClinic(page, 'smilecare', email, password)

      // Verify NotificationsBell opens & closes cleanly without mutating
      const bell = page.getByRole('button', { name: 'Notifications' }).first()
      await expect(bell).toBeVisible()
      await bell.click()
      const popover = page.locator('section[role="dialog"][aria-label="Notifications"]')
      await expect(popover).toBeVisible()
      await expect(popover.getByRole('heading', { name: 'Your Notifications' })).toBeVisible()
      await assertNoHorizontalOverflow(page)
      await page.keyboard.press('Escape')
      await expect(popover).toBeHidden()

      // Open Mobile Chairside Odontogram
      const nav = page
        .getByRole('navigation')
        .filter({ has: page.getByRole('button', { name: 'Chart' }) })
      await nav.getByRole('button', { name: 'Chart' }).click()
      await expect(page.getByRole('heading', { name: 'Chairside Odontogram' })).toBeVisible()

      // Verify Q1–Q4 quadrant pills
      const quadrantSelector = page.locator('section[aria-label="FDI Quadrant Selector"]')
      await expect(quadrantSelector.getByRole('button', { name: /Q1 \(18–11\)/ })).toBeVisible()
      await expect(quadrantSelector.getByRole('button', { name: /Q2 \(21–28\)/ })).toBeVisible()
      await expect(quadrantSelector.getByRole('button', { name: /Q3 \(31–38\)/ })).toBeVisible()
      await expect(quadrantSelector.getByRole('button', { name: /Q4 \(48–41\)/ })).toBeVisible()

      // Verify tooth cards & switching quadrants updates the focused tooth inspector
      const toothStrip = page.locator('section[aria-label="FDI Tooth Strip"]')
      await expect(toothStrip.getByRole('button', { name: /Tooth #16/ })).toBeVisible()

      await quadrantSelector.getByRole('button', { name: /Q2 \(21–28\)/ }).click()
      await expect(toothStrip.getByRole('button', { name: /Tooth #26/ })).toBeVisible()

      const inspector = page.locator('section[aria-label="Selected Tooth Details"]')
      await expect(inspector).toBeVisible()
      await expect(inspector).toContainText('Tooth #26')
      await expect(
        inspector.getByRole('group', { name: '5-Surface Tooth Selector' }),
      ).toBeVisible()
      await expect(inspector.locator('#mobile-tooth-condition')).toBeVisible()
      await expect(inspector.locator('#mobile-chairside-note')).toBeVisible()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@mutating Patient Mobile at 390×844: acknowledge Care & Rx (I Understand) and Mark all read in NotificationsBell', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: MOBILE_VIEWPORT })
    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const { email, password } = getDemoCredentials('patient', 'smilecare')
      await loginToClinic(page, 'smilecare', email, password)

      // 1. Acknowledge Post-Procedure Care & Rx packet
      await page.getByRole('button', { name: /Post-Care/ }).first().click()
      await expect(page.getByText('Crown Prep & Temp Crown (#16)').first()).toBeVisible()

      const crownPacketTab = page.getByRole('tab', { name: 'Crown Prep & Temp Crown (#16)' })
      if ((await crownPacketTab.count()) > 0) {
        await crownPacketTab.first().click()
      }
      await expect(
        page
          .locator('section[aria-label="Active Care Plan"]')
          .getByRole('heading', { name: 'Crown Prep & Temp Crown (#16)' }),
      ).toBeVisible()

      const iUnderstand = page.getByRole('button', { name: 'I Understand' })
      if ((await iUnderstand.count()) > 0) {
        await iUnderstand.first().click()
      }
      await expect(page.getByTestId('care-packet-acknowledged-badge')).toBeVisible()

      // 2. Mark all notifications read via NotificationsBell
      const bell = page.getByRole('button', { name: 'Notifications' }).first()
      await bell.click()
      const popover = page.locator('section[role="dialog"][aria-label="Notifications"]')
      await expect(popover).toBeVisible()

      const markAllBtn = popover.getByRole('button', { name: /Mark all read/i })
      if (await markAllBtn.isEnabled()) {
        await markAllBtn.click()
        await expect(markAllBtn).toBeDisabled()
      }
      await expect(page.getByTestId('notifications-unread-badge')).toHaveCount(0)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@mutating Dentist Mobile Chairside Odontogram at 390×844: record and save a chairside tooth entry', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: MOBILE_VIEWPORT })
    const uniqueTag = Date.now().toString(36)

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const { email, password } = getDemoCredentials('dentist', 'smilecare')
      await loginToClinic(page, 'smilecare', email, password)

      const nav = page
        .getByRole('navigation')
        .filter({ has: page.getByRole('button', { name: 'Chart' }) })
      await nav.getByRole('button', { name: 'Chart' }).click()
      await expect(page.getByRole('heading', { name: 'Chairside Odontogram' })).toBeVisible()

      // Select Q1 -> Tooth #16 -> Occlusal surface -> Composite Filling -> save
      const toothStrip = page.locator('section[aria-label="FDI Tooth Strip"]')
      await toothStrip.getByRole('button', { name: /Tooth #16/ }).click()

      const inspector = page.locator('section[aria-label="Selected Tooth Details"]')
      await inspector.getByRole('button', { name: 'Occlusal (O)' }).click()
      await inspector.locator('#mobile-tooth-condition').selectOption('composite_filling')
      await inspector
        .locator('#mobile-chairside-note')
        .fill(`E2E Mobile Chairside #16 ${uniqueTag}`)
      await inspector.getByRole('button', { name: 'Save Chairside Entry' }).click()

      await expect(page.getByRole('status')).toContainText('Chairside entry saved for Tooth #16.')
      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
