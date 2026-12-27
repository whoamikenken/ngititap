import { type Page, expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  skipIfReadonly,
} from './helpers/auth'
import { clinicPathRegex, clinicUrl } from './helpers/tenantUrl'

const DEMO_CLINICS = [
  { slug: 'smilecare', name: 'SmileCare Dental Studio' },
  { slug: 'brighttooth', name: 'BrightTooth Family & Braces' },
  { slug: 'lumina', name: 'Lumina Aesthetic & Cosmetic Dentistry' },
  { slug: 'littlesmiles', name: 'LittleSmiles Pediatric Dental Clinic' },
] as const

const VIEWPORTS = [
  { label: `Desktop (${DESKTOP_VIEWPORT.width}×${DESKTOP_VIEWPORT.height})`, ...DESKTOP_VIEWPORT },
  { label: `Mobile (${MOBILE_VIEWPORT.width}×${MOBILE_VIEWPORT.height})`, ...MOBILE_VIEWPORT },
] as const

const WORKSPACE_THEMES = ['light', 'dark'] as const

async function inspectLockedZone2Layout(page: Page, clinicName: string) {
  await expect
    .poll(
      async () =>
        page.evaluate((name) => {
          const logoImg = document.querySelector<HTMLImageElement>(`img[alt="${name} logo"]`)
          return Boolean(logoImg && logoImg.complete && logoImg.naturalWidth > 0)
        }, clinicName),
      {
        timeout: 10_000,
        message: `Clinic logo for ${clinicName} should finish loading over network`,
      },
    )
    .toBe(true)

  return page.evaluate((name) => {
    const themedElement = document.querySelector('[style*="--clinic-primary"]')
    const workspaceScopeElement = document.querySelector('.hc-workspace-scope')
    const rootPrimaryVar = getComputedStyle(document.documentElement)
      .getPropertyValue('--clinic-primary')
      .trim()
    const bodyPrimaryVar = getComputedStyle(document.body)
      .getPropertyValue('--clinic-primary')
      .trim()
    const submitBtn = document.querySelector<HTMLButtonElement>('button[type="submit"]')
    const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
    const aside = document.querySelector<HTMLElement>('aside')
    const main = document.querySelector<HTMLElement>('main')
    const logoImg = document.querySelector<HTMLImageElement>(`img[alt="${name} logo"]`)
    const logoBox = logoImg?.parentElement
    const asideRect = aside?.getBoundingClientRect()
    const mainRect = main?.getBoundingClientRect()
    const logoBoxRect = logoBox?.getBoundingClientRect()

    const isSplitScreen = Boolean(
      asideRect &&
        mainRect &&
        (window.innerWidth >= 1024
          ? asideRect.right <= mainRect.left + 2
          : asideRect.bottom <= mainRect.top + 2),
    )

    const logoCenterDelta =
      asideRect && logoBoxRect
        ? Math.abs(
            logoBoxRect.left + logoBoxRect.width / 2 - (asideRect.left + asideRect.width / 2),
          )
        : Number.POSITIVE_INFINITY

    return {
      hasClinicThemeOverride: Boolean(themedElement),
      hasWorkspaceScopeBleed: Boolean(workspaceScopeElement),
      rootPrimaryVar,
      bodyPrimaryVar,
      wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : '',
      submitBg: submitBtn ? getComputedStyle(submitBtn).backgroundColor : '',
      docScrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      isSplitScreen,
      logoLoaded: Boolean(logoImg && logoImg.complete && logoImg.naturalWidth > 0),
      logoBoxWidth: logoBoxRect ? Math.round(logoBoxRect.width) : 0,
      logoBoxHeight: logoBoxRect ? Math.round(logoBoxRect.height) : 0,
      logoCenteredInAside: logoCenterDelta <= 4,
    }
  }, clinicName)
}

