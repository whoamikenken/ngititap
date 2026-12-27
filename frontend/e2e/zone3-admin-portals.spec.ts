import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
} from './helpers/auth'
import { clinicUrl } from './helpers/tenantUrl'

test.describe('Zone 3 — Admin Studio Overview, 256px Sidebar, Dark Mode & Zone 2 Uniformity', () => {
  test('Admin Studio (1280×1024): Persistent 256px sidebar, Operations Overview Bento, Dark Mode persistence, new Stitch sub-modules, and no Dentist Portal switcher for owner @prod-smoke', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      // 1. Lands on Operations Overview with Studio Ivory `.hc-workspace-scope`, persistent 256px sidebar & live seeded KPIs
      const workspaceScope = page.locator('.hc-workspace-scope')
      await expect(workspaceScope).toBeVisible()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')

      const sidebar = page.getByLabel('Clinic Workspace Sidebar')
      await expect(sidebar).toBeVisible()
      await expect(sidebar).toContainText('SmileCare Dental Studio')
      const sidebarBox = await sidebar.boundingBox()
      expect(sidebarBox?.width).toBeGreaterThanOrEqual(248)
      expect(sidebarBox?.width).toBeLessThanOrEqual(264)

      // Verify live numeric count badges inside the 256px sidebar navigation
      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      const patientsNavBtn = moduleNav.getByRole('button', { name: 'Patients & Charts' })
      await expect(patientsNavBtn).toHaveAttribute('title', /Patients & Charts \(\d/)
      await expect(patientsNavBtn.locator('.hc-font-mono')).toBeVisible()

      // Verify top <main> header controls (Search, Open Landing Builder, + New Appointment, NotificationsBell)
      const mainHeader = page.locator('main header')
      await expect(mainHeader.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()
      await expect(mainHeader.getByPlaceholder('Search patient or chart #')).toBeVisible()
      await expect(mainHeader.getByRole('button', { name: 'Open Landing Builder' })).toBeVisible()
      await expect(mainHeader.getByRole('button', { name: 'New Appointment' })).toBeVisible()

      const notificationsBtn = mainHeader.getByRole('button', { name: 'Notifications' })
      await expect(notificationsBtn).toBeVisible()
      await notificationsBtn.click()
      const notificationsPopover = page.getByRole('dialog', { name: 'Notifications' })
      await expect(notificationsPopover).toBeVisible()
      await expect(notificationsPopover).toContainText('Your Notifications')
      await notificationsPopover.getByRole('button', { name: 'Close notifications' }).click()
      await expect(notificationsPopover).toBeHidden()

      const kpiSection = page.getByRole('region', { name: 'Key Performance Indicators' })
      await expect(kpiSection).toBeVisible()
      await expect(kpiSection).toContainText("Today's Visits & Queue")
      await expect(kpiSection).toContainText('Month Collections')
      await expect(kpiSection).toContainText('Active Patients')
      await expect(kpiSection).toContainText('Operational Alerts')

      // Operations Overview Patient Flow Board (3 stages) + 4 compact cross-module summary cards
      const flowBoard = page.getByRole('region', { name: 'Patient Flow Board' })
      await expect(flowBoard).toBeVisible()
      await expect(flowBoard).toContainText('Waiting / Checked-In')
      await expect(flowBoard).toContainText('In Chair')
      await expect(flowBoard).toContainText('Completed / Ready for Billing')

      await expect(page.locator('#billing')).toBeVisible()
      await expect(
        page.locator('#billing').getByRole('heading', { name: 'Billing Ledger & SC/PWD Math' }),
      ).toBeVisible()
      await expect(page.locator('#odontogram')).toBeVisible()
      await expect(
        page.locator('#odontogram').getByRole('heading', { name: '5-Surface FDI Odontogram' }),
      ).toBeVisible()
      await expect(page.locator('#treatment-plans')).toBeVisible()
      await expect(
        page.locator('#treatment-plans').getByRole('heading', { name: 'Treatment Plans' }),
      ).toBeVisible()
      await expect(page.locator('#reminders')).toBeVisible()
      await expect(
        page.locator('#reminders').getByRole('heading', { name: 'Reminders & Recall' }),
      ).toBeVisible()

      await expect(page.getByRole('heading', { name: 'Operational Alerts Panel' })).toBeVisible()
      await expect(
        page.getByRole('heading', { name: 'Recent Immutable Audit Activity' }),
      ).toBeVisible()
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

      // 3. Navigate sidebar modules

      // 3a. Schedule & Queue — verify allergy alert badges on walk-in queue / appointment cards where present
      await moduleNav.getByRole('button', { name: 'Schedule & Queue' }).click()
      await expect(page.getByRole('heading', { name: 'Schedule & Queue' })).toBeVisible()
      await expect(page.getByText('Clarissa Mendoza').first()).toBeVisible({ timeout: 10_000 })
      const allergyBadges = page
        .getByRole('status')
        .filter({ hasText: /Allergy:/i })
      if ((await allergyBadges.count()) > 0) {
        await expect(allergyBadges.first()).toBeVisible()
        await expect(allergyBadges.first()).toContainText(/Penicillin|Latex/i)
      }
      await assertNoHorizontalOverflow(page)

      // 3b. Inventory & Lab Tracking (seeded low-stock item + Dental Lab Cases tab)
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

      const sterilizationTab = page.getByRole('tab', { name: /Autoclave Sterilization/i })
      await sterilizationTab.click()
      await expect(sterilizationTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('button', { name: /Log Autoclave Cycle/i })).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 3c. Reports & Commissions (financial summary KPIs, BIR OR Summary & HMO Claims)
      await moduleNav.getByRole('button', { name: 'Reports & Commissions' }).click()
      await expect(page.getByRole('heading', { name: 'Reports & Commissions' })).toBeVisible()
      const financialKpis = page.getByRole('region', { name: 'Financial Summary KPIs' })
      await expect(financialKpis).toBeVisible()
      await expect(financialKpis).toContainText('Gross Billed')
      await expect(financialKpis).toContainText('Total Collected')
      await expect(page.getByRole('button', { name: /View BIR OR Summary/i })).toBeVisible()
      await expect(
        page.getByRole('heading', { name: 'Per-Practitioner Commission Payouts' }),
      ).toBeVisible()
      await expect(page.getByText('Dr. Marco Alvarez, DMD').first()).toBeVisible()

      const hmoTab = page.getByRole('tab', { name: /HMO & Insurance Claims/i })
      await hmoTab.click()
      await expect(hmoTab).toHaveAttribute('aria-selected', 'true')
      await assertNoHorizontalOverflow(page)

      // 3d. Digital Consent & Intake (signed RA 10173 consent row)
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

      // 3e. Dentists & Roster (Dr. Marco Alvarez / PRC-0068241)
      await moduleNav.getByRole('button', { name: 'Dentists & Roster' }).click()
      await expect(page.getByRole('heading', { name: 'Dentists & Roster' })).toBeVisible()
      await expect(page.getByText('Dr. Marco Alvarez, DMD').first()).toBeVisible()
      await expect(page.getByText('PRC-0068241').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 4. Owner stays strictly in Admin Studio — Dentist Portal is only available on dentist accounts
      await expect(page.getByRole('group', { name: 'Workspace portal mode' })).toHaveCount(0)
      await expect(page.getByRole('button', { name: 'Dentist Portal' })).toHaveCount(0)
      await assertNoHorizontalOverflow(page)

      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('Zone 2 Uniformity under Dark Mode: Stitch /login honors Light & Dark theme uniformly with zero clinic branding or .hc-workspace-scope bleed @prod-smoke', async ({
    browser,
  }) => {
    const lightContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const darkContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const loginUrl = clinicUrl('smilecare', '/login')

      // Baseline: /login in default light localStorage state
      const lightPage = await lightContext.newPage()
      const lightGuards = attachErrorGuards(lightPage)
      await lightPage.goto(loginUrl)
      await expect(
        lightPage.getByRole('heading', { name: /Sign in to SmileCare Dental Studio/i }),
      ).toBeVisible()

      const baselineWrapperBg = await lightPage.evaluate(() => {
        const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
        return wrapper ? getComputedStyle(wrapper).backgroundColor : ''
      })

      // Target: /login with localStorage.ngititap_workspace_theme = 'dark'
      await darkContext.addInitScript(() => {
        window.localStorage.setItem('ngititap_workspace_theme', 'dark')
      })

      const darkPage = await darkContext.newPage()
      const darkGuards = attachErrorGuards(darkPage)
      await darkPage.goto(loginUrl)
      await expect(
        darkPage.getByRole('heading', { name: /Sign in to SmileCare Dental Studio/i }),
      ).toBeVisible()
      await expect(darkPage.getByText('NgitiTap Locked System Authentication')).toBeVisible()
      await expect(darkPage.getByText('SmileCare Dental Studio').first()).toBeVisible()

      const inspection = await darkPage.evaluate(() => {
        const wrapper = document.querySelector<HTMLElement>('.min-h-screen')
        return {
          storedTheme: window.localStorage.getItem('ngititap_workspace_theme'),
          hasWorkspaceScope: Boolean(document.querySelector('.hc-workspace-scope')),
          hasWorkspaceThemeAttr: Boolean(document.querySelector('[data-workspace-theme]')),
          hasClinicPrimary: Boolean(document.querySelector('[style*="--clinic-primary"]')),
          wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : '',
        }
      })

      expect(inspection.storedTheme).toBe('dark')
      expect(inspection.hasWorkspaceScope).toBe(false)
      expect(inspection.hasWorkspaceThemeAttr).toBe(false)
      expect(inspection.hasClinicPrimary).toBe(false)
      expect(inspection.wrapperBg).toBeTruthy()
      expect(inspection.wrapperBg).not.toBe(baselineWrapperBg)
      await assertNoHorizontalOverflow(darkPage)

      lightGuards.assertClean()
      darkGuards.assertClean()
    } finally {
      await lightContext.close()
      await darkContext.close()
    }
  })
})
