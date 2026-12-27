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

test.describe('Zone 3 — Treatment Plans & Private SOAP Notes RBAC', () => {
  test('@mutating Owner creates phased treatment plan + private SOAP note; Patient and Receptionist are blocked from SOAP notes in UI and API (403 / zero leak)', async ({
    browser,
    request,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const uniqueTag = Date.now().toString(36)
    const planTitle = `E2E Phased Rehab ${uniqueTag}`
    const secretSoapMarker = `PRIVATE-SOAP-${uniqueTag}`
    const receptionistEmail = `e2e-recept-${uniqueTag}@smilecare.com`
    const receptionistPassword = 'Password123!'

    let clarissaPatientId = ''

    // 1. Owner creates a phased treatment plan and a private SOAP note for Clarissa Mendoza
    const ownerContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const page = await ownerContext.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Treatment Plans' }).click()
      await expect(page.getByRole('heading', { name: 'Treatment Plans', exact: true })).toBeVisible()

      // Select Clarissa Mendoza (linked to patient@smilecare.com)
      const patientPicker = page.locator('#clinical_patient_picker')
      await expect(patientPicker).toBeVisible()
      const clarissaOption = patientPicker.locator('option', { hasText: /Mendoza, Clarissa/i })
      clarissaPatientId = (await clarissaOption.getAttribute('value')) ?? ''
      expect(clarissaPatientId).toBeTruthy()
      await patientPicker.selectOption(clarissaPatientId)

      // Create phased treatment plan (Phase 1 + Phase 2)
      await page.getByRole('button', { name: 'New Treatment Plan' }).click()
      await page.fill('#tp_title', planTitle)
      await page.fill('#tp_notes', `Phased clinical care ${uniqueTag}`)

      await page.getByLabel('Phase number for row 1').fill('1')
      await page.getByLabel('FDI tooth for row 1').fill('16')
      await page.getByLabel('Procedure code for row 1').fill('D2391')
      await page
        .getByLabel('Procedure description for row 1')
        .fill('Composite Restoration #16')
      await page.getByLabel('Estimated PHP cost for row 1').fill('2500.00')

      await page.getByRole('button', { name: 'Add Row' }).click()
      await page.getByLabel('Phase number for row 2').fill('2')
      await page.getByLabel('FDI tooth for row 2').fill('16')
      await page.getByLabel('Procedure code for row 2').fill('D2740')
      await page.getByLabel('Procedure description for row 2').fill('Zirconia Crown #16')
      await page.getByLabel('Estimated PHP cost for row 2').fill('12000.00')

      await page.getByRole('button', { name: 'Save Treatment Plan' }).click()
      await expect(page.getByText(`Created treatment plan "${planTitle}".`)).toBeVisible()
      await expect(page.getByRole('heading', { name: planTitle })).toBeVisible()
      await expect(page.getByText('₱14,500.00').first()).toBeVisible()

      // Send procedure-specific consent from the created treatment plan card
      const createdPlanCard = page.locator('article').filter({ hasText: planTitle })
      await createdPlanCard.getByRole('button', { name: 'Send Consent' }).click()
      await expect(createdPlanCard.getByRole('button', { name: /Consent Sent/i })).toBeVisible()
      await expect(page.getByRole('status')).toContainText(planTitle)

      // Issue Post-Procedure Care & Rx packet via clinician modal
      const carePacketTitle = `E2E Care & Rx ${uniqueTag}`
      await page.getByRole('button', { name: 'Issue Care & Rx' }).click()
      const careModal = page.locator('[role="dialog"][aria-labelledby="issue-care-rx-title"]')
      await expect(careModal).toBeVisible()
      await careModal.locator('#care_procedure_title').fill(carePacketTitle)
      await careModal.locator('#care_tooth_fdi').fill('16')
      await careModal.getByLabel('Medication name 1').fill('Mefenamic Acid')
      await careModal.getByLabel('Medication dosage 1').fill('500 mg')
      await careModal.getByLabel('Medication frequency 1').fill('Every 8 hours')
      await careModal.getByLabel('Medication duration 1').fill('3 days')
      await careModal.getByLabel('Instruction title 1').fill('Soft Diet')
      await careModal
        .getByLabel('Instruction detail 1')
        .fill('Avoid chewing hard food on upper right for 24 hours.')
      await careModal.locator('#care_packet_notes').fill('Contact clinic if pain persists.')
      await careModal.getByRole('button', { name: 'Issue Care & Rx Packet' }).click()
      await expect(careModal).toBeHidden()
      await expect(page.getByRole('status')).toContainText(carePacketTitle)

      // Switch to Private SOAP Notes tab and create a private SOAP note
      await page.getByRole('tab', { name: 'Private SOAP Notes' }).click()
      await page.getByRole('button', { name: 'New SOAP Note' }).click()
      await page.fill('#soap_subjective', `${secretSoapMarker} — Cold sensitivity on #16`)
      await page.fill('#soap_objective', `${secretSoapMarker} — Deep mesial caries`)
      await page.fill('#soap_assessment', `${secretSoapMarker} — Reversible pulpitis`)
      await page.fill('#soap_plan', `${secretSoapMarker} — Composite restoration & crown`)
      await page.getByRole('button', { name: 'Record SOAP Note' }).click()

      await expect(page.getByText('Private SOAP note recorded.')).toBeVisible()
      await expect(
        page.getByText(`${secretSoapMarker} — Cold sensitivity on #16`),
      ).toBeVisible()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await ownerContext.close()
    }

    // Helper: authenticate via API to run strict server-side RBAC assertions
    async function apiLogin(email: string, password: string): Promise<string> {
      const res = await request.post(clinicUrl('smilecare', '/api/v1/auth/login'), {
        headers: { Accept: 'application/json', 'X-Clinic-Slug': 'smilecare' },
        data: { email, password },
      })
      expect(res.status()).toBe(200)
      const json = (await res.json()) as { token: string }
      expect(json.token).toBeTruthy()
      return json.token
    }

    // 2. Verify Patient (`patient@smilecare.com`) cannot see SOAP notes in UI or API (403 / zero leak)
    const patientCreds = getDemoCredentials('patient', 'smilecare')
    const patientToken = await apiLogin(patientCreds.email, patientCreds.password)

    // 2a. Patient self-service treatments API returns the treatment plan with strictly ZERO SOAP data
    const patientTreatmentsRes = await request.get(
      clinicUrl('smilecare', '/api/v1/patient/me/treatments'),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${patientToken}`,
          'X-Clinic-Slug': 'smilecare',
        },
      },
    )
    expect(patientTreatmentsRes.status()).toBe(200)
    const treatmentsText = await patientTreatmentsRes.text()
    expect(treatmentsText).toContain(planTitle)
    expect(treatmentsText).not.toContain(secretSoapMarker)
    expect(treatmentsText).not.toContain('clinical_notes')

    // 2b. Patient direct clinical-notes API read & write are strictly blocked with 403
    const patientNotesGet = await request.get(
      clinicUrl('smilecare', `/api/v1/patients/${clarissaPatientId}/clinical-notes`),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${patientToken}`,
          'X-Clinic-Slug': 'smilecare',
        },
      },
    )
    expect(patientNotesGet.status()).toBe(403)

    const patientNotesPost = await request.post(
      clinicUrl('smilecare', `/api/v1/patients/${clarissaPatientId}/clinical-notes`),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${patientToken}`,
          'X-Clinic-Slug': 'smilecare',
        },
        data: {
          subjective: 'Unauthorized attempt',
          objective: 'Blocked',
          assessment: 'Blocked',
          plan: 'Blocked',
        },
      },
    )
    expect(patientNotesPost.status()).toBe(403)

    // 2c. Patient Portal UI shows treatment plan and never leaks SOAP notes
    const patientContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const page = await patientContext.newPage()
      const guards = attachErrorGuards(page)
      await loginToClinic(page, 'smilecare', patientCreds.email, patientCreds.password)

      const treatmentsTab = page
        .getByRole('button', { name: /Treatment History|Treatments/i })
        .first()
      await treatmentsTab.click()
      await expect(page.getByText(planTitle)).toBeVisible()

      const bodyText = await page.locator('body').innerText()
      expect(bodyText).not.toContain(secretSoapMarker)

      guards.assertClean()
    } finally {
      await patientContext.close()
    }

    // 3. Invite a Receptionist via Owner API and verify Receptionist is blocked from private SOAP notes in UI and API
    const ownerCreds = getDemoCredentials('owner', 'smilecare')
    const ownerToken = await apiLogin(ownerCreds.email, ownerCreds.password)

    const inviteRes = await request.post(clinicUrl('smilecare', '/api/v1/clinic/staff/invite'), {
      headers: {
        Accept: 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'X-Clinic-Slug': 'smilecare',
      },
      data: {
        name: `E2E Receptionist ${uniqueTag}`,
        email: receptionistEmail,
        phone: '+639175558899',
        role: 'receptionist',
        password: receptionistPassword,
      },
    })
    expect([200, 201]).toContain(inviteRes.status())

    // 3a. Receptionist API read & write on clinical-notes must return 403
    const receptionistToken = await apiLogin(receptionistEmail, receptionistPassword)
    const receptNotesGet = await request.get(
      clinicUrl('smilecare', `/api/v1/patients/${clarissaPatientId}/clinical-notes`),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${receptionistToken}`,
          'X-Clinic-Slug': 'smilecare',
        },
      },
    )
    expect(receptNotesGet.status()).toBe(403)

    const receptNotesPost = await request.post(
      clinicUrl('smilecare', `/api/v1/patients/${clarissaPatientId}/clinical-notes`),
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${receptionistToken}`,
          'X-Clinic-Slug': 'smilecare',
        },
        data: {
          subjective: 'Receptionist blocked',
          objective: 'Blocked',
          assessment: 'Blocked',
          plan: 'Blocked',
        },
      },
    )
    expect(receptNotesPost.status()).toBe(403)

    // 3b. Receptionist UI hides Private SOAP Notes tab and shows locked indicator
    const receptContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    try {
      const page = await receptContext.newPage()
      const guards = attachErrorGuards(page)
      await loginToClinic(page, 'smilecare', receptionistEmail, receptionistPassword)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Treatment Plans' }).click()
      await expect(page.getByRole('heading', { name: 'Treatment Plans', exact: true })).toBeVisible()

      await page.locator('#clinical_patient_picker').selectOption(clarissaPatientId)
      await expect(page.getByRole('heading', { name: planTitle })).toBeVisible()
      await expect(page.getByText('SOAP Notes (Clinical Only)')).toBeVisible()
      await expect(page.getByRole('tab', { name: 'Private SOAP Notes' })).toHaveCount(0)

      const receptBody = await page.locator('body').innerText()
      expect(receptBody).not.toContain(secretSoapMarker)

      guards.assertClean()
    } finally {
      await receptContext.close()
    }
  })
})