test.describe('Zone 2 — Uniform Stitch Auth (/login, /patient/signup, /reset-password) & RA 10173 OTP Gate', () => {
  for (const viewport of VIEWPORTS) {
    test(`@prod-smoke renders uniform locked Stitch layout on /patient/signup, /login, and /reset-password across all 4 clinics in Light & Dark localStorage at ${viewport.label}`, async ({
      browser,
    }) => {
      const signupStylesByTheme: Record<
        (typeof WORKSPACE_THEMES)[number],
        { wrapperBgs: string[]; submitBgs: string[] }
      > = {
        light: { wrapperBgs: [], submitBgs: [] },
        dark: { wrapperBgs: [], submitBgs: [] },
      }
      const loginStylesByTheme: Record<
        (typeof WORKSPACE_THEMES)[number],
        { wrapperBgs: string[]; submitBgs: string[] }
      > = {
        light: { wrapperBgs: [], submitBgs: [] },
        dark: { wrapperBgs: [], submitBgs: [] },
      }
      const resetStylesByTheme: Record<
        (typeof WORKSPACE_THEMES)[number],
        { wrapperBgs: string[]; submitBgs: string[] }
      > = {
        light: { wrapperBgs: [], submitBgs: [] },
        dark: { wrapperBgs: [], submitBgs: [] },
      }

      for (const theme of WORKSPACE_THEMES) {
        for (const clinic of DEMO_CLINICS) {
          const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
          })

          try {
            await context.addInitScript((storedTheme) => {
              window.localStorage.setItem('ngititap_workspace_theme', storedTheme)
            }, theme)

            const page = await context.newPage()
            const guards = attachErrorGuards(page)
            const escapedClinicName = new RegExp(
              clinic.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
            )

            // 1) /patient/signup — Uniform Stitch Studio Ivory & Cobalt Light/Dark layout
            await page.goto(clinicUrl(clinic.slug, '/patient/signup'))

            await expect(
              page.getByRole('heading', { name: 'Create Patient Account' }),
            ).toBeVisible()
            await expect(
              page.getByRole('heading', {
                name: 'Your dental records, appointments, and post-care in one place.',
              }),
            ).toBeVisible()
            await expect(page.getByRole('img', { name: `${clinic.name} logo` })).toBeVisible()
            await expect(page.getByText('Unified Clinic Platform')).toBeVisible()
            await expect(page.getByText('NgitiTap Locked System Authentication')).toBeVisible()
            await expect(page.getByLabel('Verified clinic')).toBeVisible()
            await expect(page.getByText(clinic.name).first()).toBeVisible()
            await expect(page).toHaveTitle(escapedClinicName)

            const signupLayout = await inspectLockedZone2Layout(page, clinic.name)
            expect(signupLayout.hasClinicThemeOverride).toBe(false)
            expect(signupLayout.hasWorkspaceScopeBleed).toBe(false)
            expect(signupLayout.rootPrimaryVar).toBe('')
            expect(signupLayout.bodyPrimaryVar).toBe('')
            expect(signupLayout.wrapperBg).toBeTruthy()
            expect(signupLayout.submitBg).toBeTruthy()
            expect(signupLayout.docScrollWidth).toBeLessThanOrEqual(signupLayout.innerWidth)
            expect(signupLayout.isSplitScreen).toBe(true)
            expect(signupLayout.logoLoaded).toBe(true)
            expect(signupLayout.logoBoxWidth).toBeGreaterThanOrEqual(124)
            expect(signupLayout.logoBoxWidth).toBeLessThanOrEqual(132)
            expect(signupLayout.logoBoxHeight).toBeGreaterThanOrEqual(124)
            expect(signupLayout.logoBoxHeight).toBeLessThanOrEqual(132)
            expect(signupLayout.logoCenteredInAside).toBe(true)

            signupStylesByTheme[theme].wrapperBgs.push(signupLayout.wrapperBg)
            signupStylesByTheme[theme].submitBgs.push(signupLayout.submitBg)

            // 2) /login — Uniform Stitch Studio Ivory & Cobalt Light/Dark layout
            await page.goto(clinicUrl(clinic.slug, '/login'))

            await expect(
              page.getByRole('heading', { name: `Sign in to ${clinic.name}` }),
            ).toBeVisible()
            await expect(
              page.getByRole('heading', {
                name: 'Precision dental care, from chairside charting to patient follow-up.',
              }),
            ).toBeVisible()
            await expect(page.getByRole('img', { name: `${clinic.name} logo` })).toBeVisible()
            await expect(page.getByText('Unified Clinic Platform')).toBeVisible()
            await expect(page.getByText('NgitiTap Locked System Authentication')).toBeVisible()
            await expect(page.getByLabel('Verified clinic')).toBeVisible()
            await expect(page.getByText(clinic.name).first()).toBeVisible()
            await expect(page.getByRole('tablist')).toHaveCount(0)
            await expect(page).toHaveTitle(escapedClinicName)

            const loginLayout = await inspectLockedZone2Layout(page, clinic.name)
            expect(loginLayout.hasClinicThemeOverride).toBe(false)
            expect(loginLayout.hasWorkspaceScopeBleed).toBe(false)
            expect(loginLayout.rootPrimaryVar).toBe('')
            expect(loginLayout.bodyPrimaryVar).toBe('')
            expect(loginLayout.wrapperBg).toBeTruthy()
            expect(loginLayout.submitBg).toBeTruthy()
            expect(loginLayout.docScrollWidth).toBeLessThanOrEqual(loginLayout.innerWidth)
            expect(loginLayout.isSplitScreen).toBe(true)
            expect(loginLayout.logoLoaded).toBe(true)
            expect(loginLayout.logoBoxWidth).toBeGreaterThanOrEqual(124)
            expect(loginLayout.logoBoxWidth).toBeLessThanOrEqual(132)
            expect(loginLayout.logoBoxHeight).toBeGreaterThanOrEqual(124)
            expect(loginLayout.logoBoxHeight).toBeLessThanOrEqual(132)
            expect(loginLayout.logoCenteredInAside).toBe(true)

            loginStylesByTheme[theme].wrapperBgs.push(loginLayout.wrapperBg)
            loginStylesByTheme[theme].submitBgs.push(loginLayout.submitBg)

            // 3) /reset-password — Uniform Stitch Studio Ivory & Cobalt Light/Dark layout
            await page.goto(clinicUrl(clinic.slug, '/reset-password'))

            await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible()
            await expect(
              page.getByRole('heading', {
                name: 'Reset your password or complete first-time account setup.',
              }),
            ).toBeVisible()
            await expect(page.getByRole('img', { name: `${clinic.name} logo` })).toBeVisible()
            await expect(page.getByText('NgitiTap Locked System Authentication')).toBeVisible()
            await expect(page.getByLabel('Verified clinic')).toBeVisible()
            await expect(page.getByText(clinic.name).first()).toBeVisible()
            await expect(page).toHaveTitle(escapedClinicName)

            const resetLayout = await inspectLockedZone2Layout(page, clinic.name)
            expect(resetLayout.hasClinicThemeOverride).toBe(false)
            expect(resetLayout.hasWorkspaceScopeBleed).toBe(false)
            expect(resetLayout.rootPrimaryVar).toBe('')
            expect(resetLayout.bodyPrimaryVar).toBe('')
            expect(resetLayout.wrapperBg).toBeTruthy()
            expect(resetLayout.submitBg).toBeTruthy()
            expect(resetLayout.docScrollWidth).toBeLessThanOrEqual(resetLayout.innerWidth)
            expect(resetLayout.isSplitScreen).toBe(true)
            expect(resetLayout.logoLoaded).toBe(true)
            expect(resetLayout.logoBoxWidth).toBeGreaterThanOrEqual(124)
            expect(resetLayout.logoBoxWidth).toBeLessThanOrEqual(132)
            expect(resetLayout.logoBoxHeight).toBeGreaterThanOrEqual(124)
            expect(resetLayout.logoBoxHeight).toBeLessThanOrEqual(132)
            expect(resetLayout.logoCenteredInAside).toBe(true)

            resetStylesByTheme[theme].wrapperBgs.push(resetLayout.wrapperBg)
            resetStylesByTheme[theme].submitBgs.push(resetLayout.submitBg)

            guards.assertClean()
          } finally {
            await context.close()
          }
        }
      }

      // All 4 clinics render identical system styling within Light Mode and within Dark Mode
      for (const stylesByTheme of [signupStylesByTheme, loginStylesByTheme, resetStylesByTheme]) {
        for (const theme of WORKSPACE_THEMES) {
          expect(stylesByTheme[theme].wrapperBgs).toHaveLength(DEMO_CLINICS.length)
          expect(stylesByTheme[theme].submitBgs).toHaveLength(DEMO_CLINICS.length)
          expect(new Set(stylesByTheme[theme].wrapperBgs).size).toBe(1)
          expect(new Set(stylesByTheme[theme].submitBgs).size).toBe(1)
        }

        // Light Mode and Dark Mode render distinct system surfaces
        expect(stylesByTheme.light.wrapperBgs[0]).not.toBe(stylesByTheme.dark.wrapperBgs[0])
        expect(stylesByTheme.light.submitBgs[0]).not.toBe(stylesByTheme.dark.submitBgs[0])
      }
    })
  }

  test('@prod-smoke supports Stitch Login auto-route form controls, password toggle, Light/Dark toggle persistence, and Forgot password navigation to /reset-password', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
    })

    try {
      const page = await context.newPage()
      await page.goto(clinicUrl('smilecare', '/login'))

      await expect(
        page.getByRole('heading', { name: 'Sign in to SmileCare Dental Studio' }),
      ).toBeVisible()
      await expect(
        page.getByRole('img', { name: 'SmileCare Dental Studio logo' }),
      ).toBeVisible()
      await expect(page.getByText('Licensed Dentists')).toBeVisible()
      await expect(page.getByText('5-Surface Charting')).toBeVisible()
      await expect(page.getByText('SC / PWD Ready')).toBeVisible()

      // Unified auto-routing login form (no role tabs)
      await expect(page.getByRole('tablist')).toHaveCount(0)
      await expect(page.getByLabel('Email, Patient ID, or Mobile Number')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Sign In' })).toBeVisible()

      // Password visibility toggle
      const passwordInput = page.locator('#login_password')
      await expect(passwordInput).toHaveAttribute('type', 'password')
      await page.getByRole('button', { name: 'Toggle password visibility' }).click()
      await expect(passwordInput).toHaveAttribute('type', 'text')
      await page.getByRole('button', { name: 'Toggle password visibility' }).click()
      await expect(passwordInput).toHaveAttribute('type', 'password')

      // Keep me signed in checkbox
      const keepSignedInCheckbox = page.getByLabel('Keep me signed in on this device')
      await expect(keepSignedInCheckbox).toBeChecked()
      await keepSignedInCheckbox.uncheck()
      await expect(keepSignedInCheckbox).not.toBeChecked()

      // Light -> Dark toggle persists to localStorage
      await page.getByRole('button', { name: 'Switch to dark mode' }).click()
      await expect(page.locator('[data-login-theme="dark"]')).toBeVisible()
      const storedTheme = await page.evaluate(() =>
        window.localStorage.getItem('ngititap_workspace_theme'),
      )
      expect(storedTheme).toBe('dark')

      // Forgot password navigates cleanly to /reset-password preserving tenant context
      await page.getByRole('button', { name: 'Forgot password?' }).click()
      await expect(page).toHaveURL(clinicPathRegex('smilecare', '/reset-password'))
      await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible()
      await expect(page.locator('[data-reset-theme="dark"]')).toBeVisible()
      await expect(page.getByText('SmileCare Dental Studio').first()).toBeVisible()

      // Empty submit on /reset-password shows client validation error
      await page.getByRole('button', { name: 'Send Verification Code' }).click()
      await expect(page.getByRole('alert')).toContainText(
        'Please enter your clinic email, Patient ID, or mobile number.',
      )

      // Read-only client-side RA 10173 consent validation on /patient/signup (no network mutation)
      await page.goto(clinicUrl('smilecare', '/patient/signup'))
      await expect(page.getByRole('heading', { name: 'Create Patient Account' })).toBeVisible()
      await expect(page.locator('#ra_10173_privacy_consent')).not.toBeChecked()
      await page.getByRole('button', { name: 'Send 6-Digit SMS OTP' }).click()
      await expect(page.locator('#consent_error')).toContainText(
        'You must agree to the Philippine Data Privacy Act (RA 10173) notice to continue.',
      )
      await expect(page).toHaveURL(clinicPathRegex('smilecare', '/patient/signup'))

      await assertNoHorizontalOverflow(page)
    } finally {
      await context.close()
    }
  })

  test('@prod-smoke displays clear non-leaking error UX on /login for invalid credentials and stays on /login', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
    })

    try {
      const page = await context.newPage()
      await page.goto(clinicUrl('smilecare', '/login'))
      await expect(
        page.getByRole('heading', { name: 'Sign in to SmileCare Dental Studio' }),
      ).toBeVisible()
      await expect(page.getByText('SmileCare Dental Studio').first()).toBeVisible()

      // Empty submit triggers client-side required check
      await page.getByRole('button', { name: 'Sign In' }).click()
      const emptyAlert = page.getByRole('alert')
      await expect(emptyAlert).toBeVisible()
      await expect(emptyAlert).toContainText(
        'Please enter both your email address and password.',
      )
      await expect(page).toHaveURL(clinicPathRegex('smilecare', '/login'))

      // Invalid credentials submit displays server error without leaking internals
      await page.fill('#login_email', 'invalid.nonexistent@example.test')
      await page.fill('#login_password', 'WrongPassword999!')
      await page.getByRole('button', { name: 'Sign In' }).click()

      const authAlert = page.getByRole('alert')
      await expect(authAlert).toBeVisible()
      const alertText = (await authAlert.textContent())?.trim() ?? ''
      expect(alertText.length).toBeGreaterThan(5)
      expect(alertText).not.toMatch(/SQLSTATE|Stack trace|Exception|vendor\//i)
      await expect(page).toHaveURL(clinicPathRegex('smilecare', '/login'))

      await assertNoHorizontalOverflow(page)
    } finally {
      await context.close()
    }
  })

  test('@prod-smoke redirects unauthenticated /app navigation back to /login preserving clinic context', async ({
    browser,
  }) => {
    const redirectChecks = [
      { slug: 'brighttooth', name: 'BrightTooth Family & Braces', targetPath: '/app' },
      { slug: 'lumina', name: 'Lumina Aesthetic & Cosmetic Dentistry', targetPath: '/app/patients' },
    ] as const

    for (const check of redirectChecks) {
      const context = await browser.newContext({
        viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
      })

      try {
        const page = await context.newPage()
        await page.goto(clinicUrl(check.slug, check.targetPath))

        await expect(page).toHaveURL(clinicPathRegex(check.slug, '/login'))
        await expect(
          page.getByRole('heading', { name: `Sign in to ${check.name}` }),
        ).toBeVisible()
        await expect(page.getByText('NgitiTap Locked System Authentication')).toBeVisible()
        await expect(page.getByText(check.name).first()).toBeVisible()
        await assertNoHorizontalOverflow(page)
      } finally {
        await context.close()
      }
    }
  })

  test('@mutating rejects unchecked RA 10173 consent, completes 2-step SMS OTP patient registration, and supports /reset-password flow', async ({
    page,
  }) => {
    skipIfReadonly()

    const uniqueSuffix = `${Date.now()}${Math.floor(Math.random() * 1000)
      .toString()
      .padStart(3, '0')}`
    // Philippine E.164 format: +639XXXXXXXXX (+63917 + 7 digits = 13 chars)
    const uniqueMobileDigits = uniqueSuffix.slice(-7)
    const email = `e2e.patient.${uniqueSuffix}@example.test`
    const phone = `+63917${uniqueMobileDigits}`

    await page.goto(clinicUrl('smilecare', '/patient/signup'))
    await expect(page.getByText('SmileCare Dental Studio').first()).toBeVisible()

    await page.fill('#first_name', 'Andrea')
    await page.fill('#last_name', `Cruz${uniqueSuffix.slice(-4)}`)
    await page.fill('#phone', phone)
    await page.fill('#email', email)
    await page.fill('#birthdate', '1994-06-20')
    await page.fill('#password', 'Password123!')

    // Leave RA 10173 privacy consent unchecked and attempt Step 1 submit
    const consentCheckbox = page.locator('#ra_10173_privacy_consent')
    await expect(consentCheckbox).not.toBeChecked()
    await page.getByRole('button', { name: 'Send 6-Digit SMS OTP' }).click()

    await expect(page.locator('#consent_error')).toContainText(
      'You must agree to the Philippine Data Privacy Act (RA 10173) notice to continue.',
    )
    await expect(page).toHaveURL(clinicPathRegex('smilecare', '/patient/signup'))

    // Accept RA 10173 privacy consent and request 6-digit SMS OTP
    await consentCheckbox.check()
    await expect(consentCheckbox).toBeChecked()
    await page.getByRole('button', { name: 'Send 6-Digit SMS OTP' }).click()

    // Step 2: OTP verification screen
    await expect(page.getByText('Step 2 of 2')).toBeVisible()
    await expect(page.getByTestId('otp-target-mobile')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Change' })).toBeVisible()

    const devOtpHint = page.getByTestId('dev-otp-hint')
    await expect(devOtpHint).toBeVisible()
    const otpCodeMatch = (await devOtpHint.textContent())?.match(/\b(\d{6})\b/)
    expect(otpCodeMatch?.[1]).toBeTruthy()
    const otpCode = otpCodeMatch![1]

    for (let i = 0; i < 6; i += 1) {
      await page.fill(`#otp-${i + 1}`, otpCode[i])
    }

    await page.getByRole('button', { name: 'Verify & Open Patient App' }).click()

    await expect(page).toHaveURL(clinicPathRegex('smilecare', '/app'))
    await expect(page.locator('header')).toContainText('SmileCare Dental Studio')
    await expect(page.locator('header')).toContainText(email)
    await expect(page.getByText('RA 10173 Consent (ra10173-v1.0) recorded')).toBeVisible()

    // Now verify /reset-password 2-step flow using this newly created patient account
    await page.goto(clinicUrl('smilecare', '/reset-password'))
    await expect(page.getByRole('heading', { name: 'Reset Password' })).toBeVisible()

    await page.fill('#reset_identifier', email)
    await page.getByRole('button', { name: 'Send Verification Code' }).click()

    await expect(page.getByText('Step 2 of 2')).toBeVisible()
    const devResetHint = page.getByTestId('dev-reset-code-hint')
    await expect(devResetHint).toBeVisible()
    const resetCodeMatch = (await devResetHint.textContent())?.match(/\b(\d{6})\b/)
    expect(resetCodeMatch?.[1]).toBeTruthy()

    await page.fill('#reset_code', resetCodeMatch![1])
    await page.fill('#reset_password', 'NewPassword456!')
    await page.fill('#reset_password_confirm', 'NewPassword456!')
    await page.getByRole('button', { name: 'Update Password & Sign In' }).click()

    await expect(page).toHaveURL(clinicPathRegex('smilecare', '/app'))
    await expect(page.locator('header')).toContainText(email)
  })
})
