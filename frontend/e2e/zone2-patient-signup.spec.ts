import { type Page, expect, test } from '@playwright/test'

const DEMO_CLINICS = [
  { slug: 'smilecare', name: 'SmileCare Dental Studio' },
  { slug: 'brighttooth', name: 'BrightTooth Family & Braces' },
  { slug: 'lumina', name: 'Lumina Aesthetic & Cosmetic Dentistry' },
  { slug: 'littlesmiles', name: 'LittleSmiles Pediatric Dental Clinic' },
] as const

const VIEWPORTS = [
  { label: 'Desktop (1280×800)', width: 1280, height: 800 },
  { label: 'Mobile (390×844)', width: 390, height: 844 },
] as const

const ZONE2_ROUTES = [
  { path: '/patient/signup', heading: 'Patient Account Registration' },
  { path: '/login', heading: 'Sign in to NgitiTap' },
] as const

async function inspectLockedZone2Layout(page: Page) {
  return page.evaluate(() => {
    const themedElement = document.querySelector('[style*="--clinic-primary"]')
    const rootPrimaryVar = getComputedStyle(document.documentElement)
      .getPropertyValue('--clinic-primary')
      .trim()
    const bodyPrimaryVar = getComputedStyle(document.body)
      .getPropertyValue('--clinic-primary')
      .trim()
    const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')
    const wrapper = document.querySelector<HTMLElement>('.min-h-screen')

    return {
      hasClinicThemeOverride: Boolean(themedElement),
      rootPrimaryVar,
      bodyPrimaryVar,
      wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : '',
      submitBg: submitBtn ? getComputedStyle(submitBtn).backgroundColor : '',
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }
  })
}

test.describe('Zone 2 — Locked Patient Signup & RA 10173 Consent Gate', () => {
  for (const viewport of VIEWPORTS) {
    test(`renders uniform locked auth layout on /patient/signup and /login across all 4 clinics at ${viewport.label}`, async ({
      browser,
    }) => {
      const routeStyles = new Map<string, { wrapperBgs: string[]; submitBgs: string[] }>()
      for (const route of ZONE2_ROUTES) {
        routeStyles.set(route.path, { wrapperBgs: [], submitBgs: [] })
      }

      for (const clinic of DEMO_CLINICS) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()

          for (const route of ZONE2_ROUTES) {
            await page.goto(`${route.path}?clinic=${clinic.slug}`)

            await expect(page.getByRole('heading', { name: route.heading })).toBeVisible()
            await expect(page.getByText('NgitiTap Locked System Authentication')).toBeVisible()
            await expect(page.getByLabel('Verified clinic')).toBeVisible()
            await expect(page.getByText(clinic.name).first()).toBeVisible()

            const layout = await inspectLockedZone2Layout(page)
            expect(layout.hasClinicThemeOverride).toBe(false)
            expect(layout.rootPrimaryVar).toBe('')
            expect(layout.bodyPrimaryVar).toBe('')
            expect(layout.wrapperBg).toBeTruthy()
            expect(layout.submitBg).toBeTruthy()
            expect(layout.docScrollWidth).toBeLessThanOrEqual(layout.innerWidth)

            const recorded = routeStyles.get(route.path)
            recorded?.wrapperBgs.push(layout.wrapperBg)
            recorded?.submitBgs.push(layout.submitBg)
          }
        } finally {
          await context.close()
        }
      }

      // All 4 clinics must render identical Zone 2 wrapper and submit button styling
      for (const route of ZONE2_ROUTES) {
        const recorded = routeStyles.get(route.path)
        expect(recorded?.wrapperBgs).toHaveLength(DEMO_CLINICS.length)
        expect(recorded?.submitBgs).toHaveLength(DEMO_CLINICS.length)
        expect(new Set(recorded?.wrapperBgs).size).toBe(1)
        expect(new Set(recorded?.submitBgs).size).toBe(1)
      }
    })
  }

  test('rejects submission when RA 10173 consent is unchecked and registers cleanly once accepted', async ({
    page,
  }) => {
    const uniqueSuffix = `${Date.now()}${Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, '0')}`
    // Philippine E.164 format: +639XXXXXXXXX (+63917 + 7 digits = 13 chars)
    const uniqueMobileDigits = uniqueSuffix.slice(-7)
    const email = `e2e.patient.${uniqueSuffix}@example.test`
    const phone = `+63917${uniqueMobileDigits}`

    await page.goto('/patient/signup?clinic=smilecare')
    await expect(page.getByText('SmileCare Dental Studio').first()).toBeVisible()

    await page.fill('#first_name', 'Andrea')
    await page.fill('#last_name', `Cruz${uniqueSuffix.slice(-4)}`)
    await page.fill('#phone', phone)
    await page.fill('#email', email)
    await page.fill('#birthdate', '1994-06-20')
    await page.fill('#password', 'Password123!')

    // Leave RA 10173 privacy consent unchecked and attempt submit
    const consentCheckbox = page.locator('#ra_10173_privacy_consent')
    await expect(consentCheckbox).not.toBeChecked()
    await page.getByRole('button', { name: 'Create Patient Account' }).click()

    await expect(page.locator('#consent_error')).toContainText(
      'You must agree to the Philippine Data Privacy Act (RA 10173) notice to continue.',
    )
    await expect(page).toHaveURL(/\/patient\/signup/)

    // Accept RA 10173 privacy consent and submit again
    await consentCheckbox.check()
    await expect(consentCheckbox).toBeChecked()
    await page.getByRole('button', { name: 'Create Patient Account' }).click()

    await expect(page).toHaveURL(/\/app/)
    await expect(page.locator('header')).toContainText('SmileCare Dental Studio')
    await expect(page.locator('header')).toContainText(email)
    await expect(page.getByText('RA 10173 Consent (ra10173-v1.0) recorded')).toBeVisible()
  })
})
