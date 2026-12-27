import { type Page, expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  MOBILE_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
} from './helpers/auth'
import { IS_SUBDOMAIN_MODE, ROOT_DOMAIN, clinicPathRegex, clinicUrl } from './helpers/tenantUrl'

interface DemoClinicSpec {
  slug: string
  name: string
  template: string
  primary: string
  accent: string
  fontClass: string
  logoAsset: string
  assetDir: string
}

const DEMO_CLINICS: readonly DemoClinicSpec[] = [
  {
    slug: 'smilecare',
    name: 'SmileCare Dental Studio',
    template: 'family_general',
    primary: '#005454',
    accent: '#14B8A6',
    fontClass: 'font-clinic-alata-instrument',
    logoAsset: '/landing-assets/family/logo.webp',
    assetDir: '/landing-assets/family/',
  },
  {
    slug: 'brighttooth',
    name: 'BrightTooth Family & Braces',
    template: 'orthodontics_implants',
    primary: '#4338CA',
    accent: '#F59E0B',
    fontClass: 'font-clinic-alata-instrument',
    logoAsset: '/landing-assets/ortho/logo.webp',
    assetDir: '/landing-assets/ortho/',
  },
  {
    slug: 'lumina',
    name: 'Lumina Aesthetic & Cosmetic Dentistry',
    template: 'cosmetic_aesthetic',
    primary: '#1E293B',
    accent: '#C2854C',
    fontClass: 'font-clinic-alata-instrument',
    logoAsset: '/landing-assets/cosmetic/logo.webp',
    assetDir: '/landing-assets/cosmetic/',
  },
  {
    slug: 'littlesmiles',
    name: 'LittleSmiles Pediatric Dental Clinic',
    template: 'pediatric_care',
    primary: '#0F6E6E',
    accent: '#D97757',
    fontClass: 'font-clinic-alata-instrument',
    logoAsset: '/landing-assets/pediatric/logo.webp',
    assetDir: '/landing-assets/pediatric/',
  },
] as const

const VIEWPORTS = [
  { label: `Desktop (${DESKTOP_VIEWPORT.width}×${DESKTOP_VIEWPORT.height})`, ...DESKTOP_VIEWPORT },
  { label: `Mobile (${MOBILE_VIEWPORT.width}×${MOBILE_VIEWPORT.height})`, ...MOBILE_VIEWPORT },
] as const

function expectedTenantHref(slug: string, path: '/login' | '/patient/signup'): string {
  return IS_SUBDOMAIN_MODE ? path : `${path}?clinic=${slug}`
}

async function scrollAndAssertAllImagesLoaded(page: Page, clinic: DemoClinicSpec) {
  // Scroll every image into view so lazy-loaded WebP photos & footer logo trigger network fetches
  const imgCount = await page.locator('img').count()
  expect(imgCount).toBeGreaterThanOrEqual(8)

  for (let i = 0; i < imgCount; i++) {
    await page.locator('img').nth(i).scrollIntoViewIfNeeded()
  }

  // Wait for every image to finish loading with naturalWidth > 0
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
          const imgs = Array.from(document.querySelectorAll('img'))
          return imgs
            .filter((img) => !img.complete || img.naturalWidth === 0)
            .map((img) => img.getAttribute('src') ?? '(missing src)')
        }),
      { timeout: 15_000, message: `All images on ${clinic.slug} must finish loading` },
    )
    .toEqual([])

  const audit = await page.evaluate(
    ({ logoAsset, assetDir }) => {
      const headerLogo = document.querySelector<HTMLImageElement>('header img')
      const footerLogo = document.querySelector<HTMLImageElement>('footer img')
      const allImgs = Array.from(document.querySelectorAll<HTMLImageElement>('img'))
      const templatePhotos = allImgs.filter((img) => {
        const src = img.getAttribute('src') ?? ''
        return src.startsWith(assetDir) && /img-\d+\.webp$/.test(src)
      })

      return {
        headerLogoSrc: headerLogo?.getAttribute('src') ?? '',
        headerLogoLoaded: Boolean(
          headerLogo && headerLogo.complete && headerLogo.naturalWidth > 0,
        ),
        footerLogoSrc: footerLogo?.getAttribute('src') ?? '',
        footerLogoLoaded: Boolean(
          footerLogo && footerLogo.complete && footerLogo.naturalWidth > 0,
        ),
        templatePhotoCount: templatePhotos.length,
        allTemplatePhotosLoaded: templatePhotos.every(
          (img) => img.complete && img.naturalWidth > 0,
        ),
        expectedLogoAsset: logoAsset,
      }
    },
    { logoAsset: clinic.logoAsset, assetDir: clinic.assetDir },
  )

  expect(audit.headerLogoSrc).toBe(clinic.logoAsset)
  expect(audit.headerLogoLoaded).toBe(true)
  expect(audit.footerLogoSrc).toBe(clinic.logoAsset)
  expect(audit.footerLogoLoaded).toBe(true)
  expect(audit.templatePhotoCount).toBeGreaterThanOrEqual(6)
  expect(audit.allTemplatePhotosLoaded).toBe(true)
}

