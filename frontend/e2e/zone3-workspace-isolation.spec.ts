import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'

async function getAuthToken(page: import('@playwright/test').Page): Promise<string> {
  const token = await page.evaluate(() => {
    const raw = window.sessionStorage.getItem('ngititap_auth_session_v1')
    if (!raw) return ''
    try {
      const parsed = JSON.parse(raw) as { token?: string }
      return parsed.token ?? ''
    } catch {
      return ''
    }
  })
  expect(token).toBeTruthy()
  return token
}

test.describe('Zone 3 — Staff Workspace, Allergy Alert Banner & Multi-Module Cross-Tenant Isolation', () => {
  test('@mutating SmileCare walk-in patient, inventory item, lab case, appointment & consent are completely invisible to BrightTooth', async ({
    browser,
  }) => {
    skipIfReadonly()

    const uniqueToken = `${Date.now().toString().slice(-5)}${Math.floor(Math.random() * 90 + 10)}`
    const walkInFirstName = 'IsolateTest'
    const walkInLastName = `Santos${uniqueToken}`
    // Philippine E.164 format: +639XXXXXXXXX (+63919 + 7 digits = 13 chars)
    const walkInPhone = `+63919${uniqueToken.padStart(7, '0').slice(-7)}`
    const uniqueInventoryName = `SmileCare Isolated Composite ${uniqueToken}`
    const uniqueInventorySku = `ISO-SC-${uniqueToken}`
    const uniqueLabName = `SmileCare Isolated Lab ${uniqueToken}`
    const uniqueApptNote = `SmileCare Isolated Appt ${uniqueToken}`

    let createdPatientId = ''
    let createdInventoryId = ''
    let createdLabCaseId = ''

    // 1. SmileCare owner logs in and creates tenant-scoped records across Patients, Inventory, Lab Cases, Appointments, and Consents
    const smilecareContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const smilecarePage = await smilecareContext.newPage()
      const smilecareGuards = attachErrorGuards(smilecarePage)
      const smilecareCreds = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(smilecarePage, 'smilecare', smilecareCreds.email, smilecareCreds.password)
      await expect(smilecarePage.locator('header')).toContainText('SmileCare Dental Studio')
      await expect(
        smilecarePage.getByRole('heading', { name: 'Operations Overview' }),
      ).toBeVisible()

      const moduleNav = smilecarePage.getByRole('navigation', {
        name: 'Clinic Workspace Modules',
      })

      // 1a. Create walk-in patient with life-threatening allergies via UI
      await moduleNav.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(
        smilecarePage.getByRole('heading', { name: 'Patients & Charts' }),
      ).toBeVisible()

      await smilecarePage.getByRole('button', { name: 'New Walk-In Patient' }).click()
      const walkInForm = smilecarePage.locator('form').filter({ hasText: 'New Walk-In Patient' })
      await walkInForm.getByPlaceholder('First Name *').fill(walkInFirstName)
      await walkInForm.getByPlaceholder('Last Name *').fill(walkInLastName)
      await walkInForm.getByPlaceholder('Mobile (+639… or 09…) *').fill(walkInPhone)
      await walkInForm.getByLabel('Birthdate').fill('1988-03-14')
      await walkInForm
        .getByPlaceholder('Life-Threatening Allergies (comma-separated, e.g. Penicillin, Latex)')
        .fill('Penicillin, Lidocaine')

      const createPatientPromise = smilecarePage.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patients') &&
          !res.url().includes('/consents') &&
          res.request().method() === 'POST',
      )
      await walkInForm.getByRole('button', { name: 'Create Walk-In Chart' }).click()
      const createPatientRes = await createPatientPromise
      expect(createPatientRes.status()).toBe(201)
      const createPatientJson = (await createPatientRes.json()) as {
        patient?: { id?: string }
      }
      createdPatientId = createPatientJson.patient?.id ?? ''
      expect(createdPatientId).toBeTruthy()

      await expect(
        smilecarePage.getByText(`Created walk-in chart for ${walkInFirstName} ${walkInLastName}.`),
      ).toBeVisible()

      // Persistent red AllergyAlertBanner must render on the patient's chart
      const allergyAlert = smilecarePage
        .getByRole('alert')
        .filter({ hasText: 'Life-Threatening Allergy Alert' })
      await expect(allergyAlert).toBeVisible()
      await expect(allergyAlert).toContainText('Penicillin · Lidocaine')
      await expect(allergyAlert).toHaveClass(/bg-red-600/)

      // 1b. Create SmileCare-scoped inventory item, lab case, appointment, and RA 10173 consent via authenticated tenant API
      const smilecareToken = await getAuthToken(smilecarePage)
      const smilecareOrigin = new URL(smilecarePage.url()).origin
      const smilecareHeaders = {
        Authorization: `Bearer ${smilecareToken}`,
        'X-Clinic-Slug': 'smilecare',
        Accept: 'application/json',
        'Content-Type': 'application/json',
      }

      const invRes = await smilecarePage.request.post(`${smilecareOrigin}/api/v1/inventory`, {
        headers: smilecareHeaders,
        data: {
          name: uniqueInventoryName,
          sku: uniqueInventorySku,
          category: 'consumable',
          unit: 'syringe',
          quantity_on_hand: 10,
          reorder_level: 3,
          unit_cost_centavos: 125000,
        },
      })
      expect(invRes.status()).toBe(201)
      const invJson = (await invRes.json()) as { item?: { id?: string } }
      createdInventoryId = invJson.item?.id ?? ''
      expect(createdInventoryId).toBeTruthy()

      const labRes = await smilecarePage.request.post(`${smilecareOrigin}/api/v1/lab-cases`, {
        headers: smilecareHeaders,
        data: {
          patient_id: createdPatientId,
          lab_name: uniqueLabName,
          case_type: 'Zirconia Crown',
          tooth_fdi: 16,
          shade: 'A2',
          status: 'ordered',
          lab_fee_centavos: 450000,
        },
      })
      expect(labRes.status()).toBe(201)
      const labJson = (await labRes.json()) as { lab_case?: { id?: string } }
      createdLabCaseId = labJson.lab_case?.id ?? ''
      expect(createdLabCaseId).toBeTruthy()

      const daysAhead = 40 + (Number(uniqueToken.slice(-3)) % 30)
      const startAt = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000)
      const endAt = new Date(startAt.getTime() + 45 * 60 * 1000)
      const apptRes = await smilecarePage.request.post(`${smilecareOrigin}/api/v1/appointments`, {
        headers: smilecareHeaders,
        data: {
          patient_id: createdPatientId,
          visit_type: 'appointment',
          scheduled_start: startAt.toISOString(),
          scheduled_end: endAt.toISOString(),
          chair_label: `IsoChair-${uniqueToken.slice(-4)}`,
          notes: uniqueApptNote,
        },
      })
      expect(apptRes.status()).toBe(201)

      const consentRes = await smilecarePage.request.post(
        `${smilecareOrigin}/api/v1/patients/${encodeURIComponent(createdPatientId)}/consents`,
        {
          headers: smilecareHeaders,
          data: {
            ra_10173_privacy_consent: true,
            consent_version: 'ra10173-v1.0',
          },
        },
      )
      expect(consentRes.status()).toBe(201)

      // Confirm SmileCare sees its own newly created inventory item & lab case in the UI
      await moduleNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()
      await expect(smilecarePage.getByText(uniqueInventoryName).first()).toBeVisible()
      await smilecarePage.getByRole('tab', { name: /Dental Lab Cases/ }).click()
      await expect(smilecarePage.getByText(uniqueLabName).first()).toBeVisible()

      smilecareGuards.assertClean()

      // Sign out cleanly
      await smilecarePage.getByRole('button', { name: 'Sign Out' }).click()
      await expect(smilecarePage).not.toHaveURL(/\/app/)
    } finally {
      await smilecareContext.close()
    }

    // 2. BrightTooth owner logs in from a fresh context and proves ALL SmileCare records are invisible (UI + API)
    const brighttoothContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const brighttoothPage = await brighttoothContext.newPage()
      const brighttoothGuards = attachErrorGuards(brighttoothPage)
      const brighttoothCreds = getDemoCredentials('owner', 'brighttooth')

      await loginToClinic(
        brighttoothPage,
        'brighttooth',
        brighttoothCreds.email,
        brighttoothCreds.password,
      )
      await expect(brighttoothPage.locator('header')).toContainText('BrightTooth Family & Braces')
      await expect(
        brighttoothPage.getByRole('heading', { name: 'Operations Overview' }),
      ).toBeVisible()

      const btNav = brighttoothPage.getByRole('navigation', { name: 'Clinic Workspace Modules' })

      // 2a. Patients & Charts UI search must return 0 matches for SmileCare's walk-in patient
      await btNav.getByRole('button', { name: 'Patients & Charts', exact: true }).click()
      await expect(
        brighttoothPage.getByRole('heading', { name: 'Patients & Charts' }),
      ).toBeVisible()

      const searchResponsePromise = brighttoothPage.waitForResponse(
        (res) =>
          res.url().includes('/api/v1/patients') &&
          res.url().includes(encodeURIComponent(walkInLastName)) &&
          res.status() === 200,
      )
      await brighttoothPage.getByLabel('Search patients').fill(walkInLastName)
      await searchResponsePromise

      await expect(
        brighttoothPage.getByText('No patient charts match your current filter.'),
      ).toBeVisible()
      await expect(brighttoothPage.locator('body')).not.toContainText(walkInLastName)

      // 2b. Inventory & Lab Tracking UI must not show SmileCare's inventory item or lab case
      await btNav.getByRole('button', { name: 'Inventory & Lab Tracking' }).click()
      await expect(
        brighttoothPage.getByRole('heading', { name: 'Inventory & Lab Tracking' }),
      ).toBeVisible()
      await expect(brighttoothPage.locator('body')).not.toContainText(uniqueInventoryName)
      await expect(brighttoothPage.locator('body')).not.toContainText(uniqueInventorySku)

      await brighttoothPage.getByRole('tab', { name: /Dental Lab Cases/ }).click()
      await expect(brighttoothPage.locator('body')).not.toContainText(uniqueLabName)

      // 2c. Digital Consent & Intake UI must not show SmileCare's consented walk-in patient
      await btNav.getByRole('button', { name: 'Digital Consent & Intake' }).click()
      await expect(
        brighttoothPage.getByRole('heading', { name: 'Digital Consent & Intake' }),
      ).toBeVisible()
      await expect(brighttoothPage.locator('body')).not.toContainText(walkInLastName)

      // 2d. Direct API queries under BrightTooth tenant context must return ZERO SmileCare records
      const btToken = await getAuthToken(brighttoothPage)
      const btOrigin = new URL(brighttoothPage.url()).origin
      const btHeaders = {
        Authorization: `Bearer ${btToken}`,
        'X-Clinic-Slug': 'brighttooth',
        Accept: 'application/json',
      }

      const [btInvRes, btLabRes, btApptRes, btConsentRes] = await Promise.all([
        brighttoothPage.request.get(
          `${btOrigin}/api/v1/inventory?q=${encodeURIComponent(uniqueInventorySku)}`,
          { headers: btHeaders },
        ),
        brighttoothPage.request.get(
          `${btOrigin}/api/v1/lab-cases?q=${encodeURIComponent(uniqueLabName)}`,
          { headers: btHeaders },
        ),
        brighttoothPage.request.get(`${btOrigin}/api/v1/appointments`, { headers: btHeaders }),
        brighttoothPage.request.get(
          `${btOrigin}/api/v1/consents?q=${encodeURIComponent(walkInLastName)}`,
          { headers: btHeaders },
        ),
      ])

      expect(btInvRes.status()).toBe(200)
      expect(btLabRes.status()).toBe(200)
      expect(btApptRes.status()).toBe(200)
      expect(btConsentRes.status()).toBe(200)

      const btInvText = await btInvRes.text()
      const btLabText = await btLabRes.text()
      const btApptText = await btApptRes.text()
      const btConsentText = await btConsentRes.text()

      expect(btInvText).not.toContain(uniqueInventoryName)
      expect(btInvText).not.toContain(createdInventoryId)
      expect(btLabText).not.toContain(uniqueLabName)
      expect(btLabText).not.toContain(createdLabCaseId)
      expect(btApptText).not.toContain(uniqueApptNote)
      expect(btApptText).not.toContain(createdPatientId)
      expect(btConsentText).not.toContain(walkInLastName)
      expect(btConsentText).not.toContain(createdPatientId)

      brighttoothGuards.assertClean()
    } finally {
      await brighttoothContext.close()
    }
  })
})
