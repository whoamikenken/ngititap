import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'

function futureIsoDate(daysAhead: number): string {
  const target = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000)
  const year = target.getFullYear()
  const month = String(target.getMonth() + 1).padStart(2, '0')
  const day = String(target.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

test.describe('Zone 3 — 6-Tab Patient Portal (Mobile & Desktop)', () => {
  for (const viewportConfig of [
    { label: 'Mobile (390×844)', viewport: MOBILE_VIEWPORT, isMobile: true },
    { label: 'Desktop (1280×1024)', viewport: DESKTOP_VIEWPORT, isMobile: false },
  ] as const) {
    test(`@prod-smoke Patient Portal at ${viewportConfig.label}: persistent red AllergyAlertBanner, all 6 tabs, X-Ray 5-min signed URLs, consent history, Dark Mode, and zero private SOAP leak`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport: viewportConfig.viewport })

      try {
        const page = await context.newPage()
        const guards = attachErrorGuards(page)
        const { email, password } = getDemoCredentials('patient', 'smilecare')

        await loginToClinic(page, 'smilecare', email, password)

        const workspaceScope = page.locator('.hc-workspace-scope')
        await expect(workspaceScope).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Clarissa Mendoza' })).toBeVisible()

        // Persistent red AllergyAlertBanner for Clarissa Mendoza
        const allergyAlert = page
          .getByRole('alert')
          .filter({ hasText: 'Life-Threatening Allergy Alert' })
        await expect(allergyAlert).toBeVisible()
        await expect(allergyAlert).toContainText('Penicillin · Latex')
        await expect(allergyAlert).toHaveClass(/bg-red-600/)

        const nav = viewportConfig.isMobile
          ? page.getByRole('navigation', { name: 'Patient Portal Mobile Navigation' })
          : page.getByRole('navigation', { name: 'Patient Portal Navigation' })
        await expect(nav).toBeVisible()

        // Tab 1: Home & Schedule (default active)
        await expect(page.getByRole('heading', { name: 'Good day, Clarissa' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Tab 2: Treatment History & Care — strictly ZERO private SOAP notes in API payload & DOM
        const treatmentsResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/patient/me/treatments') &&
            res.request().method() === 'GET',
        )
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Care' : 'Treatment History & Care',
            exact: true,
          })
          .click()
        const treatmentsResponse = await treatmentsResponsePromise
        expect(treatmentsResponse.status()).toBe(200)

        const treatmentsPayload = (await treatmentsResponse.json()) as Record<string, unknown>
        expect(treatmentsPayload).not.toHaveProperty('clinical_notes')
        expect(treatmentsPayload).not.toHaveProperty('soap_notes')
        const serializedTreatments = JSON.stringify(treatmentsPayload).toLowerCase()
        expect(serializedTreatments).not.toContain('clinical_notes')
        expect(serializedTreatments).not.toContain('soap_notes')

        await expect(page.getByRole('heading', { name: 'Phased Treatment Plans' })).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Odontogram Tooth History' })).toBeVisible()
        await expect(allergyAlert).toBeVisible()

        const careMainText = (await page.locator('main').innerText()).toLowerCase()
        expect(careMainText).not.toContain('soap note')
        expect(careMainText).not.toContain('private soap')
        expect(careMainText).not.toContain('clinical_notes')
        await assertNoHorizontalOverflow(page)

        // Tab 3: X-Rays & Attachments — verify 5-min signed URLs response
        const filesResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/patient/me/files') && res.request().method() === 'GET',
        )
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'X-Rays' : 'X-Rays & Attachments',
            exact: true,
          })
          .click()
        const filesResponse = await filesResponsePromise
        expect(filesResponse.status()).toBe(200)

        const filesPayload = (await filesResponse.json()) as {
          data?: Array<{ signed_url?: string | null }>
          meta?: { signed_url_ttl_seconds?: number }
        }
        if (filesPayload.meta?.signed_url_ttl_seconds !== undefined) {
          expect(filesPayload.meta.signed_url_ttl_seconds).toBeLessThanOrEqual(300)
        }
        for (const file of filesPayload.data ?? []) {
          if (file.signed_url) {
            expect(file.signed_url).toMatch(/^https?:\/\//)
          }
        }

        await expect(
          page.getByText('Private Clinical Media · 5-Minute Signed Links'),
        ).toBeVisible()
        await expect(allergyAlert).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Tab 4: Book a Visit
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Book' : 'Book a Visit',
            exact: true,
          })
          .click()
        await expect(page.getByRole('heading', { name: 'Book a Dental Visit' })).toBeVisible()
        await expect(allergyAlert).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Tab 5: Edit Profile
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Profile' : 'Edit Profile',
            exact: true,
          })
          .click()
        await expect(page.getByRole('heading', { name: 'Edit My Profile' })).toBeVisible()
        await expect(allergyAlert).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Tab 6: Digital Consent & Intake — verify signed consent history
        const consentsResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/patient/me/consents') && res.request().method() === 'GET',
        )
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Consent' : 'Digital Consent & Intake',
            exact: true,
          })
          .click()
        const consentsResponse = await consentsResponsePromise
        expect(consentsResponse.status()).toBe(200)

        await expect(page.getByRole('heading', { name: 'Signed Consent History' })).toBeVisible()
        await expect(page.getByText('ra10173-v1.0').first()).toBeVisible()
        await expect(allergyAlert).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Return to Home & toggle Dark Mode cleanly
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Home' : 'Home & Schedule',
            exact: true,
          })
          .click()
        await expect(page.getByRole('heading', { name: 'Good day, Clarissa' })).toBeVisible()

        await page.getByRole('button', { name: 'Switch to dark mode' }).click()
        await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'dark')
        await expect(allergyAlert).toBeVisible()
        await assertNoHorizontalOverflow(page)

        await page.getByRole('button', { name: 'Switch to light mode' }).click()
        await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')

        guards.assertClean()
      } finally {
        await context.close()
      }
    })
  }

  test('@mutating Patient self-service booking & cancellation, profile edit (+63 normalization & restore), and consent renewal', async ({
    browser,
  }) => {
    skipIfReadonly()

    const context = await browser.newContext({ viewport: MOBILE_VIEWPORT })
    const uniqueToken = `${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`
    const bookingNote = `E2E Self-Service Prophylaxis ${uniqueToken}`

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const { email, password } = getDemoCredentials('patient', 'smilecare')

      await loginToClinic(page, 'smilecare', email, password)
      await expect(page.getByRole('heading', { name: 'Clarissa Mendoza' })).toBeVisible()

      const mobileNav = page.getByRole('navigation', { name: 'Patient Portal Mobile Navigation' })
      await expect(mobileNav).toBeVisible()

      // 1. Book a visit via BookVisitTab and cancel it cleanly
      await mobileNav.getByRole('button', { name: 'Book', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Book a Dental Visit' })).toBeVisible()

      // Choose a date 18–35 days ahead to avoid seeded appointment slot collisions
      const targetDate = futureIsoDate(18 + (Number(uniqueToken.slice(-2)) % 15))
      await page.fill('#book-visit-date', targetDate)
      await page.getByRole('button', { name: '03:00 PM' }).click()
      await page.fill('#book-visit-notes', bookingNote)

      const bookResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patient/me/appointments') &&
          res.request().method() === 'POST',
      )
      await page.getByRole('button', { name: 'Confirm Appointment' }).click()
      const bookResponse = await bookResponsePromise
      expect(bookResponse.status()).toBe(201)

      // Redirects back to Home & Schedule with success status banner
      await expect(page.getByRole('heading', { name: 'Good day, Clarissa' })).toBeVisible()
      const bookedItem = page.locator('li').filter({ hasText: bookingNote }).first()
      await expect(bookedItem).toBeVisible()

      // Cancel the newly booked visit cleanly
      const cancelResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patient/me/appointments/') &&
          res.url().includes('/cancel') &&
          res.request().method() === 'POST',
      )
      await bookedItem.getByRole('button', { name: 'Cancel appointment' }).click()
      const cancelResponse = await cancelResponsePromise
      expect(cancelResponse.status()).toBe(200)
      await expect(page.getByRole('status').filter({ hasText: /cancelled/i })).toBeVisible()

      // 2. Edit profile in EditProfileTab (+63 normalization), verify persistence, and restore original values
      await mobileNav.getByRole('button', { name: 'Profile', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Edit My Profile' })).toBeVisible()

      const originalPhone = await page.locator('#profile-phone').inputValue()
      const originalGuardian = await page.locator('#profile-guardian').inputValue()
      const originalNotes = await page.locator('#profile-medical-notes').inputValue()
      const tempGuardian = `E2E Guardian ${uniqueToken}`

      try {
        // Enter local 09... format derived from +639... to verify +63 normalization on save
        const localPhoneFormat = originalPhone.startsWith('+63')
          ? `0${originalPhone.slice(3)}`
          : '09175001122'
        const expectedNormalizedPhone = originalPhone.startsWith('+63')
          ? originalPhone
          : '+639175001122'

        await page.fill('#profile-phone', localPhoneFormat)
        await page.fill('#profile-guardian', tempGuardian)

        const saveProfilePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/patient/me') && res.request().method() === 'PATCH',
        )
        await page.getByRole('button', { name: 'Save Profile Changes' }).click()
        const saveProfileResponse = await saveProfilePromise
        expect(saveProfileResponse.status()).toBe(200)
        await expect(page.getByRole('status').filter({ hasText: /updated/i })).toBeVisible()

        // Reload and confirm +63 normalization and guardian persisted
        await page.reload()
        await expect(page.getByRole('heading', { name: 'Clarissa Mendoza' })).toBeVisible()
        await mobileNav.getByRole('button', { name: 'Profile', exact: true }).click()
        await expect(page.getByRole('heading', { name: 'Edit My Profile' })).toBeVisible()
        await expect(page.locator('#profile-phone')).toHaveValue(expectedNormalizedPhone)
        await expect(page.locator('#profile-guardian')).toHaveValue(tempGuardian)
      } finally {
        // Restore original profile fields so seeded demo data stays clean
        await page.fill('#profile-phone', originalPhone || '+639175001122')
        await page.fill('#profile-guardian', originalGuardian)
        await page.fill('#profile-medical-notes', originalNotes)
        const restorePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/patient/me') && res.request().method() === 'PATCH',
        )
        await page.getByRole('button', { name: 'Save Profile Changes' }).click()
        await restorePromise
      }

      // 3. Submit consent renewal in DigitalConsentTab
      await mobileNav.getByRole('button', { name: 'Consent', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Signed Consent History' })).toBeVisible()

      await page.fill('#consent-intake-note', `E2E annual consent renewal ${uniqueToken}`)
      await page.locator('#portal-ra10173-checkbox').check()

      const renewConsentPromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patient/me/consents') && res.request().method() === 'POST',
      )
      await page.getByRole('button', { name: 'Submit Digital Consent' }).click()
      const renewConsentResponse = await renewConsentPromise
      expect(renewConsentResponse.status()).toBe(201)

      await expect(
        page.getByRole('status').filter({ hasText: /consent/i }),
      ).toBeVisible()

      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
