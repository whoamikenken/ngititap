import { expect, test } from '@playwright/test'

test.describe('Zone 2 — Locked Patient Signup & RA 10173 Consent Gate', () => {
  test('renders uniform locked auth layout ignoring clinic theme overrides while displaying verified clinic trust badge', async ({
    browser,
  }) => {
    const smilecareContext = await browser.newContext()
    const brighttoothContext = await browser.newContext()

    try {
      const smilecarePage = await smilecareContext.newPage()
      await smilecarePage.goto('/patient/signup?clinic=smilecare')

      await expect(
        smilecarePage.getByRole('heading', { name: 'Patient Account Registration' }),
      ).toBeVisible()
      await expect(smilecarePage.getByText('NgitiTap Locked System Authentication')).toBeVisible()
      await expect(smilecarePage.getByLabel('Verified clinic')).toBeVisible()
      await expect(smilecarePage.getByText('SmileCare Dental Studio').first()).toBeVisible()

      const smilecareLayout = await smilecarePage.evaluate(() => {
        const themedElement = document.querySelector('[style*="--clinic-primary"]')
        const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')
        const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
        return {
          hasClinicThemeOverride: Boolean(themedElement),
          wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : '',
          submitBg: submitBtn ? getComputedStyle(submitBtn).backgroundColor : '',
        }
      })

      const brighttoothPage = await brighttoothContext.newPage()
      await brighttoothPage.goto('/patient/signup?clinic=brighttooth')

      await expect(
        brighttoothPage.getByRole('heading', { name: 'Patient Account Registration' }),
      ).toBeVisible()
      await expect(brighttoothPage.getByText('NgitiTap Locked System Authentication')).toBeVisible()
      await expect(brighttoothPage.getByLabel('Verified clinic')).toBeVisible()
      await expect(brighttoothPage.getByText('BrightTooth Family & Braces').first()).toBeVisible()

      const brighttoothLayout = await brighttoothPage.evaluate(() => {
        const themedElement = document.querySelector('[style*="--clinic-primary"]')
        const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')
        const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
        return {
          hasClinicThemeOverride: Boolean(themedElement),
          wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : '',
          submitBg: submitBtn ? getComputedStyle(submitBtn).backgroundColor : '',
        }
      })

      expect(smilecareLayout.hasClinicThemeOverride).toBe(false)
      expect(brighttoothLayout.hasClinicThemeOverride).toBe(false)
      expect(smilecareLayout.wrapperBg).toBe(brighttoothLayout.wrapperBg)
      expect(smilecareLayout.submitBg).toBe(brighttoothLayout.submitBg)
    } finally {
      await smilecareContext.close()
      await brighttoothContext.close()
    }
  })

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
