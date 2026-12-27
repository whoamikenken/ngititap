import { type Page, expect, test } from '@playwright/test'

interface DemoClinicSpec {
  slug: string
  name: string
  template: string
  primary: string
  accent: string
  fontClass: string
}

const DEMO_CLINICS: readonly DemoClinicSpec[] = [
  {
    slug: 'smilecare',
    name: 'SmileCare Dental Studio',
    template: 'family_general',
    primary: '#005454',
    accent: '#14B8A6',
    fontClass: 'font-clinic-alata-instrument',
  },
  {
    slug: 'brighttooth',
    name: 'BrightTooth Family & Braces',
    template: 'orthodontics_implants',
    primary: '#4338CA',
    accent: '#F59E0B',
    fontClass: 'font-clinic-alata-instrument',
  },
  {
    slug: 'lumina',
    name: 'Lumina Aesthetic & Cosmetic Dentistry',
    template: 'cosmetic_aesthetic',
    primary: '#1E293B',
    accent: '#C2854C',
    fontClass: 'font-clinic-alata-instrument',
  },
  {
    slug: 'littlesmiles',
    name: 'LittleSmiles Pediatric Dental Clinic',
    template: 'pediatric_care',
    primary: '#0F6E6E',
    accent: '#D97757',
    fontClass: 'font-clinic-alata-instrument',
  },
] as const

const VIEWPORTS = [
  { label: 'Desktop (1280×800)', width: 1280, height: 800 },
  { label: 'Mobile (390×844)', width: 390, height: 844 },
] as const

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }))

  expect(overflow.docScrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
  expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
}

