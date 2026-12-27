import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { IS_SUBDOMAIN_MODE, clinicUrl } from './helpers/tenantUrl'

const PWA_ICON_PATHS = [
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
] as const

function pwaAssetUrl(assetPath: string): string {
  return IS_SUBDOMAIN_MODE ? clinicUrl('smilecare', assetPath) : assetPath
}

async function getActiveClinicId(page: import('@playwright/test').Page, slug: string): Promise<string> {
  const clinicId = await page.evaluate((targetSlug) => {
    const raw = window.sessionStorage.getItem('ngititap_auth_session_v1')
    if (!raw) return ''
    try {
      const parsed = JSON.parse(raw) as {
        memberships?: Array<{ clinic_slug?: string; clinic_id?: string }>
      }
      const match = parsed.memberships?.find((m) => m.clinic_slug === targetSlug)
      return match?.clinic_id ?? parsed.memberships?.[0]?.clinic_id ?? ''
    } catch {
      return ''
    }
  }, slug)
  expect(clinicId).toBeTruthy()
  return clinicId
}

test.describe('PWA Installability, PHI Cache Safety & Offline Outbox Resilience', () => {
  test('@prod-smoke /manifest.webmanifest, all 4 PWA PNG icons return HTTP 200, and Cache Storage has ZERO /api/v1/* PHI entries after authenticated browsing', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)

      // 1. Verify /manifest.webmanifest returns HTTP 200, valid JSON, and display: "standalone"
      const manifestRes = await page.request.get(pwaAssetUrl('/manifest.webmanifest'))
      expect(manifestRes.status()).toBe(200)

      const manifest = (await manifestRes.json()) as {
        name?: string
        short_name?: string
        display?: string
        icons?: Array<{ src?: string; sizes?: string; type?: string }>
      }
      expect(manifest.display).toBe('standalone')
      expect(manifest.name).toBeTruthy()
      expect(Array.isArray(manifest.icons)).toBe(true)
      expect((manifest.icons ?? []).length).toBeGreaterThanOrEqual(3)

      // 2. Verify all 4 PWA PNG icon assets return HTTP 200 with image/png content-type
      for (const iconPath of PWA_ICON_PATHS) {
        const iconRes = await page.request.get(pwaAssetUrl(iconPath))
        expect(iconRes.status(), `Expected HTTP 200 for ${iconPath}`).toBe(200)
        expect(iconRes.headers()['content-type'] ?? '').toContain('image/png')
      }

      // 3. Authenticate and browse multiple PHI-bearing Zone 3 modules in /app
      const { email, password } = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', email, password)
      await expect(page.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Patients & Charts' })).toBeVisible()

      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()
      await expect(page.getByRole('heading', { name: 'Inventory & Lab Tracking' })).toBeVisible()

      // 4. Inspect Cache Storage (caches.keys()) and prove ZERO /api/v1/* entries exist (strict NetworkOnly PHI compliance)
      const cachedApiUrls = await page.evaluate(async () => {
        if (!('caches' in window)) {
          return [] as string[]
        }
        const cacheNames = await window.caches.keys()
        const apiHits: string[] = []
        for (const name of cacheNames) {
          const cache = await window.caches.open(name)
          const requests = await cache.keys()
          for (const req of requests) {
            if (req.url.includes('/api/v1/')) {
              apiHits.push(`${name}: ${req.url}`)
            }
          }
        }
        return apiHits
      })

      expect(cachedApiUrls, 'Service Worker Cache Storage must NEVER cache /api/v1/* PHI').toEqual(
        [],
      )

      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('@mutating Offline outbox queues walk-in patient while offline, flushes idempotently on Sync Now, and isolates Dexie DB per tenant (ngititap_${clinicId})', async ({
    browser,
  }) => {
    skipIfReadonly()

    const uniqueToken = `${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`
    const offlineFirstName = 'OfflineSync'
    const offlineLastName = `DelaCruz${uniqueToken}`
    const offlinePhone = `+63918${uniqueToken.padStart(7, '0').slice(-7)}`

    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const { email, password } = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', email, password)
      await expect(page.getByRole('heading', { name: 'Operations Overview' })).toBeVisible()

      const smilecareClinicId = await getActiveClinicId(page, 'smilecare')

      // Navigate to Patients & Charts so online patient cache & Dexie DB are initialized
      const sidebar = page.getByLabel('Clinic Workspace Sidebar')
      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Patients & Charts' })).toBeVisible()
      await expect(sidebar).toContainText('0 pending')

      // 1. Verify offline/online connectivity indicator & Sync Now disabled state under context.setOffline()
      await context.setOffline(true)
      await expect(sidebar).toContainText('Offline Mode')
      await expect(page.getByRole('button', { name: 'Sync Now' })).toBeDisabled()
      await context.setOffline(false)
      await expect(sidebar).toContainText('Online')

      // 2. Simulate dropped network on POST /api/v1/patients so the mutation queues into tenant Dexie outbox
      const abortPatientsPost = async (route: import('@playwright/test').Route) => {
        if (route.request().method() === 'POST') {
          await route.abort('internetdisconnected')
        } else {
          await route.continue()
        }
      }
      await page.route('**/api/v1/patients', abortPatientsPost)

      await page.getByRole('button', { name: 'New Walk-In Patient' }).click()
      const walkInForm = page.locator('form').filter({ hasText: 'New Walk-In Patient' })
      await walkInForm.getByPlaceholder('First Name *').fill(offlineFirstName)
      await walkInForm.getByPlaceholder('Last Name *').fill(offlineLastName)
      await walkInForm.getByPlaceholder('Mobile (+639… or 09…) *').fill(offlinePhone)
      await walkInForm.getByLabel('Birthdate').fill('1992-07-22')
      await walkInForm
        .getByPlaceholder('Life-Threatening Allergies (comma-separated, e.g. Penicillin, Latex)')
        .fill('Amoxicillin')

      await walkInForm.getByRole('button', { name: 'Create Walk-In Chart' }).click()

      // Verify offline Dexie outbox confirmation notice & header outbox badge increments to `1 pending`
      await expect(
        page.getByText(
          `Offline mode: queued walk-in chart for ${offlineFirstName} ${offlineLastName} in local Dexie outbox.`,
        ),
      ).toBeVisible()
      await expect(sidebar).toContainText('1 pending')

      // 3. Track X-Idempotency-Key header on the flushed POST /api/v1/patients request
      const capturedIdempotencyKeys: string[] = []
      const flushResponsePromise = page.waitForResponse((res) => {
        if (
          res.url().includes('/api/v1/patients') &&
          !res.url().includes('/consents') &&
          res.request().method() === 'POST'
        ) {
          const headers = res.request().headers()
          const key = headers['x-idempotency-key'] ?? headers['idempotency-key']
          if (key) capturedIdempotencyKeys.push(key)
          return true
        }
        return false
      })

      // 4. Restore connectivity and trigger Sync Now
      await page.unroute('**/api/v1/patients', abortPatientsPost)

      const syncNowBtn = page.getByRole('button', { name: 'Sync Now' })
      if (await syncNowBtn.isEnabled()) {
        await syncNowBtn.click()
      }

      const flushResponse = await flushResponsePromise
      expect([200, 201]).toContain(flushResponse.status())
      expect(capturedIdempotencyKeys.length).toBeGreaterThanOrEqual(1)
      expect(capturedIdempotencyKeys[0]).toMatch(/^[0-9a-f-]{16,}$/i)

      // Outbox badge must drain back to 0 pending
      await expect(sidebar).toContainText('0 pending', { timeout: 15_000 })

      // Confirm per-tenant Dexie DB `ngititap_${smilecareClinicId}` exists in IndexedDB
      const smilecareDbs = await page.evaluate(async () => {
        if (typeof indexedDB.databases !== 'function') return [] as string[]
        const list = await indexedDB.databases()
        return list.map((db) => db.name ?? '').filter(Boolean)
      })
      if (smilecareDbs.length > 0) {
        expect(smilecareDbs).toContain(`ngititap_${smilecareClinicId}`)
      }

      // Sign out of SmileCare
      await page.getByRole('button', { name: 'Sign Out' }).click()
      await expect(page).not.toHaveURL(/\/app/)

      // 5. Log into BrightTooth in the SAME browser context (shared tablet scenario) and prove per-tenant Dexie DB isolation
      const btCreds = getDemoCredentials('owner', 'brighttooth')
      await loginToClinic(page, 'brighttooth', btCreds.email, btCreds.password)
      await expect(page.locator('header')).toContainText('BrightTooth Family & Braces')

      const brighttoothClinicId = await getActiveClinicId(page, 'brighttooth')
      expect(brighttoothClinicId).not.toBe(smilecareClinicId)

      const btNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await btNav.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(page.getByRole('heading', { name: 'Patients & Charts' })).toBeVisible()

      // BrightTooth has its own separate Dexie DB `ngititap_${brighttoothClinicId}` and cannot see SmileCare's offline-synced patient
      await expect
        .poll(async () => {
          return page.evaluate(async () => {
            if (typeof indexedDB.databases !== 'function') return [] as string[]
            const list = await indexedDB.databases()
            return list.map((db) => db.name ?? '').filter(Boolean)
          })
        })
        .toContain(`ngititap_${brighttoothClinicId}`)
      await expect(page.locator('body')).not.toContainText(offlineLastName)

      const allDbs = await page.evaluate(async () => {
        if (typeof indexedDB.databases !== 'function') return [] as string[]
        const list = await indexedDB.databases()
        return list.map((db) => db.name ?? '').filter(Boolean)
      })
      if (allDbs.length > 0) {
        expect(allDbs).toContain(`ngititap_${smilecareClinicId}`)
        expect(allDbs).toContain(`ngititap_${brighttoothClinicId}`)
      }
    } finally {
      await context.close()
    }
  })
})
