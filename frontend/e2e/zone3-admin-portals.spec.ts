import { type Page, expect, test } from '@playwright/test'

const DESKTOP_VIEWPORT = { width: 1280, height: 1024 } as const
const MOBILE_VIEWPORT = { width: 390, height: 844 } as const

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }))

  expect(overflow.docScrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
  expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
}

async function loginToClinic(page: Page, clinicSlug: string, email: string, password: string) {
  await page.goto(`/login?clinic=${clinicSlug}`)
  await expect(page.getByRole('heading', { name: 'Sign in to NgitiTap' })).toBeVisible()
  await page.fill('#login_email', email)
  await page.fill('#login_password', password)
  await page.getByRole('button', { name: 'Sign In' }).click()
  await expect(page).toHaveURL(/\/app/)
}

test.describe('Zone 3 — Stitch Admin Studio, Dentist Portal, 6-Tab Patient App & Theme Isolation', () => {
  test('Admin Studio (1280×1024): Operations Overview, Dark Mode persistence, horizontal pill modules, and Dentist Portal switcher', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      await loginToClinic(page, 'smilecare', 'admin@smilecare.com', 'password')

      // 1. Lands on Operations Overview with warm Studio Ivory `.hc-workspace-scope` & live seeded KPIs
      const workspaceScope = page.locator('.hc-workspace-scope')
      await expect(workspaceScope).toBeVisible()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')
      await expect(page.locator('header')).toContainText('SmileCare Dental Studio')
      await expect(page.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()
      await expect(page.getByText('Live Studio Operations')).toBeVisible()

      const kpiSection = page.getByRole('region', { name: 'Key Performance Indicators' })
      await expect(kpiSection).toBeVisible()
      await expect(kpiSection).toContainText("Today's Visits & Queue")
      await expect(kpiSection).toContainText('Month Collections')
      await expect(kpiSection).toContainText('Active Patients')
      await expect(kpiSection).toContainText('Operational Alerts')
      await assertNoHorizontalOverflow(page)

      const lightScopeBg = await workspaceScope.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      )

      // 2. Toggle Dark Mode via header theme button -> persists across page.reload() -> toggle back to light
      const darkModeBtn = page.getByRole('button', { name: 'Switch to dark mode' })
      await expect(darkModeBtn).toBeVisible()
      await darkModeBtn.click()

      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'dark')
      await expect(page.getByRole('button', { name: 'Switch to light mode' })).toHaveAttribute(
        'aria-pressed',
        'true',
      )

      const darkScopeBg = await workspaceScope.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      )
      expect(darkScopeBg).not.toBe(lightScopeBg)

      const storedTheme = await page.evaluate(() =>
        window.localStorage.getItem('ngititap_workspace_theme'),
      )
      expect(storedTheme).toBe('dark')

      // Reload and confirm dark mode persists cleanly
      await page.reload()
      await expect(workspaceScope).toBeVisible()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'dark')
      await expect(page.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()

      // Toggle back to light mode
      await page.getByRole('button', { name: 'Switch to light mode' }).click()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')

      // 3. Navigate horizontal pill modules
      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })

      // 3a. Inventory & Lab Tracking (seeded low-stock item + Dental Lab Cases tab)
      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()
      await expect(
        page.getByRole('heading', { name: 'Inventory & Lab Tracking' }),
      ).toBeVisible()
      await expect(
        page.getByText('3M Filtek Z350 XT Composite Syringe (Shade A2)').first(),
      ).toBeVisible()
      await expect(page.getByText('Low Stock', { exact: true }).first()).toBeVisible()

      const labCasesTab = page.getByRole('tab', { name: /Dental Lab Cases/ })
      await labCasesTab.click()
      await expect(labCasesTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText('Precision Dental Lab Makati').first()).toBeVisible()
      await expect(page.getByText('Zirconia Crown').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 3b. Reports & Commissions (financial summary KPIs & owner commissions table)
      await moduleNav.getByRole('button', { name: 'Reports & Commissions' }).click()
      await expect(page.getByRole('heading', { name: 'Reports & Commissions' })).toBeVisible()
      const financialKpis = page.getByRole('region', { name: 'Financial Summary KPIs' })
      await expect(financialKpis).toBeVisible()
      await expect(financialKpis).toContainText('Gross Billed')
      await expect(financialKpis).toContainText('Total Collected')
      await expect(
        page.getByRole('heading', { name: 'Per-Practitioner Commission Payouts' }),
      ).toBeVisible()
      await expect(page.getByText('Dr. Marco Alvarez, DMD').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 3c. Digital Consent & Intake (signed RA 10173 consent row)
      await moduleNav.getByRole('button', { name: 'Digital Consent & Intake' }).click()
      await expect(
        page.getByRole('heading', { name: 'Digital Consent & Intake' }),
      ).toBeVisible()
      await expect(
        page.getByRole('heading', { name: 'Digital Consent Registry & Chairside Intake' }),
      ).toBeVisible()
      await expect(page.getByText('Clarissa Mendoza').first()).toBeVisible()
      await expect(page.getByText('ra10173-v1.0').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 3d. Dentists & Roster (Dr. Marco Alvarez / PRC-0068241)
      await moduleNav.getByRole('button', { name: 'Dentists & Roster' }).click()
      await expect(page.getByRole('heading', { name: 'Dentists & Roster' })).toBeVisible()
      await expect(page.getByText('Dr. Marco Alvarez, DMD').first()).toBeVisible()
      await expect(page.getByText('PRC-0068241').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 4. Switch into Dentist Portal mode via header portal switcher
      const portalSwitcher = page.getByRole('group', { name: 'Workspace portal mode' })
      const dentistPortalBtn = portalSwitcher.getByRole('button', { name: 'Dentist Portal' })
      await dentistPortalBtn.click()
      await expect(dentistPortalBtn).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText('Dentist Chairside Portal')).toBeVisible()
      await expect(
        page.getByRole('navigation', { name: 'Dentist portal navigation' }),
      ).toBeVisible()
      await assertNoHorizontalOverflow(page)
    } finally {
      await context.close()
    }
  })

  for (const viewportConfig of [
    { label: 'Desktop (1280×1024)', viewport: DESKTOP_VIEWPORT, isMobile: false },
    { label: 'Mobile (390×844)', viewport: MOBILE_VIEWPORT, isMobile: true },
  ] as const) {
    test(`Dentist Portal at ${viewportConfig.label}: lands in My Dashboard and navigates all 5 clinical tabs with zero overflow`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ viewport: viewportConfig.viewport })

      try {
        const page = await context.newPage()
        await loginToClinic(page, 'smilecare', 'dentist@smilecare.com', 'password')

        // Lands directly in Dentist Portal (My Dashboard)
        await expect(page.locator('.hc-workspace-scope')).toBeVisible()
        await expect(page.getByText('Dentist Chairside Portal')).toBeVisible()
        await expect(
          page.getByRole('heading', { name: /Good day, Dr\. Marco Alvarez/ }),
        ).toBeVisible()
        await assertNoHorizontalOverflow(page)

        const nav = viewportConfig.isMobile
          ? page.getByRole('navigation', { name: 'Dentist mobile navigation' })
          : page.getByRole('navigation', { name: 'Dentist portal navigation' })
        await expect(nav).toBeVisible()

        // 1. My Schedule
        await nav
          .getByRole('button', { name: viewportConfig.isMobile ? 'Schedule' : 'My Schedule' })
          .click()
        await expect(page.getByRole('heading', { name: 'My Chair Schedule' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 2. My Patients & History
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Patients' : 'My Patients & History',
          })
          .click()
        await expect(page.getByRole('heading', { name: 'My Patients & History' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 3. Chairside Odontogram
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Chart' : 'Chairside Odontogram',
          })
          .click()
        await expect(page.getByRole('heading', { name: 'Chairside Odontogram' })).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 4. My Reports & Commission
        await nav
          .getByRole('button', {
            name: viewportConfig.isMobile ? 'Pay' : 'My Reports & Commission',
          })
          .click()
        await expect(
          page.getByRole('heading', { name: 'My Reports & Commission' }),
        ).toBeVisible()
        await expect(page.getByText('PRC-0068241').first()).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // 5. Return to My Dashboard
        await nav
          .getByRole('button', { name: viewportConfig.isMobile ? 'Dashboard' : 'My Dashboard' })
          .click()
        await expect(
          page.getByRole('heading', { name: /Good day, Dr\. Marco Alvarez/ }),
        ).toBeVisible()
        await assertNoHorizontalOverflow(page)
      } finally {
        await context.close()
      }
    })
  }

  test('Patient Mobile App (390×844): persistent red AllergyAlertBanner, all 6 bottom-bar tabs, Dark Mode, and zero private SOAP leak', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: MOBILE_VIEWPORT })

    try {
      const page = await context.newPage()
      await loginToClinic(page, 'smilecare', 'patient@smilecare.com', 'password')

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

      const mobileNav = page.getByRole('navigation', { name: 'Patient Portal Mobile Navigation' })
      await expect(mobileNav).toBeVisible()

      // Tab 1: Home (default active)
      await expect(page.getByRole('heading', { name: 'Good day, Clarissa' })).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // Tab 2: Care (Treatment History & Care) — verify zero private SOAP note leak in API & DOM
      const treatmentsResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patient/me/treatments') && res.request().method() === 'GET',
      )
      await mobileNav.getByRole('button', { name: 'Care', exact: true }).click()
      const treatmentsResponse = await treatmentsResponsePromise
      expect(treatmentsResponse.status()).toBe(200)
      const treatmentsPayload = (await treatmentsResponse.json()) as Record<string, unknown>
      expect(treatmentsPayload).not.toHaveProperty('clinical_notes')
      expect(treatmentsPayload).not.toHaveProperty('soap_notes')

      await expect(page.getByRole('heading', { name: 'Phased Treatment Plans' })).toBeVisible()
      await expect(page.getByRole('heading', { name: 'Odontogram Tooth History' })).toBeVisible()
      await expect(allergyAlert).toBeVisible()

      const careMainText = (await page.locator('main').innerText()).toLowerCase()
      expect(careMainText).not.toContain('soap note')
      expect(careMainText).not.toContain('private soap')
      expect(careMainText).not.toContain('clinical_notes')
      await assertNoHorizontalOverflow(page)

      // Tab 3: X-Rays
      await mobileNav.getByRole('button', { name: 'X-Rays', exact: true }).click()
      await expect(page.getByText('Private Clinical Media · 5-Minute Signed Links')).toBeVisible()
      await expect(allergyAlert).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // Tab 4: Book
      await mobileNav.getByRole('button', { name: 'Book', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Book a Dental Visit' })).toBeVisible()
      await expect(allergyAlert).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // Tab 5: Profile
      await mobileNav.getByRole('button', { name: 'Profile', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Edit My Profile' })).toBeVisible()
      await expect(allergyAlert).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // Tab 6: Consent
      await mobileNav.getByRole('button', { name: 'Consent', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Signed Consent History' })).toBeVisible()
      await expect(allergyAlert).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // Return to Home and toggle Dark Mode cleanly on mobile
      await mobileNav.getByRole('button', { name: 'Home', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Good day, Clarissa' })).toBeVisible()

      await page.getByRole('button', { name: 'Switch to dark mode' }).click()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'dark')
      await expect(allergyAlert).toBeVisible()
      await assertNoHorizontalOverflow(page)

      await page.getByRole('button', { name: 'Switch to light mode' }).click()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')
    } finally {
      await context.close()
    }
  })

  test('Zone 2 Lock under Dark Mode: /login?clinic=smilecare ignores dark workspace theme and stays locked in uniform light slate styling', async ({
    browser,
  }) => {
    const lightContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const darkContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      // Baseline: /login in default light localStorage state
      const lightPage = await lightContext.newPage()
      await lightPage.goto('/login?clinic=smilecare')
      await expect(lightPage.getByRole('heading', { name: 'Sign in to NgitiTap' })).toBeVisible()

      const baselineWrapperBg = await lightPage.evaluate(() => {
        const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
        return wrapper ? getComputedStyle(wrapper).backgroundColor : ''
      })

      // Target: /login with localStorage.ngititap_workspace_theme = 'dark'
      await darkContext.addInitScript(() => {
        window.localStorage.setItem('ngititap_workspace_theme', 'dark')
      })

      const darkPage = await darkContext.newPage()
      await darkPage.goto('/login?clinic=smilecare')
      await expect(darkPage.getByRole('heading', { name: 'Sign in to NgitiTap' })).toBeVisible()
      await expect(darkPage.getByText('NgitiTap Locked System Authentication')).toBeVisible()
      await expect(darkPage.getByText('SmileCare Dental Studio').first()).toBeVisible()

      const inspection = await darkPage.evaluate(() => {
        const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
        return {
          storedTheme: window.localStorage.getItem('ngititap_workspace_theme'),
          hasWorkspaceScope: Boolean(document.querySelector('.hc-workspace-scope')),
          hasWorkspaceThemeAttr: Boolean(document.querySelector('[data-workspace-theme]')),
          wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : '',
          wrapperClasses: wrapper?.className ?? '',
        }
      })

      expect(inspection.storedTheme).toBe('dark')
      expect(inspection.hasWorkspaceScope).toBe(false)
      expect(inspection.hasWorkspaceThemeAttr).toBe(false)
      expect(inspection.wrapperBg).toBe(baselineWrapperBg)
      expect(inspection.wrapperClasses).toContain('bg-slate-100')
      expect(inspection.wrapperClasses).toContain('text-slate-900')
      await assertNoHorizontalOverflow(darkPage)
    } finally {
      await lightContext.close()
      await darkContext.close()
    }
  })
})
