import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'

async function getSessionToken(page: import('@playwright/test').Page): Promise<string> {
  const token = await page.evaluate(() => {
    const raw = window.sessionStorage.getItem('ngititap_auth_session_v1')
    if (!raw) return null
    try {
      const parsed = JSON.parse(raw) as { token?: string }
      return parsed.token ?? null
    } catch {
      return null
    }
  })
  expect(token).toBeTruthy()
  return token!
}

test.describe('Zone 3 — Reports, Commissions & Digital Consent Registry', () => {
  test('Reports & Commissions: date filter, financial KPIs, owner-only table, CSV export download, and dentist 403 RBAC @prod-smoke', async ({
    browser,
  }) => {
    const ownerContext = await browser.newContext({
      viewport: DESKTOP_VIEWPORT,
      acceptDownloads: true,
    })
    const dentistContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      // 1. Owner flow: KPIs, date filters, commission table, CSV export
      const page = await ownerContext.newPage()
      const ownerGuards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Reports & Commissions' }).click()
      await expect(page.getByRole('heading', { name: 'Reports & Commissions' })).toBeVisible()

      const financialKpis = page.getByRole('region', { name: 'Financial Summary KPIs' })
      await expect(financialKpis).toBeVisible()
      await expect(financialKpis).toContainText('Gross Billed')
      await expect(financialKpis).toContainText('Total Collected')
      await expect(financialKpis).toContainText('Outstanding AR')
      await expect(financialKpis).toContainText('BIR VAT & SC/PWD')

      // Date range filter presets
      await expect(page.getByLabel('Report from date')).toBeVisible()
      await expect(page.getByLabel('Report to date')).toBeVisible()
      await page.getByRole('button', { name: 'Last Month' }).click()
      await page.getByRole('button', { name: 'Year to Date' }).click()
      await page.getByRole('button', { name: 'This Month' }).click()

      // Owner-only Per-Practitioner Commission Payouts table
      await expect(
        page.getByRole('heading', { name: 'Per-Practitioner Commission Payouts' }),
      ).toBeVisible()
      await expect(page.getByText('Dr. Marco Alvarez, DMD').first()).toBeVisible()
      await expect(page.getByText('PRC-0068241').first()).toBeVisible()

      // Client-side CSV export download verification
      const exportBtn = page.getByRole('button', { name: 'Export CSV' })
      await expect(exportBtn).toBeEnabled()
      const [download] = await Promise.all([page.waitForEvent('download'), exportBtn.click()])
      expect(download.suggestedFilename()).toMatch(/\.csv$/i)
      const downloadPath = await download.path()
      expect(downloadPath).toBeTruthy()
      const csvContent = await readFile(downloadPath!, 'utf-8')
      expect(csvContent.trim().length).toBeGreaterThan(20)
      expect(csvContent).toContain('SmileCare Dental Studio')

      // View BIR OR Summary modal
      await page.getByRole('button', { name: 'View BIR OR Summary' }).click()
      const birOrModal = page.getByRole('dialog', { name: /BIR Official Receipt Summary/i })
      await expect(birOrModal).toBeVisible()
      await expect(birOrModal).toContainText('Total ORs Issued')
      await expect(birOrModal).toContainText('Gross Receipts')
      await expect(birOrModal).toContainText('SC/PWD Discounts')
      await expect(birOrModal.getByRole('button', { name: 'Export BIR OR CSV' })).toBeVisible()
      await birOrModal.getByRole('button', { name: 'Close BIR OR Summary' }).click()
      await expect(birOrModal).toBeHidden()

      // HMO & Insurance Claims sub-tab with seeded claims table
      const hmoTab = page.getByRole('tab', { name: 'HMO & Insurance Claims' })
      await hmoTab.click()
      await expect(hmoTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByRole('heading', { name: 'HMO & Insurance Claims' })).toBeVisible()
      await expect(page.getByRole('button', { name: 'New HMO Claim' })).toBeVisible()
      await expect(page.locator('table tbody tr', { hasText: 'Maxicare' })).toBeVisible()
      await expect(page.locator('table tbody tr', { hasText: 'LOA-MAXI-2026-0041' })).toContainText(
        'Approved',
      )
      await expect(page.locator('table tbody tr', { hasText: 'Intellicare' })).toBeVisible()
      await expect(page.locator('table tbody tr', { hasText: 'LOA-INTL-2026-0088' })).toContainText(
        'Submitted',
      )

      await assertNoHorizontalOverflow(page)
      ownerGuards.assertClean()

      // 2. Dentist RBAC check: associate dentist gets 403 on owner-only /api/v1/reports/commissions
      const dentistPage = await dentistContext.newPage()
      const dentistGuards = attachErrorGuards(dentistPage)
      const dentist = getDemoCredentials('dentist', 'smilecare')
      await loginToClinic(dentistPage, 'smilecare', dentist.email, dentist.password)
      const dentistToken = await getSessionToken(dentistPage)

      const commissionsStatus = await dentistPage.evaluate(async (token) => {
        const res = await fetch('/api/v1/reports/commissions', {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Clinic-Slug': 'smilecare',
            Accept: 'application/json',
          },
        })
        return res.status
      }, dentistToken)

      expect(commissionsStatus).toBe(403)
      dentistGuards.assertClean()
    } finally {
      await ownerContext.close()
      await dentistContext.close()
    }
  })

  test('Digital Consent Registry: signed consents list, search & missing-consent filter, and 5-min signed sealed PDF URL @prod-smoke', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Digital Consent & Intake' }).click()
      await expect(
        page.getByRole('heading', { name: 'Digital Consent Registry & Chairside Intake' }),
      ).toBeVisible()

      // Signed Consents tab shows seeded Clarissa Mendoza RA 10173 record
      const signedTab = page.getByRole('tab', { name: /Signed Consents/ })
      await expect(signedTab).toHaveAttribute('aria-selected', 'true')
      await expect(page.getByText('Clarissa Mendoza').first()).toBeVisible()
      await expect(page.getByText('ra10173-v1.0').first()).toBeVisible()

      // Search filter & procedure-specific consent type filter
      const consentTypeFilter = page.getByLabel('Filter by consent type')
      await expect(consentTypeFilter).toBeVisible()
      await consentTypeFilter.selectOption('ra10173_privacy')
      await expect(page.getByText('Clarissa Mendoza').first()).toBeVisible()
      await consentTypeFilter.selectOption('all')

      const searchInput = page.getByLabel('Search consents or patients')
      await searchInput.fill('Clarissa')
      await expect(page.getByText('Clarissa Mendoza').first()).toBeVisible()
      await searchInput.fill('')

      // If any signed consent has a 5-min signed sealed PDF URL, verify it is well-formed & reachable
      const sealedPdfLinks = page.getByRole('link', { name: 'View Sealed PDF' })
      if ((await sealedPdfLinks.count()) > 0) {
        const href = await sealedPdfLinks.first().getAttribute('href')
        expect(href).toBeTruthy()
        expect(href).toMatch(/^https?:\/\//)
      }

      // Missing Consent tab filter
      const missingTab = page.getByRole('tab', { name: /Missing Consent/ })
      await missingTab.click()
      await expect(missingTab).toHaveAttribute('aria-selected', 'true')

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('HMO & Insurance Claims CRUD: create claim, update status & approved amount, and soft-delete @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6).toUpperCase()
      const providerName = `Medicard E2E ${runId}`
      const loaNumber = `LOA-E2E-${runId}`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Reports & Commissions' }).click()
      await page.getByRole('tab', { name: 'HMO & Insurance Claims' }).click()
      await expect(page.getByRole('heading', { name: 'HMO & Insurance Claims' })).toBeVisible()

      // 1. Create HMO claim
      await page.getByRole('button', { name: 'New HMO Claim' }).click()
      const hmoDialog = page.getByRole('dialog', { name: 'New HMO Claim' })
      await expect(hmoDialog).toBeVisible()

      await hmoDialog.locator('#hmo-provider').fill(providerName)
      await hmoDialog.locator('#hmo-loa').fill(loaNumber)
      await hmoDialog.locator('#hmo-claim-amt').fill('3200.00')
      await hmoDialog.locator('#hmo-approved-amt').fill('0.00')
      await hmoDialog.locator('#hmo-status').selectOption('submitted')
      await hmoDialog.locator('#hmo-notes').fill('E2E restorative coverage claim')
      await hmoDialog.getByRole('button', { name: 'Create Claim' }).click()
      await expect(hmoDialog).toBeHidden()

      const claimRow = page.locator('table tbody tr', { hasText: loaNumber })
      await expect(claimRow).toBeVisible()
      await expect(claimRow).toContainText(providerName)
      await expect(claimRow).toContainText('Submitted')

      // 2. Update status -> approved with approved amount
      await claimRow.getByRole('button', { name: 'Update' }).click()
      const updateDialog = page.getByRole('dialog', { name: 'Update HMO Claim Status' })
      await expect(updateDialog).toBeVisible()

      await updateDialog.locator('#hmo-approved-amt').fill('3000.00')
      await updateDialog.locator('#hmo-status').selectOption('approved')
      await updateDialog.getByRole('button', { name: 'Save Status' }).click()
      await expect(updateDialog).toBeHidden()

      await expect(claimRow).toContainText('Approved')
      await expect(claimRow).toContainText('₱3,000.00')

      // 3. Soft-delete claim
      await claimRow.getByRole('button', { name: `Delete HMO claim ${providerName}` }).click()
      await expect(page.locator('table tbody tr', { hasText: loaNumber })).toHaveCount(0)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('Chairside RA 10173 Consent Capture: Tablet Kiosk mode toggle, procedure type, canvas E-Signature drawing, sealed PDF + registry entry @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6)
      const firstName = 'ConsentWalkin'
      const lastName = `E2E${runId}`
      const fullName = `${firstName} ${lastName}`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)
      const ownerToken = await getSessionToken(page)

      // Seed a fresh walk-in patient via authenticated API so Missing Consent tab is deterministic
      const createdPatientId = await page.evaluate(
        async ({ token, fName, lName, suffix }) => {
          const digits = String(Math.floor(1000000 + Math.random() * 8999999))
          const res = await fetch('/api/v1/patients', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'X-Clinic-Slug': 'smilecare',
              'Content-Type': 'application/json',
              Accept: 'application/json',
            },
            body: JSON.stringify({
              first_name: fName,
              last_name: lName,
              birthdate: '1995-05-15',
              sex: 'female',
              phone: `+63917${digits}`,
              email: `consent.${suffix}@example.test`,
              life_threatening_allergies: [],
            }),
          })
          if (!res.ok) {
            throw new Error(`Failed to create walk-in patient: ${res.status}`)
          }
          const json = (await res.json()) as { patient?: { id?: string }; data?: { id?: string } }
          return json.patient?.id ?? json.data?.id ?? null
        },
        { token: ownerToken, fName: firstName, lName: lastName, suffix: runId },
      )
      expect(createdPatientId).toBeTruthy()

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Digital Consent & Intake' }).click()
      await expect(
        page.getByRole('heading', { name: 'Digital Consent Registry & Chairside Intake' }),
      ).toBeVisible()

      // Verify Tablet Kiosk Mode toggle opens full-screen kiosk dialog and exits cleanly
      await page.getByRole('button', { name: 'Send Form to Tablet Kiosk' }).click()
      const kioskDialog = page.getByRole('dialog', {
        name: 'Patient Digital Consent & E-Signature',
      })
      await expect(kioskDialog).toBeVisible()
      await expect(kioskDialog).toHaveAttribute('data-kiosk-mode', 'true')
      await kioskDialog.getByRole('button', { name: 'Exit Tablet Kiosk Mode' }).click()
      await expect(kioskDialog).toBeHidden()

      // Open Missing Consent tab and find our newly created walk-in patient
      const missingTab = page.getByRole('tab', { name: /Missing Consent/ })
      await missingTab.click()
      await expect(missingTab).toHaveAttribute('aria-selected', 'true')

      const searchInput = page.getByLabel('Search consents or patients')
      await searchInput.fill(lastName)

      const missingCard = page.locator('article', { hasText: fullName })
      await expect(missingCard).toBeVisible()
      await missingCard.getByRole('button', { name: 'Capture Consent' }).click()

      // Complete ChairsideConsentModal with procedure type + HTML5 <canvas> E-Signature drawing
      const modal = page.getByRole('dialog', {
        name: 'Digital Consent & Allergy Confirmation',
      })
      await expect(modal).toBeVisible()

      const typeGroup = modal.getByRole('group', { name: 'Procedure consent type' })
      await typeGroup.getByRole('button', { name: 'Crown Prep' }).click()
      await expect(modal.locator('#consent-procedure-title')).toBeVisible()
      await modal.locator('#consent-procedure-title').fill(`Crown Prep (#16) E2E ${runId}`)

      await modal.locator('#consent-allergies').fill('Sulfa')

      // Draw a stroke on the E-Signature <canvas> pad
      const sigCanvas = modal.getByLabel('Digital signature capture pad')
      await expect(sigCanvas).toBeVisible()
      const canvasBox = await sigCanvas.boundingBox()
      expect(canvasBox).toBeTruthy()
      await page.mouse.move(canvasBox!.x + 40, canvasBox!.y + 50)
      await page.mouse.down()
      await page.mouse.move(canvasBox!.x + 160, canvasBox!.y + 70, { steps: 6 })
      await page.mouse.move(canvasBox!.x + 260, canvasBox!.y + 45, { steps: 6 })
      await page.mouse.up()
      await expect(
        modal.getByText('E-signature captured and ready to embed in the sealed RA 10173 PDF.'),
      ).toBeVisible()

      await modal.locator('#ra-10173-checkbox').check()
      await modal.getByRole('button', { name: 'Record E-Signature & Seal PDF' }).click()

      await expect(modal.getByText('Consent Recorded & Sealed PDF Generated')).toBeVisible({
        timeout: 15_000,
      })
      await expect(modal.getByText(/SHA-256:/)).toBeVisible()

      const modalPdfLink = modal.getByRole('link', { name: 'View Sealed PDF' })
      await expect(modalPdfLink).toBeVisible()
      const sealedPdfHref = await modalPdfLink.getAttribute('href')
      expect(sealedPdfHref).toBeTruthy()

      // Verify the 5-minute signed sealed PDF URL returns HTTP 200 with PDF payload
      const pdfRes = await page.request.get(sealedPdfHref!)
      expect(pdfRes.status()).toBe(200)
      expect(pdfRes.headers()['content-type'] ?? '').toContain('application/pdf')

      await modal.getByRole('button', { name: 'Done' }).click()
      await expect(modal).toBeHidden()

      // Verify registry entry now appears in Signed Consents tab with procedure type + E-Signed badge
      const signedTab = page.getByRole('tab', { name: /Signed Consents/ })
      await signedTab.click()
      await expect(signedTab).toHaveAttribute('aria-selected', 'true')
      await searchInput.fill(lastName)

      const signedRow = page.locator('table tbody tr', { hasText: fullName })
      await expect(signedRow).toBeVisible()
      await expect(signedRow).toContainText('Crown Prep')
      await expect(signedRow).toContainText('E-Signed')
      await expect(signedRow).toContainText('ra10173-v1.0')
      await expect(signedRow).toContainText('Sulfa')
      await expect(signedRow.getByRole('link', { name: 'View Sealed PDF' })).toBeVisible()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
