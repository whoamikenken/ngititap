import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
} from './helpers/auth'

test.describe('Zone 3 — Dentist Portal (Desktop & Mobile)', () => {
  for (const viewportConfig of [
    { label: 'Desktop (1280×1024)', viewport: DESKTOP_VIEWPORT, isMobile: false },
    { label: 'Mobile (390×844)', viewport: MOBILE_VIEWPORT, isMobile: true },
  ] as const) {
    test(`@prod-smoke Dentist Portal at ${viewportConfig.label}: all 5 tabs, allergy alert badges, personal commission statement (PRC-0068241), and zero overflow`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport: viewportConfig.viewport })

      try {
        const page = await context.newPage()
        const guards = attachErrorGuards(page)
        const { email, password } = getDemoCredentials('dentist', 'smilecare')

        // Capture GET /api/v1/appointments (loaded on Dashboard and reused via 30s TanStack Query cache on My Schedule)
        const appointmentsResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/appointments') && res.request().method() === 'GET',
        )

        await loginToClinic(page, 'smilecare', email, password)

        // 1. Lands directly in Dentist Portal (My Dashboard)
        await expect(page.locator('.hc-workspace-scope')).toBeVisible()
        await expect(page.getByText('Dentist Chairside Portal')).toBeVisible()
        await expect(
          page.getByRole('heading', { name: /Good day, Dr\. Marco Alvarez/ }),
        ).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Verify compact red AllergyAlertBanner badges appear on today's schedule/chair cards when allergic patients are queued
        const dashboardAllergyBadges = page
          .getByRole('status')
          .filter({ hasText: /Allergy:/i })
        const dashboardBadgeCount = await dashboardAllergyBadges.count()
        if (dashboardBadgeCount > 0) {
          await expect(dashboardAllergyBadges.first()).toBeVisible()
          await expect(dashboardAllergyBadges.first()).toHaveClass(/bg-red-600/)
        }

        const nav = viewportConfig.isMobile
          ? page.getByRole('navigation', { name: 'Dentist mobile navigation' })
          : page.getByRole('navigation', { name: 'Dentist portal navigation' })
        await expect(nav).toBeVisible()

        // 2. My Schedule — verify heading, scope toggle, and allergy alert badges on today's schedule cards
        await nav
          .getByRole('button', { name: viewportConfig.isMobile ? 'Schedule' : 'My Schedule' })
          .click()
        const scheduleResponse = await appointmentsResponsePromise
        expect(scheduleResponse.status()).toBe(200)

        await expect(page.getByRole('heading', { name: 'My Chair Schedule' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Check allergy badge on today's schedule cards (seeded Clarissa Mendoza has Penicillin, Latex)
        const scheduleJson = (await scheduleResponse.json()) as {
          data?: Array<{ patient?: { life_threatening_allergies?: string[] } | null }>
        }
        const hasAllergicPatientToday = (scheduleJson.data ?? []).some(
          (appt) => (appt.patient?.life_threatening_allergies?.length ?? 0) > 0,
        )
        if (hasAllergicPatientToday) {
          const scheduleAllergyBadge = page
            .getByRole('status')
            .filter({ hasText: /Allergy:/i })
            .first()
          await expect(scheduleAllergyBadge).toBeVisible()
          await expect(scheduleAllergyBadge).toHaveClass(/bg-red-600/)
        }

        // 3. My Patients & History
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Patients' : 'My Patients & History',
          })
          .click()
        await expect(page.getByRole('heading', { name: 'My Patients & History' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 4. Chairside Odontogram
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Chart' : 'Chairside Odontogram',
          })
          .click()
        await expect(page.getByRole('heading', { name: 'Chairside Odontogram' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 5. My Reports & Commission — verify PRC-0068241 & strictly personal statement (no other dentists' payouts)
        const commissionsResponsePromise = page.waitForResponse(
          (res) =>
            res.url().includes('/api/v1/reports/my-commissions') &&
            res.request().method() === 'GET',
        )
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Pay' : 'My Reports & Commission',
          })
          .click()
        const commissionsResponse = await commissionsResponsePromise
        expect(commissionsResponse.status()).toBe(200)

        const commissionsPayload = (await commissionsResponse.json()) as {
          practitioner?: {
            prc_license_number?: string | null
            commission_rate_bps?: number
          }
          practitioners?: unknown
        }
        expect(commissionsPayload.practitioner?.prc_license_number).toBe('PRC-0068241')
        // Personal endpoint returns only `practitioner` (singular), never a clinic-wide `practitioners` array
        expect(commissionsPayload.practitioners).toBeUndefined()

        await expect(
          page.getByRole('heading', { name: 'My Reports & Commission' }),
        ).toBeVisible()
        await expect(page.getByText('PRC-0068241').first()).toBeVisible()
        await expect(page.getByText('Commission Payout').first()).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 6. Return to My Dashboard
        await nav
          .getByRole('button', { name: viewportConfig.isMobile ? 'Dashboard' : 'My Dashboard' })
          .click()
        await expect(
          page.getByRole('heading', { name: /Good day, Dr\. Marco Alvarez/ }),
        ).toBeVisible()
        await assertNoHorizontalOverflow(page)

        guards.assertClean()
      } finally {
        await context.close()
      }
    })
  }
})
