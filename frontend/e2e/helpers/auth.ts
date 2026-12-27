import { type Page, expect, test } from '@playwright/test'
import { IS_PROD_READONLY, clinicPathRegex, clinicUrl } from './tenantUrl'

export const DESKTOP_VIEWPORT = { width: 1280, height: 1024 } as const
export const MOBILE_VIEWPORT = { width: 390, height: 844 } as const

export type DemoRole = 'owner' | 'dentist' | 'patient' | 'receptionist'

export function getDemoCredentials(
  role: DemoRole,
  clinicSlug = 'smilecare',
): { email: string; password: string } {
  const envPrefix = `E2E_${role.toUpperCase()}`
  const envEmail = process.env[`${envPrefix}_EMAIL`]?.trim()
  const envPassword = process.env[`${envPrefix}_PASSWORD`]?.trim()

  const defaultEmail = role === 'owner' ? `admin@${clinicSlug}.com` : `${role}@smilecare.com`

  const email =
    envEmail && (role !== 'owner' || clinicSlug === 'smilecare') ? envEmail : defaultEmail

  return {
    email,
    password: envPassword || 'password',
  }
}

const AUTH_STORAGE_KEY = 'ngititap_auth_session_v1'
const sessionCache = new Map<string, string>()

function attachLogoutCacheEviction(page: Page, cacheKey: string): void {
  page.on('request', (req) => {
    if (req.url().includes('/api/v1/auth/logout')) {
      sessionCache.delete(cacheKey)
    }
  })
}

async function performUiLogin(
  page: Page,
  clinicSlug: string,
  email: string,
  password: string,
): Promise<string | null> {
  await page.goto(clinicUrl(clinicSlug, '/login'))
  await expect(page.getByRole('heading', { name: 'Sign in to NgitiTap' })).toBeVisible()
  await page.fill('#login_email', email)
  await page.fill('#login_password', password)

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const loginResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST',
    )
    await page.getByRole('button', { name: 'Sign In' }).click()
    const loginResponse = await loginResponsePromise

    if (loginResponse.status() === 429 && attempt === 0) {
      const retryAfterHeader = loginResponse.headers()['retry-after']
      const retrySeconds = Math.min(Math.max(Number(retryAfterHeader) || 5, 1), 65)
      await page.waitForTimeout(retrySeconds * 1000)
      continue
    }

    break
  }

  await expect(page).toHaveURL(clinicPathRegex(clinicSlug, '/app'))
  return page.evaluate((key) => window.sessionStorage.getItem(key), AUTH_STORAGE_KEY)
}

export async function loginToClinic(
  page: Page,
  clinicSlug: string,
  email: string,
  password: string,
): Promise<void> {
  const cacheKey = `${clinicSlug}::${email.toLowerCase()}`
  const cachedSession = sessionCache.get(cacheKey)

  if (cachedSession) {
    await page.goto(clinicUrl(clinicSlug, '/login'))
    await page.evaluate(
      ([key, value]) => {
        window.sessionStorage.setItem(key, value)
      },
      [AUTH_STORAGE_KEY, cachedSession] as const,
    )
    await page.goto(clinicUrl(clinicSlug, '/app'))

    if (clinicPathRegex(clinicSlug, '/app').test(page.url())) {
      attachLogoutCacheEviction(page, cacheKey)
      return
    }

    sessionCache.delete(cacheKey)
  }

  const freshSession = await performUiLogin(page, clinicSlug, email, password)
  if (freshSession) {
    sessionCache.set(cacheKey, freshSession)
    attachLogoutCacheEviction(page, cacheKey)
  }
}

export async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => ({
    docScrollWidth: document.documentElement.scrollWidth,
    bodyScrollWidth: document.body.scrollWidth,
    innerWidth: window.innerWidth,
  }))

  expect(overflow.docScrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
  expect(overflow.bodyScrollWidth).toBeLessThanOrEqual(overflow.innerWidth)
}

export function attachErrorGuards(page: Page): { errors: string[]; assertClean: () => void } {
  const errors: string[] = []

  page.on('pageerror', (err) => {
    if (/WebSocket closed without opened/i.test(err.message)) {
      return
    }
    errors.push(`[pageerror] ${err.message}`)
  })

  page.on('response', (res) => {
    if (res.status() >= 500) {
      errors.push(`[http ${res.status()}] ${res.request().method()} ${res.url()}`)
    }
  })

  return {
    errors,
    assertClean: () => {
      expect(errors, `Unexpected runtime/server errors:\n${errors.join('\n')}`).toEqual([])
    },
  }
}

export function skipIfReadonly(): void {
  test.skip(IS_PROD_READONLY, 'Skipped in PLAYWRIGHT_READONLY mode')
}
