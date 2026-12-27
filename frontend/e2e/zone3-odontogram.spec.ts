import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { IS_PROD_READONLY, clinicUrl } from './helpers/tenantUrl'

test.describe('Zone 3 — 5-Surface FDI Odontogram', () => {
  test('@mutating Mark M/O/D/B/L tooth surfaces with clinical conditions, save, reload, and verify persistence in Light & Dark Mode', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const uniqueTag = Date.now().toString(36)

    const surfaceEntries = [
      {
        toothFdi: 16,
        surfaceLabel: 'Mesial',
        conditionLabel: 'Caries',
        note: `E2E M caries #16 ${uniqueTag}`,
      },
      {
        toothFdi: 16,
        surfaceLabel: 'Occlusal / Incisal',
        conditionLabel: 'Composite Filling',
        note: `E2E O composite #16 ${uniqueTag}`,
      },
      {
        toothFdi: 26,
        surfaceLabel: 'Distal',
        conditionLabel: 'Fracture',
        note: `E2E D fracture #26 ${uniqueTag}`,
      },
      {
        toothFdi: 26,
        surfaceLabel: 'Buccal / Facial',
        conditionLabel: 'Sealant',
        note: `E2E B sealant #26 ${uniqueTag}`,
      },
      {
        toothFdi: 26,
        surfaceLabel: 'Lingual / Palatal',
        conditionLabel: 'Amalgam Filling',
        note: `E2E L amalgam #26 ${uniqueTag}`,
      },
    ] as const

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const workspaceScope = page.locator('.hc-workspace-scope')
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: '5-Surface FDI Odontogram' }).click()
      await expect(
        page.getByRole('heading', { name: '5-Surface FDI Odontogram' }),
      ).toBeVisible()

      // Record all 5 anatomical surfaces (M, O, D, B, L) via interactive ToothSurfaceDiagram SVG polygons
      for (const entry of surfaceEntries) {
        const surfaceSvgBtn = page.locator(
          `[role="button"][aria-label^="Tooth ${entry.toothFdi} (FDI ${entry.toothFdi}) — ${entry.surfaceLabel}:"]`,
        )
        await expect(surfaceSvgBtn).toBeVisible()
        await surfaceSvgBtn.click()

        await page
          .getByRole('button', { name: entry.conditionLabel, exact: true })
          .click()
        await page.fill('#odontogram_notes', entry.note)
        await page.getByRole('button', { name: 'Record Odontogram Finding' }).click()

        await expect(page.getByText(entry.note)).toBeVisible()
      }

      // Add selected tooth from Tooth Inspector to Treatment Plan via modal
      const planTitle = `E2E Odontogram Plan ${uniqueTag}`
      await page.getByRole('button', { name: 'Add to Treatment Plan' }).click()
      const addToPlanModal = page.locator('[role="dialog"][aria-labelledby="add-to-plan-modal-title"]')
      await expect(addToPlanModal).toBeVisible()
      await addToPlanModal.locator('#odo_plan_title').fill(planTitle)
      await addToPlanModal
        .locator('#odo_plan_procedure')
        .fill(`Composite Restoration #26 ${uniqueTag}`)
      await addToPlanModal.locator('#odo_plan_phase').fill('1')
      await addToPlanModal.locator('#odo_plan_fee').fill('3200.00')
      await addToPlanModal
        .locator('#odo_plan_notes')
        .fill(`Created from odontogram inspector ${uniqueTag}`)
      await addToPlanModal.getByRole('button', { name: 'Save to Plan' }).click()
      await expect(addToPlanModal).toBeHidden()
      await expect(page.getByText(planTitle)).toBeVisible()

      // Save Chart Snapshot via modal and verify snapshot history entry
      const snapshotLabel = `E2E Chart Snapshot ${uniqueTag}`
      const snapshotNotes = `Baseline odontogram snapshot ${uniqueTag}`
      await page.getByRole('button', { name: 'Save Chart Snapshot' }).click()
      const snapshotModal = page.locator('[role="dialog"][aria-labelledby="save-snapshot-modal-title"]')
      await expect(snapshotModal).toBeVisible()
      await snapshotModal.locator('#odo_snapshot_label').fill(snapshotLabel)
      await snapshotModal.locator('#odo_snapshot_notes').fill(snapshotNotes)
      await snapshotModal.getByRole('button', { name: 'Save Snapshot' }).click()
      await expect(snapshotModal).toBeHidden()

      const snapshotsSection = page.locator('section[aria-label="Chart Snapshots History"]')
      await expect(snapshotsSection).toBeVisible()
      await expect(snapshotsSection.getByText(snapshotLabel)).toBeVisible()
      await expect(snapshotsSection.getByText(snapshotNotes)).toBeVisible()

      // Reload page and verify persistence in Light Mode
      await page.goto(clinicUrl('smilecare', '/app'))
      await moduleNav.getByRole('button', { name: '5-Surface FDI Odontogram' }).click()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')

      for (const entry of surfaceEntries) {
        await expect(page.getByText(entry.note)).toBeVisible()
        await expect(
          page.locator(
            `[role="button"][aria-label="Tooth ${entry.toothFdi} (FDI ${entry.toothFdi}) — ${entry.surfaceLabel}: ${entry.conditionLabel}"]`,
          ),
        ).toBeVisible()
      }
      await expect(
        page.locator('section[aria-label="Chart Snapshots History"]').getByText(snapshotLabel),
      ).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // Toggle Dark Mode and verify odontogram persistence & visual integrity
      await page.getByRole('button', { name: 'Switch to dark mode' }).click()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'dark')

      for (const entry of surfaceEntries) {
        await expect(page.getByText(entry.note)).toBeVisible()
        await expect(
          page.locator(
            `[role="button"][aria-label="Tooth ${entry.toothFdi} (FDI ${entry.toothFdi}) — ${entry.surfaceLabel}: ${entry.conditionLabel}"]`,
          ),
        ).toBeVisible()
      }
      await assertNoHorizontalOverflow(page)

      // Restore light mode for cleanliness
      await page.getByRole('button', { name: 'Switch to light mode' }).click()
      await expect(workspaceScope).toHaveAttribute('data-workspace-theme', 'light')

      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
