import { expect, test } from '@playwright/test'

test.describe('Zone 3 — Staff Workspace, Allergy Alert Banner & Cross-Tenant Isolation', () => {
  test('creates a walk-in patient with life-threatening allergies in SmileCare and proves BrightTooth cannot see it', async ({
    browser,
  }) => {
    const uniqueToken = `${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`
    const walkInFirstName = 'IsolateTest'
    const walkInLastName = `Santos${uniqueToken}`
    // Philippine E.164 format: +639XXXXXXXXX (+63919 + 7 digits = 13 chars)
    const walkInPhone = `+63919${uniqueToken.padStart(7, '0').slice(-7)}`

    // 1. SmileCare owner logs in and creates a walk-in patient with life-threatening allergies
    const smilecareContext = await browser.newContext()
    try {
      const smilecarePage = await smilecareContext.newPage()
      await smilecarePage.goto('/login?clinic=smilecare')

      await smilecarePage.fill('#login_email', 'admin@smilecare.com')
      await smilecarePage.fill('#login_password', 'password')
      await smilecarePage.getByRole('button', { name: 'Sign In' }).click()

      await expect(smilecarePage).toHaveURL(/\/app/)
      await expect(smilecarePage.locator('header')).toContainText('SmileCare Dental Studio')
      await expect(
        smilecarePage.getByRole('heading', { name: 'Operations Overview' }),
      ).toBeVisible()
      await smilecarePage.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(
        smilecarePage.getByRole('heading', { name: 'Patients & Charts' }),
      ).toBeVisible()

      // Open Walk-In Patient creation form
      await smilecarePage.getByRole('button', { name: 'New Walk-In Patient' }).click()
      await smilecarePage.getByPlaceholder('First Name *').fill(walkInFirstName)
      await smilecarePage.getByPlaceholder('Last Name *').fill(walkInLastName)
      await smilecarePage.getByPlaceholder('Mobile (+639… or 09…) *').fill(walkInPhone)
      await smilecarePage.getByLabel('Birthdate').fill('1988-03-14')
      await smilecarePage
        .getByPlaceholder('Life-Threatening Allergies (comma-separated, e.g. Penicillin, Latex)')
        .fill('Penicillin, Lidocaine')

      await smilecarePage.getByRole('button', { name: 'Create Walk-In Chart' }).click()

      await expect(
        smilecarePage.getByText(`Created walk-in chart for ${walkInFirstName} ${walkInLastName}.`),
      ).toBeVisible()

      // Persistent red AllergyAlertBanner must render on the patient's chart
      const allergyAlert = smilecarePage
        .getByRole('alert')
        .filter({ hasText: 'Life-Threatening Allergy Alert' })
      await expect(allergyAlert).toBeVisible()
      await expect(allergyAlert).toContainText('Penicillin · Lidocaine')
      await expect(allergyAlert).toHaveClass(/bg-red-600/)

      // Sign out cleanly
      await smilecarePage.getByRole('button', { name: 'Sign Out' }).click()
      await expect(smilecarePage).not.toHaveURL(/\/app/)
    } finally {
      await smilecareContext.close()
    }

    // 2. BrightTooth owner logs in from a fresh context and verifies SmileCare's patient is invisible
    const brighttoothContext = await browser.newContext()
    try {
      const brighttoothPage = await brighttoothContext.newPage()
      await brighttoothPage.goto('/login?clinic=brighttooth')

      await brighttoothPage.fill('#login_email', 'admin@brighttooth.com')
      await brighttoothPage.fill('#login_password', 'password')
      await brighttoothPage.getByRole('button', { name: 'Sign In' }).click()

      await expect(brighttoothPage).toHaveURL(/\/app/)
      await expect(brighttoothPage.locator('header')).toContainText('BrightTooth Family & Braces')
      await expect(
        brighttoothPage.getByRole('heading', { name: 'Operations Overview' }),
      ).toBeVisible()
      await brighttoothPage.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(
        brighttoothPage.getByRole('heading', { name: 'Patients & Charts' }),
      ).toBeVisible()

      // Search for SmileCare's newly created walk-in patient
      const searchResponsePromise = brighttoothPage.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patients') &&
          res.url().includes(encodeURIComponent(walkInLastName)) &&
          res.status() === 200,
      )
      await brighttoothPage.getByLabel('Search patients').fill(walkInLastName)
      await searchResponsePromise

      await expect(
        brighttoothPage.getByText('No patient charts match your current filter.'),
      ).toBeVisible()
      await expect(brighttoothPage.locator('body')).not.toContainText(walkInLastName)
    } finally {
      await brighttoothContext.close()
    }
  })
})
