import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { IS_PROD_READONLY } from './helpers/tenantUrl'

test.describe('Zone 3 — Billing Ledger & Philippine BIR / SC-PWD Math', () => {
  test('@mutating Non-VAT SC/PWD 20% discount math + partial & full payments until balance due is ₱0.00, plus VAT-registered SC/PWD centavo math verification', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const uniqueTag = Date.now().toString(36)

    // 1. SmileCare (Non-VAT): ₱2,500.00 gross -> 20% SC/PWD discount (-₱500.00) -> ₱2,000.00 total -> partial + full payments -> ₱0.00 balance
    const smileContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const page = await smileContext.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Billing Ledger & SC/PWD Math' }).click()
      await expect(
        page.getByRole('heading', { name: 'Billing Ledger & SC/PWD Math' }),
      ).toBeVisible()

      await page.getByRole('button', { name: 'New Invoice' }).click()

      // Line item 1: ₱1,500.00
      await page.getByLabel('Item 1 description').fill(`Prophylaxis ${uniqueTag}`)
      await page.getByLabel('Item 1 quantity').fill('1')
      await page.getByLabel('Item 1 unit price in pesos').fill('1500.00')

      // Line item 2: ₱1,000.00 -> Gross Subtotal = ₱2,500.00
      await page.getByRole('button', { name: 'Add Row' }).click()
      await page.getByLabel('Item 2 description').fill(`Composite Filling ${uniqueTag}`)
      await page.getByLabel('Item 2 quantity').fill('1')
      await page.getByLabel('Item 2 unit price in pesos').fill('1000.00')

      // Toggle 20% Senior Citizen / PWD Privilege
      await page
        .getByRole('checkbox', { name: /Apply Senior Citizen/i })
        .check()
      await page.fill('#sc_pwd_id_input', `OSCA-E2E-${uniqueTag}`)

      // Verify live BIR Receipt Preview centavo-accurate Non-VAT math
      await expect(page.getByText('₱2,500.00').first()).toBeVisible()
      await expect(page.getByText('-₱500.00').first()).toBeVisible()
      await expect(page.getByText('₱2,000.00').first()).toBeVisible()

      await page.getByRole('button', { name: 'Issue Invoice' }).click()
      await expect(page.getByText(/Issued INV-.*for ₱2,000\.00\./)).toBeVisible()

      // Verify persisted invoice detail panel
      await expect(
        page.getByText(`RA 9994 / RA 10754 SC/PWD Discount Applied · ID: OSCA-E2E-${uniqueTag}`),
      ).toBeVisible()
      await expect(page.getByText('-₱500.00')).toBeVisible()

      // Record Partial Payment #1 (₱750.00 via GCash)
      await page.fill('#payment_amount_peso', '750.00')
      await page.selectOption('#payment_method', 'gcash')
      await page
        .getByPlaceholder('Reference # (GCash / Maya / Bank)')
        .fill(`GCASH-E2E-${uniqueTag}`)
      await page
        .getByPlaceholder('Notes (e.g. Installment 1 of 3)')
        .fill('Installment 1 of 2')
      await page.getByRole('button', { name: 'Record Payment' }).click()

      await expect(page.getByText(/Recorded ₱750\.00 \(gcash\)/)).toBeVisible()
      await expect(page.getByText('₱750.00').first()).toBeVisible()
      await expect(page.getByText('₱1,250.00').first()).toBeVisible()

      // Record Final Payment #2 (₱1,250.00 via Cash) -> Balance Due reaches ₱0.00
      await expect(page.locator('#payment_amount_peso')).toHaveValue('1250.00')
      await page.selectOption('#payment_method', 'cash')
      await page
        .getByPlaceholder('Notes (e.g. Installment 1 of 3)')
        .fill('Final settlement')
      await page.getByRole('button', { name: 'Record Payment' }).click()

      await expect(page.getByText(/Recorded ₱1,250\.00 \(cash\)/)).toBeVisible()
      await expect(page.getByText('₱0.00').first()).toBeVisible()
      await expect(page.getByText('Installment & Payment History (2)')).toBeVisible()
      // Payment form should disappear once invoice is fully paid
      await expect(page.locator('#payment_amount_peso')).toHaveCount(0)

      // Issue BIR Official Receipt -> sequential OR-YYYY-XXXX badge + printable BIR OR Preview Modal
      await page.getByRole('button', { name: 'Issue Official Receipt' }).click()
      const orModal = page.locator('#bir-or-preview-modal')
      await expect(orModal).toBeVisible({ timeout: 10_000 })
      await expect(orModal).toContainText('BIR-Compliant Official Receipt')
      await expect(orModal).toContainText(/OR-\d{4}-\d{4}/)
      await expect(orModal.getByRole('button', { name: 'Print Official Receipt' })).toBeVisible()

      await orModal.getByRole('button', { name: 'Close', exact: true }).click()
      await expect(orModal).toBeHidden()

      await expect(page.getByText(/BIR Official Receipt Issued:/)).toBeVisible()
      await expect(page.getByRole('button', { name: /View OR \(OR-\d{4}-\d{4}\)/ })).toBeVisible()

      // Re-open printable BIR Official Receipt Preview Modal via Preview & Print OR
      await page.getByRole('button', { name: 'Preview & Print OR' }).click()
      await expect(orModal).toBeVisible()
      await orModal.getByRole('button', { name: 'Close Official Receipt preview' }).click()
      await expect(orModal).toBeHidden()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await smileContext.close()
    }

    // 2. BrightTooth (VAT-Registered 12%): ₱1,120.00 gross -> Less 12% VAT (-₱120.00) -> VAT-Exempt ₱1,000.00 -> Less 20% SC/PWD (-₱200.00) -> Total ₱800.00
    const brightContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const page = await brightContext.newPage()
      const guards = attachErrorGuards(page)
      const brightOwner = getDemoCredentials('owner', 'brighttooth')

      await loginToClinic(page, 'brighttooth', brightOwner.email, brightOwner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Billing Ledger & SC/PWD Math' }).click()
      await expect(page.getByText('VAT-Registered (12%)')).toBeVisible()

      await page.getByRole('button', { name: 'New Invoice' }).click()
      await page.getByLabel('Item 1 description').fill(`VAT Exempt SC/PWD Check ${uniqueTag}`)
      await page.getByLabel('Item 1 quantity').fill('1')
      await page.getByLabel('Item 1 unit price in pesos').fill('1120.00')

      await page.getByRole('checkbox', { name: /Apply Senior Citizen/i }).check()
      await page.fill('#sc_pwd_id_input', `PWD-VAT-${uniqueTag}`)

      // Verify exact integer-centavo VAT-exempt math in Live BIR Receipt Preview
      await expect(page.getByText('-₱120.00').first()).toBeVisible()
      await expect(page.getByText('₱1,000.00').first()).toBeVisible()
      await expect(page.getByText('-₱200.00').first()).toBeVisible()
      await expect(page.getByText('₱800.00').first()).toBeVisible()

      await page.getByRole('button', { name: 'Issue Invoice' }).click()
      await expect(page.getByText(/Issued INV-.*for ₱800\.00\./)).toBeVisible()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await brightContext.close()
    }
  })
})
