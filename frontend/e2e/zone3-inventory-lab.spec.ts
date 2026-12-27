import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'

test.describe('Zone 3 — Inventory, Dental Lab & Autoclave Sterilization Tracking', () => {
  test('Autoclave Sterilization Log: renders seeded autoclave cycles and spore result badges @prod-smoke', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()
      await expect(
        page.getByRole('heading', { name: 'Inventory & Lab Tracking' }),
      ).toBeVisible()

      const sterilizationTab = page.getByRole('tab', { name: /Autoclave Sterilization Log/i })
      await sterilizationTab.click()
      await expect(sterilizationTab).toHaveAttribute('aria-selected', 'true')

      await expect(page.getByText('Total Autoclave Cycles')).toBeVisible()
      await expect(page.getByText('Spore Tests Passed')).toBeVisible()
      await expect(page.getByRole('button', { name: 'Log Autoclave Cycle' })).toBeVisible()

      // Seeded SmileCare autoclave cycles + spore result badges
      const passCycle = page.locator('article', { hasText: 'AC-2026-0142' })
      await expect(passCycle).toBeVisible()
      await expect(passCycle).toContainText('Midmark M11 UltraClave #1')
      await expect(passCycle).toContainText('134°C')
      await expect(passCycle).toContainText('30 PSI')
      await expect(passCycle).toContainText('Spore Pass')

      const pendingCycle = page.locator('article', { hasText: 'AC-2026-0143' })
      await expect(pendingCycle).toBeVisible()
      await expect(pendingCycle).toContainText('121°C')
      await expect(pendingCycle).toContainText('Pending')

      // Spore result filter check
      const sporeFilter = page.getByLabel('Filter by spore test result')
      await sporeFilter.selectOption('pass')
      await expect(passCycle).toBeVisible()
      await sporeFilter.selectOption('all')

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('Autoclave Sterilization CRUD: log new autoclave cycle via modal and soft-delete @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6).toUpperCase()
      const cycleNumber = `E2E-CYC-${runId}`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()

      const sterilizationTab = page.getByRole('tab', { name: /Autoclave Sterilization Log/i })
      await sterilizationTab.click()
      await expect(sterilizationTab).toHaveAttribute('aria-selected', 'true')

      // 1. Log a new autoclave cycle via LogAutoclaveCycleModal
      await page.getByRole('button', { name: 'Log Autoclave Cycle' }).click()
      const logDialog = page.getByRole('dialog', { name: 'Log Autoclave Cycle' })
      await expect(logDialog).toBeVisible()

      await logDialog.locator('#sterile-cycle-num').fill(cycleNumber)
      await logDialog.locator('#sterile-unit').fill('Class B Vacuum Autoclave #2')
      await logDialog.locator('#sterile-temp').fill('134')
      await logDialog.locator('#sterile-psi').fill('30')
      await logDialog.locator('#sterile-duration').fill('18')
      await logDialog.locator('#sterile-spore-result').selectOption('pass')
      await logDialog.locator('#sterile-notes').fill('E2E surgical cassette sterilization check')
      await logDialog.getByRole('button', { name: 'Save Autoclave Cycle' }).click()
      await expect(logDialog).toBeHidden()

      const createdCycle = page.locator('article', { hasText: cycleNumber })
      await expect(createdCycle).toBeVisible()
      await expect(createdCycle).toContainText('Class B Vacuum Autoclave #2')
      await expect(createdCycle).toContainText('134°C')
      await expect(createdCycle).toContainText('30 PSI')
      await expect(createdCycle).toContainText('18 min')
      await expect(createdCycle).toContainText('Spore Pass')

      // 2. Soft-delete the logged cycle
      await createdCycle
        .getByRole('button', { name: `Archive sterilization cycle ${cycleNumber}` })
        .click()
      await expect(page.locator('article', { hasText: cycleNumber })).toHaveCount(0)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('Inventory CRUD: create item, edit item, restock & consume with low-stock toggle + negative-stock guard, and soft-delete @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6)
      const itemName = `E2E Prophy Paste ${runId}`
      const updatedName = `${itemName} Mint`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()
      await expect(
        page.getByRole('heading', { name: 'Inventory & Lab Tracking' }),
      ).toBeVisible()

      // 1. Create via AddInventoryItemModal (qty 4 <= reorder 5 => starts as Low Stock)
      await page.getByRole('button', { name: 'Add Item' }).click()
      const addDialog = page.getByRole('dialog', { name: 'Add Inventory Item' })
      await expect(addDialog).toBeVisible()

      await addDialog.locator('#inv-name').fill(itemName)
      await addDialog.locator('#inv-sku').fill(`E2E-SKU-${runId}`)
      await addDialog.locator('#inv-category').selectOption('consumable')
      await addDialog.locator('#inv-unit').fill('jar')
      await addDialog.locator('#inv-unit-cost').fill('450.00')
      await addDialog.locator('#inv-qty').fill('4')
      await addDialog.locator('#inv-reorder').fill('5')
      await addDialog.locator('#inv-supplier').fill('E2E Dental Supply PH')
      await addDialog.locator('#inv-notes').fill('Created during E2E verification')
      await addDialog.getByRole('button', { name: 'Save Item' }).click()
      await expect(addDialog).toBeHidden()

      const createdRow = page.locator('table tbody tr', { hasText: itemName })
      await expect(createdRow).toBeVisible()
      await expect(createdRow).toContainText('4 jar')
      await expect(createdRow.getByText('Low Stock', { exact: true })).toBeVisible()

      // 2. Edit via EditInventoryItemModal
      await createdRow.getByRole('button', { name: `Edit ${itemName}` }).click()
      const editDialog = page.getByRole('dialog', { name: 'Edit Inventory Item' })
      await expect(editDialog).toBeVisible()

      await editDialog.locator('#edit-inv-name').fill(updatedName)
      await editDialog.locator('#edit-inv-cost').fill('500.00')
      await editDialog.getByRole('button', { name: 'Save Item Changes' }).click()
      await expect(editDialog).toBeHidden()

      const updatedRow = page.locator('table tbody tr', { hasText: updatedName })
      await expect(updatedRow).toBeVisible()

      // 3. Restock via AdjustStockModal (+6 => 10 jar > reorder 5 => Low Stock badge clears)
      await updatedRow.getByRole('button', { name: 'Adjust Stock' }).click()
      const adjustDialog = page.getByRole('dialog', { name: updatedName })
      await expect(adjustDialog).toBeVisible()

      await adjustDialog.locator('#adjust-qty').fill('6')
      await adjustDialog.locator('#adjust-reason').fill('Restock delivery DR#E2E-1')
      await adjustDialog.getByRole('button', { name: 'Add +6' }).click()
      await expect(adjustDialog).toBeHidden()

      await expect(updatedRow).toContainText('10 jar')
      await expect(updatedRow.getByText('Low Stock', { exact: true })).toHaveCount(0)

      // 4. Negative-stock guard via AdjustStockModal (attempting to consume 99 from 10 must be rejected)
      await updatedRow.getByRole('button', { name: 'Adjust Stock' }).click()
      await expect(adjustDialog).toBeVisible()

      await adjustDialog.getByRole('button', { name: 'Consume (-)' }).click()
      await adjustDialog.locator('#adjust-qty').fill('99')
      await adjustDialog.locator('#adjust-reason').fill('Over-consumption guard check')
      await adjustDialog.getByRole('button', { name: 'Deduct -99' }).click()

      await expect(adjustDialog.getByRole('alert')).toBeVisible()
      await expect(adjustDialog).toBeVisible()

      // 5. Valid consume (-6 => 4 jar <= reorder 5 => Low Stock badge returns)
      await adjustDialog.locator('#adjust-qty').fill('6')
      await adjustDialog.locator('#adjust-reason').fill('Chairside prophylaxis consumption')
      await adjustDialog.getByRole('button', { name: 'Deduct -6' }).click()
      await expect(adjustDialog).toBeHidden()

      await expect(updatedRow).toContainText('4 jar')
      await expect(updatedRow.getByText('Low Stock', { exact: true })).toBeVisible()

      // 6. Soft-delete (Archive)
      await updatedRow.getByRole('button', { name: `Archive ${updatedName}` }).click()
      await expect(page.locator('table tbody tr', { hasText: updatedName })).toHaveCount(0)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('Dental Lab Cases CRUD: create linked to patient & FDI tooth, edit, transition lifecycle (ordered -> in_production -> received -> delivered), and soft-delete @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6)
      const caseType = `Porcelain Veneer E2E ${runId}`
      const labName = `E2E Ceramic Lab ${runId}`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()

      const labCasesTab = page.getByRole('tab', { name: /Dental Lab Cases/ })
      await labCasesTab.click()
      await expect(labCasesTab).toHaveAttribute('aria-selected', 'true')

      // 1. Create via CreateLabCaseModal (linked to Clarissa Mendoza & FDI tooth #21)
      await page.getByRole('button', { name: 'New Lab Case' }).click()
      const createDialog = page.getByRole('dialog', { name: 'New Dental Lab Case' })
      await expect(createDialog).toBeVisible()

      const patientSelect = createDialog.locator('#lab-patient')
      await expect(patientSelect.locator('option', { hasText: 'Clarissa Mendoza' })).toHaveCount(1)
      const clarissaValue = await patientSelect
        .locator('option', { hasText: 'Clarissa Mendoza' })
        .getAttribute('value')
      expect(clarissaValue).toBeTruthy()
      await patientSelect.selectOption(clarissaValue!)

      await createDialog.locator('#lab-name').fill(labName)
      await createDialog.locator('#lab-case-type').fill(caseType)
      await createDialog.locator('#lab-tooth-fdi').fill('21')
      await createDialog.locator('#lab-shade').fill('BL2')
      await createDialog.locator('#lab-fee-php').fill('8500.00')
      await createDialog.locator('#lab-notes').fill('Initial E2E lab prescription')
      await createDialog.getByRole('button', { name: 'Create Lab Case' }).click()
      await expect(createDialog).toBeHidden()

      const labCard = page.locator('article', { hasText: caseType })
      await expect(labCard).toBeVisible()
      await expect(labCard).toContainText('Ordered')
      await expect(labCard).toContainText('Clarissa Mendoza')
      await expect(labCard).toContainText('#21')
      await expect(labCard).toContainText('BL2')

      // 2. Edit via EditLabCaseModal
      await labCard.getByRole('button', { name: `Edit ${caseType} for Clarissa Mendoza` }).click()
      const editDialog = page.getByRole('dialog', { name: 'Edit Dental Lab Case' })
      await expect(editDialog).toBeVisible()

      await editDialog.locator('#edit-lab-shade').fill('A1')
      await editDialog.locator('#edit-lab-notes').fill('Updated E2E occlusal clearance notes')
      await editDialog.getByRole('button', { name: 'Save Lab Case' }).click()
      await expect(editDialog).toBeHidden()

      await expect(labCard).toContainText('A1')
      await expect(labCard).toContainText('Updated E2E occlusal clearance notes')

      // 3. Lifecycle transitions: ordered -> in_production -> received -> delivered
      await labCard.getByRole('button', { name: 'Start Production' }).click()
      await expect(labCard).toContainText('In Production')

      await labCard.getByRole('button', { name: 'Mark Received' }).click()
      await expect(labCard).toContainText('Received')

      await labCard.getByRole('button', { name: 'Mark Delivered' }).click()
      await expect(labCard).toContainText('Delivered')

      // 4. Soft-delete (Archive)
      await labCard
        .getByRole('button', { name: `Archive ${caseType} for Clarissa Mendoza` })
        .click()
      await expect(page.locator('article', { hasText: caseType })).toHaveCount(0)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