test.describe('Zone 1 — Multi-Tenant Public Clinic Branding (All 4 Demo Clinics)', () => {
  for (const viewport of VIEWPORTS) {
    test.describe(viewport.label, () => {
      test('renders distinct Stitch template, theme tokens, hero copy, and zero horizontal overflow across all 4 demo clinics', async ({
        browser,
      }) => {
        const heroes: string[] = []
        const primaries: string[] = []
        const templates: string[] = []

        for (const clinic of DEMO_CLINICS) {
          const context = await browser.newContext({
            viewport: { width: viewport.width, height: viewport.height },
          })

          try {
            const page = await context.newPage()
            await page.goto(`/?clinic=${clinic.slug}`)

            const templateRoot = page.locator(`[data-landing-template="${clinic.template}"]`)
            await expect(templateRoot).toBeVisible()

            const h1 = page.getByRole('heading', { level: 1 })
            await expect(h1).toBeVisible()
            const heroCopy = (await h1.textContent())?.trim() ?? ''
            expect(heroCopy).toBeTruthy()
            await expect(page.getByRole('banner')).toContainText(clinic.name)

            const theme = await page.evaluate(() => {
              const root = document.querySelector<HTMLElement>('[style*="--clinic-primary"]')
              return {
                primary: root?.style.getPropertyValue('--clinic-primary').trim() ?? '',
                accent: root?.style.getPropertyValue('--clinic-accent').trim() ?? '',
                classes: root?.className ?? '',
              }
            })

            expect(theme.primary).toBe(clinic.primary)
            expect(theme.accent).toBe(clinic.accent)
            expect(theme.classes).toContain(clinic.fontClass)

            await assertNoHorizontalOverflow(page)

            heroes.push(heroCopy)
            primaries.push(theme.primary)
            templates.push(clinic.template)
          } finally {
            await context.close()
          }
        }

        // All 4 clinics must render distinct hero copy, primary color, and Stitch template
        expect(new Set(heroes).size).toBe(DEMO_CLINICS.length)
        expect(new Set(primaries).size).toBe(DEMO_CLINICS.length)
        expect(new Set(templates).size).toBe(DEMO_CLINICS.length)
      })

      test('brighttooth plan category filters update visible treatment plans cleanly', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()
          await page.goto('/?clinic=brighttooth')
          await expect(
            page.locator('[data-landing-template="orthodontics_implants"]'),
          ).toBeVisible()

          const filterGroup = page.getByRole('group', {
            name: 'Filter treatment plans by category',
          })
          const allPlansBtn = filterGroup.getByRole('button', { name: 'All Plans' })
          const orthoBtn = filterGroup.getByRole('button', { name: 'Orthodontics' })
          const implantsBtn = filterGroup.getByRole('button', { name: 'Implants' })

          await filterGroup.scrollIntoViewIfNeeded()

          // Initial state: All Plans selected (3 plans visible)
          await expect(allPlansBtn).toHaveAttribute('aria-pressed', 'true')
          await expect(page.locator('[data-plan-category]')).toHaveCount(3)

          // Filter to Orthodontics (2 plans visible)
          await orthoBtn.click()
          await expect(orthoBtn).toHaveAttribute('aria-pressed', 'true')
          await expect(allPlansBtn).toHaveAttribute('aria-pressed', 'false')
          await expect(implantsBtn).toHaveAttribute('aria-pressed', 'false')
          await expect(page.locator('[data-plan-category="orthodontics"]')).toHaveCount(2)
          await expect(page.locator('[data-plan-category="implants"]')).toHaveCount(0)
          await expect(
            page.getByRole('heading', { name: 'Conventional & Ceramic Braces' }),
          ).toBeVisible()
          await expect(page.getByRole('heading', { name: 'Clear Aligner Program' })).toBeVisible()
          await expect(
            page.getByRole('heading', { name: 'Dental Implants & Crowns' }),
          ).not.toBeVisible()

          // Filter to Implants (1 plan visible)
          await implantsBtn.click()
          await expect(implantsBtn).toHaveAttribute('aria-pressed', 'true')
          await expect(orthoBtn).toHaveAttribute('aria-pressed', 'false')
          await expect(page.locator('[data-plan-category="implants"]')).toHaveCount(1)
          await expect(page.locator('[data-plan-category="orthodontics"]')).toHaveCount(0)
          await expect(
            page.getByRole('heading', { name: 'Dental Implants & Crowns' }),
          ).toBeVisible()

          // Reset to All Plans (all 3 plans visible again)
          await allPlansBtn.click()
          await expect(allPlansBtn).toHaveAttribute('aria-pressed', 'true')
          await expect(page.locator('[data-plan-category]')).toHaveCount(3)

          await assertNoHorizontalOverflow(page)
        } finally {
          await context.close()
        }
      })

      test('littlesmiles age-stage tabs update the parent checklist panel cleanly', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()
          await page.goto('/?clinic=littlesmiles')
          await expect(page.locator('[data-landing-template="pediatric_care"]')).toBeVisible()

          const tablist = page.getByRole('tablist', { name: 'Pediatric first visit age stages' })
          const tab1To3 = tablist.getByRole('tab', { name: /Ages 1–3/ })
          const tab4To7 = tablist.getByRole('tab', { name: /Ages 4–7/ })
          const tab8To12 = tablist.getByRole('tab', { name: /Ages 8–12/ })
          const tabpanel = page.getByRole('tabpanel')

          await tablist.scrollIntoViewIfNeeded()

          // Default active tab: Ages 1–3
          await expect(tab1To3).toHaveAttribute('aria-selected', 'true')
          await expect(tabpanel).toContainText('Ages 1–3 · First Tooth & Lap Exam')
          await expect(tabpanel).toContainText('knee-to-knee exam')

          // Switch to Ages 4–7
          await tab4To7.click()
          await expect(tab4To7).toHaveAttribute('aria-selected', 'true')
          await expect(tab1To3).toHaveAttribute('aria-selected', 'false')
          await expect(tabpanel).toContainText('Ages 4–7 · Cavity Shield & Happy Brushing')
          await expect(tabpanel).toContainText('fluoride varnish')

          // Switch to Ages 8–12
          await tab8To12.click()
          await expect(tab8To12).toHaveAttribute('aria-selected', 'true')
          await expect(tab4To7).toHaveAttribute('aria-selected', 'false')
          await expect(tabpanel).toContainText('Ages 8–12 · Growing Smiles & Sealants')
          await expect(tabpanel).toContainText('pit-and-fissure sealants')

          // Switch back to Ages 1–3
          await tab1To3.click()
          await expect(tab1To3).toHaveAttribute('aria-selected', 'true')
          await expect(tabpanel).toContainText('Ages 1–3 · First Tooth & Lap Exam')

          await assertNoHorizontalOverflow(page)
        } finally {
          await context.close()
        }
      })

      test('native details FAQ accordion opens and closes cleanly across all 4 clinics', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()

          for (const clinic of DEMO_CLINICS) {
            await page.goto(`/?clinic=${clinic.slug}`)
            await expect(
              page.locator(`[data-landing-template="${clinic.template}"]`),
            ).toBeVisible()

            const accordion = page.locator('[data-component-type="accordion"]').first()
            const items = accordion.locator('details')
            const count = await items.count()
            expect(count).toBeGreaterThanOrEqual(2)

            const firstItem = items.nth(0)
            const secondItem = items.nth(1)
            const secondSummary = secondItem.locator('summary')

            await accordion.scrollIntoViewIfNeeded()

            // First FAQ item opens by default; second starts closed
            await expect(firstItem).toHaveAttribute('open', '')
            await expect(secondItem).not.toHaveAttribute('open')

            // Open second FAQ item (exclusive group closes first)
            await secondSummary.click()
            await expect(secondItem).toHaveAttribute('open', '')
            await expect(secondItem.locator('p')).toBeVisible()
            await expect(firstItem).not.toHaveAttribute('open')

            // Close second FAQ item cleanly
            await secondSummary.click()
            await expect(secondItem).not.toHaveAttribute('open')
          }
        } finally {
          await context.close()
        }
      })

      test('renders a clean 404 Clinic Not Found view for unknown clinic slug (nonexistent)', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()
          await page.goto('/?clinic=nonexistent')

          const alert = page.getByRole('alert')
          await expect(alert).toBeVisible()
          await expect(alert.getByRole('heading', { name: 'Clinic Not Found' })).toBeVisible()
          await expect(alert).toContainText('404 · NgitiTap Clinic Directory')
          await expect(alert).toContainText('nonexistent')

          await assertNoHorizontalOverflow(page)
        } finally {
          await context.close()
        }
      })
    })
  }

  test('Mobile (390×844) menu drawer opens with Sign In and Signup links routing to Zone 2 across all 4 clinics', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
    })

    try {
      const page = await context.newPage()

      for (const clinic of DEMO_CLINICS) {
        await page.goto(`/?clinic=${clinic.slug}`)
        await expect(page.locator(`[data-landing-template="${clinic.template}"]`)).toBeVisible()

        // Open mobile drawer and verify Zone 2 Login navigation
        const openMenuBtn = page.getByRole('button', { name: 'Open navigation menu' })
        await expect(openMenuBtn).toBeVisible()
        await expect(openMenuBtn).toHaveAttribute('aria-expanded', 'false')
        await openMenuBtn.click()

        const closeMenuBtn = page.getByRole('button', { name: 'Close navigation menu' })
        await expect(closeMenuBtn).toHaveAttribute('aria-expanded', 'true')
        const drawerId = await closeMenuBtn.getAttribute('aria-controls')
        expect(drawerId).toBeTruthy()

        const drawer = page.locator(`#${drawerId}`)
        await expect(drawer).toBeVisible()
        await expect(
          drawer.getByRole('navigation', { name: 'Mobile clinic navigation' }),
        ).toBeVisible()

        const loginLink = drawer.locator(`a[href="/login?clinic=${clinic.slug}"]`)
        const signupLink = drawer.locator(`a[href="/patient/signup?clinic=${clinic.slug}"]`)
        await expect(loginLink).toBeVisible()
        await expect(signupLink).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Click Sign In link -> routes cleanly to Zone 2 /login
        await loginLink.click()
        await expect(page).toHaveURL(new RegExp(`/login\\?clinic=${clinic.slug}$`))
        await expect(page.getByRole('heading', { name: 'Sign in to NgitiTap' })).toBeVisible()
        await expect(page.getByText(clinic.name).first()).toBeVisible()

        // Return to clinic landing, reopen drawer, and click Signup link -> routes cleanly to Zone 2 /patient/signup
        await page.goto(`/?clinic=${clinic.slug}`)
        await expect(page.locator(`[data-landing-template="${clinic.template}"]`)).toBeVisible()
        await page.getByRole('button', { name: 'Open navigation menu' }).click()

        const reopenedDrawerId = await page
          .getByRole('button', { name: 'Close navigation menu' })
          .getAttribute('aria-controls')
        expect(reopenedDrawerId).toBeTruthy()

        const reopenedDrawer = page.locator(`#${reopenedDrawerId}`)
        await reopenedDrawer.locator(`a[href="/patient/signup?clinic=${clinic.slug}"]`).click()
        await expect(page).toHaveURL(new RegExp(`/patient/signup\\?clinic=${clinic.slug}$`))
        await expect(
          page.getByRole('heading', { name: 'Patient Account Registration' }),
        ).toBeVisible()
        await expect(page.getByText(clinic.name).first()).toBeVisible()
      }
    } finally {
      await context.close()
    }
  })
})
