import { expect, test } from '@playwright/test'

test.describe('Zone 1 — Multi-Tenant Public Clinic Branding', () => {
  test('renders distinct branding, CSS custom properties, and hero copy for smilecare vs brighttooth', async ({
    browser,
  }) => {
    const smilecareContext = await browser.newContext()
    const brighttoothContext = await browser.newContext()

    try {
      const smilecarePage = await smilecareContext.newPage()
      await smilecarePage.goto('/?clinic=smilecare')

      await expect(smilecarePage.getByRole('heading', { level: 1 })).toBeVisible()
      const smilecareHero = (await smilecarePage.getByRole('heading', { level: 1 }).textContent())?.trim()
      expect(smilecareHero).toBeTruthy()
      await expect(smilecarePage.locator('header')).toContainText('SmileCare Dental Studio')

      const smilecareTheme = await smilecarePage.evaluate(() => {
        const root = document.querySelector<HTMLElement>('[style*="--clinic-primary"]')
        return {
          primary: root?.style.getPropertyValue('--clinic-primary').trim() ?? '',
          accent: root?.style.getPropertyValue('--clinic-accent').trim() ?? '',
          classes: root?.className ?? '',
        }
      })

      expect(smilecareTheme.primary).toBe('#0F766E')
      expect(smilecareTheme.accent).toBe('#14B8A6')
      expect(smilecareTheme.classes).toContain('font-clinic-plus-jakarta')

      const brighttoothPage = await brighttoothContext.newPage()
      await brighttoothPage.goto('/?clinic=brighttooth')

      await expect(brighttoothPage.getByRole('heading', { level: 1 })).toBeVisible()
      const brighttoothHero = (
        await brighttoothPage.getByRole('heading', { level: 1 }).textContent()
      )?.trim()
      expect(brighttoothHero).toBeTruthy()
      await expect(brighttoothPage.locator('header')).toContainText('BrightTooth Family & Braces')

      const brighttoothTheme = await brighttoothPage.evaluate(() => {
        const root = document.querySelector<HTMLElement>('[style*="--clinic-primary"]')
        return {
          primary: root?.style.getPropertyValue('--clinic-primary').trim() ?? '',
          accent: root?.style.getPropertyValue('--clinic-accent').trim() ?? '',
          classes: root?.className ?? '',
        }
      })

      expect(brighttoothTheme.primary).toBe('#4338CA')
      expect(brighttoothTheme.accent).toBe('#F59E0B')
      expect(brighttoothTheme.classes).toContain('font-clinic-dm-sans')

      // Side-by-side comparison assertions
      expect(smilecareHero).not.toBe(brighttoothHero)
      expect(smilecareTheme.primary).not.toBe(brighttoothTheme.primary)
      expect(smilecareTheme.accent).not.toBe(brighttoothTheme.accent)
    } finally {
      await smilecareContext.close()
      await brighttoothContext.close()
    }
  })

  test('renders a clean 404 Clinic Not Found view for an unknown clinic slug', async ({ page }) => {
    const unknownSlug = 'unknown-clinic-e2e-404'
    await page.goto(`/?clinic=${unknownSlug}`)

    const alert = page.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert.getByRole('heading', { name: 'Clinic Not Found' })).toBeVisible()
    await expect(alert).toContainText('404 · NgitiTap Clinic Directory')
    await expect(alert).toContainText(unknownSlug)
  })
})