test.describe('Zone 1 — Multi-Tenant Public Clinic Branding (All 4 Demo Clinics)', () => {
  for (const viewport of VIEWPORTS) {
    test.describe(viewport.label, () => {
      test('@prod-smoke renders distinct Stitch template, theme tokens, hero copy, clean tenant links, and zero horizontal overflow across all 4 demo clinics', async ({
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
            const guards = attachErrorGuards(page)

            const response = await page.goto(clinicUrl(clinic.slug, '/'))
            expect(response?.status()).toBe(200)

            const templateRoot = page.locator(`[data-landing-template="${clinic.template}"]`)
            await expect(templateRoot).toBeVisible()

            const h1 = page.getByRole('heading', { level: 1 })
            await expect(h1).toBeVisible()
            const heroCopy = (await h1.textContent())?.trim() ?? ''
            expect(heroCopy).toBeTruthy()
            await expect(page.getByRole('banner')).toContainText(clinic.name)

            // Verify clean path links (/login, /patient/signup) match subdomain vs localhost mode
            const footer = page.getByRole('contentinfo')
            await expect(
              footer.locator(`a[href="${expectedTenantHref(clinic.slug, '/login')}"]`),
            ).toBeVisible()
            await expect(
              footer.locator(`a[href="${expectedTenantHref(clinic.slug, '/patient/signup')}"]`),
            ).toBeVisible()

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
            guards.assertClean()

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

      test('@prod-smoke brighttooth plan category filters update visible treatment plans cleanly', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()
          await page.goto(clinicUrl('brighttooth', '/'))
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

      test('@prod-smoke littlesmiles age-stage tabs update the parent checklist panel cleanly', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()
          await page.goto(clinicUrl('littlesmiles', '/'))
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

      test('@prod-smoke native details FAQ accordion opens and closes cleanly across all 4 clinics', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()

          for (const clinic of DEMO_CLINICS) {
            await page.goto(clinicUrl(clinic.slug, '/'))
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

      test('@prod-smoke renders a clean 404 Clinic Not Found view for unknown clinic slug (nonexistent)', async ({
        browser,
      }) => {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
        })

        try {
          const page = await context.newPage()
          await page.goto(clinicUrl('nonexistent', '/'))

          const alert = page.getByRole('alert')
          await expect(alert).toBeVisible()
          await expect(alert.getByRole('heading', { name: 'Clinic Not Found' })).toBeVisible()
          await expect(alert).toContainText('404 · NgitiTap Clinic Directory')
          await expect(alert).toContainText('nonexistent')

          if (IS_SUBDOMAIN_MODE && ROOT_DOMAIN) {
            const homeLink = alert.getByRole('link', { name: 'Go to NgitiTap Home' })
            await expect(homeLink).toBeVisible()
            const href = await homeLink.getAttribute('href')
            expect(href).toContain(ROOT_DOMAIN)
          }

          await assertNoHorizontalOverflow(page)
        } finally {
          await context.close()
        }
      })
    })
  }

  test('@prod-smoke verifies generated clinic logos (header & footer) and all template WebP photos load cleanly across all 4 clinics', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
    })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)

      for (const clinic of DEMO_CLINICS) {
        const response = await page.goto(clinicUrl(clinic.slug, '/'))
        expect(response?.status()).toBe(200)
        await expect(page.locator(`[data-landing-template="${clinic.template}"]`)).toBeVisible()

        await scrollAndAssertAllImagesLoaded(page, clinic)
      }

      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@prod-smoke updates dynamic browser tab title and favicon across Zone 1, Zone 2, and Zone 3', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
    })

    try {
      const page = await context.newPage()

      // Zone 1: all 4 demo clinics set document.title to clinic name and favicon to clinic logo.webp
      for (const clinic of DEMO_CLINICS) {
        await page.goto(clinicUrl(clinic.slug, '/'))
        await expect(page.locator(`[data-landing-template="${clinic.template}"]`)).toBeVisible()

        await expect(page).toHaveTitle(new RegExp(clinic.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
        const faviconHref = await page
          .locator('link[rel="icon"]')
          .first()
          .getAttribute('href')
        expect(faviconHref).toBeTruthy()
        expect(faviconHref).toContain(clinic.logoAsset)
      }

      // Zone 2: /login and /patient/signup set document.title with clinic name and icon to logo.webp or /icon.svg
      const primaryClinic = DEMO_CLINICS[0]
      for (const zone2Path of ['/login', '/patient/signup'] as const) {
        await page.goto(clinicUrl(primaryClinic.slug, zone2Path))
        await expect(page.getByText(primaryClinic.name).first()).toBeVisible()

        await expect(page).toHaveTitle(
          new RegExp(primaryClinic.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
        )
        const faviconHref = await page
          .locator('link[rel="icon"]')
          .first()
          .getAttribute('href')
        expect(faviconHref).toMatch(/(\/icon\.svg|logo\.webp)$/)
      }

      // Zone 3: authenticated /app sets document.title with clinic name and icon to logo.webp or /icon.svg
      const ownerCreds = getDemoCredentials('owner', primaryClinic.slug)
      await loginToClinic(page, primaryClinic.slug, ownerCreds.email, ownerCreds.password)
      await expect(page).toHaveURL(clinicPathRegex(primaryClinic.slug, '/app'))
      await expect(page).toHaveTitle(
        new RegExp(primaryClinic.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      )
      const zone3FaviconHref = await page
        .locator('link[rel="icon"]')
        .first()
        .getAttribute('href')
      expect(zone3FaviconHref).toMatch(/(\/icon\.svg|logo\.webp)$/)
    } finally {
      await context.close()
    }
  })

  test('@prod-smoke Mobile (390×844) menu drawer opens with Sign In and Signup links routing to Zone 2 across all 4 clinics', async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: { width: MOBILE_VIEWPORT.width, height: MOBILE_VIEWPORT.height },
    })

    try {
      const page = await context.newPage()

      for (const clinic of DEMO_CLINICS) {
        await page.goto(clinicUrl(clinic.slug, '/'))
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
        await expect(drawer).toHaveClass(/\bdc-drawer-enter\b/)
        await expect(
          drawer.getByRole('navigation', { name: 'Mobile clinic navigation' }),
        ).toBeVisible()

        const loginHref = expectedTenantHref(clinic.slug, '/login')
        const signupHref = expectedTenantHref(clinic.slug, '/patient/signup')
        const loginLink = drawer.locator(`a[href="${loginHref}"]`)
        const signupLink = drawer.locator(`a[href="${signupHref}"]`)
        await expect(loginLink).toBeVisible()
        await expect(signupLink).toBeVisible()
        await assertNoHorizontalOverflow(page)

        // Click Sign In link -> routes cleanly to Zone 2 /login
        await loginLink.click()
        await expect(page).toHaveURL(clinicPathRegex(clinic.slug, '/login'))
        await expect(page.getByRole('heading', { name: `Sign in to ${clinic.name}` })).toBeVisible()
        await expect(page.getByText(clinic.name).first()).toBeVisible()

        // Return to clinic landing, reopen drawer, and click Signup link -> routes cleanly to Zone 2 /patient/signup
        await page.goto(clinicUrl(clinic.slug, '/'))
        await expect(page.locator(`[data-landing-template="${clinic.template}"]`)).toBeVisible()
        await page.getByRole('button', { name: 'Open navigation menu' }).click()

        const reopenedDrawerId = await page
          .getByRole('button', { name: 'Close navigation menu' })
          .getAttribute('aria-controls')
        expect(reopenedDrawerId).toBeTruthy()

        const reopenedDrawer = page.locator(`#${reopenedDrawerId}`)
        await reopenedDrawer.locator(`a[href="${signupHref}"]`).click()
        await expect(page).toHaveURL(clinicPathRegex(clinic.slug, '/patient/signup'))
        await expect(
          page.getByRole('heading', { name: 'Create Patient Account' }),
        ).toBeVisible()
        await expect(page.getByText(clinic.name).first()).toBeVisible()
      }
    } finally {
      await context.close()
    }
  })

  test('@prod-smoke enables smooth scroll navigation below sticky header on desktop and animated .dc-drawer-enter mobile drawer', async ({
    browser,
  }) => {
    // 1) Desktop: html scroll-behavior: smooth + section nav hash & scroll below sticky header
    const desktopContext = await browser.newContext({
      viewport: { width: DESKTOP_VIEWPORT.width, height: DESKTOP_VIEWPORT.height },
    })

    try {
      const page = await desktopContext.newPage()
      const guards = attachErrorGuards(page)

      await page.goto(clinicUrl('smilecare', '/'))
      await expect(page.locator('[data-landing-template="family_general"]')).toBeVisible()

      const scrollBehavior = await page.evaluate(
        () => getComputedStyle(document.documentElement).scrollBehavior,
      )
      expect(scrollBehavior).toBe('smooth')

      const desktopNav = page.getByRole('navigation', { name: 'Page sections' })
      const servicesLink = desktopNav.locator('a[href="#services"]')
      await expect(servicesLink).toBeVisible()
      await servicesLink.click()

      await expect(page).toHaveURL(/#services$/)

      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const header = document.querySelector('header')
              const target = document.getElementById('services')
              if (!header || !target) return { ok: false, reason: 'missing element' }
              const headerRect = header.getBoundingClientRect()
              const targetRect = target.getBoundingClientRect()
              const scrollMarginTop = Number.parseFloat(getComputedStyle(target).scrollMarginTop)
              const ok =
                window.scrollY > 50 &&
                scrollMarginTop >= headerRect.height &&
                targetRect.top >= headerRect.bottom - 16 &&
                targetRect.top < window.innerHeight
              return {
                ok,
                scrollY: Math.round(window.scrollY),
                headerBottom: Math.round(headerRect.bottom),
                targetTop: Math.round(targetRect.top),
                scrollMarginTop: Math.round(scrollMarginTop),
              }
            }),
          {
            timeout: 10_000,
            message:
              'Desktop #services section should smooth-scroll cleanly below the sticky header',
          },
        )
        .toMatchObject({ ok: true })

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await desktopContext.close()
    }

    // 2) Mobile: .dc-drawer-enter animation class + smooth section scroll from mobile drawer
    const mobileContext = await browser.newContext({
      viewport: { width: MOBILE_VIEWPORT.width, height: MOBILE_VIEWPORT.height },
    })

    try {
      const page = await mobileContext.newPage()
      const guards = attachErrorGuards(page)

      await page.goto(clinicUrl('smilecare', '/'))
      await expect(page.locator('[data-landing-template="family_general"]')).toBeVisible()

      const mobileScrollBehavior = await page.evaluate(
        () => getComputedStyle(document.documentElement).scrollBehavior,
      )
      expect(mobileScrollBehavior).toBe('smooth')

      await page.getByRole('button', { name: 'Open navigation menu' }).click()
      const closeMenuBtn = page.getByRole('button', { name: 'Close navigation menu' })
      await expect(closeMenuBtn).toHaveAttribute('aria-expanded', 'true')

      const drawerId = await closeMenuBtn.getAttribute('aria-controls')
      expect(drawerId).toBeTruthy()
      const drawer = page.locator(`#${drawerId}`)
      await expect(drawer).toBeVisible()
      await expect(drawer).toHaveClass(/\bdc-drawer-enter\b/)

      // Clicking a section link closes the drawer, updates URL hash, and scrolls cleanly to target
      await drawer.locator('a[href="#services"]').click()
      await expect(drawer).toBeHidden()
      await expect(page).toHaveURL(/#services$/)

      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const header = document.querySelector('header')
              const target = document.getElementById('services')
              if (!header || !target) return { ok: false, reason: 'missing element' }
              const headerRect = header.getBoundingClientRect()
              const targetRect = target.getBoundingClientRect()
              const ok =
                window.scrollY > 50 &&
                targetRect.bottom > headerRect.bottom &&
                targetRect.top < window.innerHeight
              return {
                ok,
                scrollY: Math.round(window.scrollY),
                headerBottom: Math.round(headerRect.bottom),
                targetTop: Math.round(targetRect.top),
                targetBottom: Math.round(targetRect.bottom),
              }
            }),
          {
            timeout: 10_000,
            message:
              'Mobile drawer #services link should smooth-scroll target cleanly into view below sticky header',
          },
        )
        .toMatchObject({ ok: true })

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await mobileContext.close()
    }
  })
})
