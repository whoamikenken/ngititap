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

// Valid 1×1 PNG payload for private clinical vault upload verification
const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRX0AAAAASUVORK5CYII=',
  'base64',
)

test.describe('Zone 3 — Patients & Clinical Media Gallery', () => {
  test('@mutating Walk-in creation with life-threatening allergies, full inline chart edit persistence, and private media upload + 5-min signed URL HTTP 200', async ({
    browser,
  }) => {
    skipIfReadonly()
    expect(IS_PROD_READONLY).toBe(false)

    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })
    const uniqueTag = Date.now().toString(36)
    const initialFirst = 'E2EWalkIn'
    const initialLast = `Allergy${uniqueTag}`
    const updatedFirst = 'E2EEdited'
    const updatedLast = `Persisted${uniqueTag}`
    const updatedEmail = `edited.${uniqueTag}@example.test`
    const updatedGuardian = `Elena Guardian ${uniqueTag}`
    const updatedMedicalNotes = `Controlled mild asthma; updated ${uniqueTag}`

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Patients & Charts' }).click()
      await expect(page.getByRole('heading', { name: 'Patients & Charts' })).toBeVisible()

      // 1. Create walk-in patient with life-threatening allergies
      await page.getByRole('button', { name: 'New Walk-In Patient' }).click()
      const walkInForm = page.locator('form').filter({ hasText: 'New Walk-In Patient Chart' })
      await expect(walkInForm).toBeVisible()
      await walkInForm.getByPlaceholder('First Name *').fill(initialFirst)
      await walkInForm.getByPlaceholder('Last Name *').fill(initialLast)
      await walkInForm.getByPlaceholder('Mobile (+639… or 09…) *').fill('09171239988')
      await walkInForm.getByLabel('Birthdate', { exact: true }).fill('1994-05-15')
      await walkInForm
        .getByPlaceholder('Email (optional)')
        .fill(`initial.${uniqueTag}@example.test`)
      await walkInForm.getByPlaceholder('Guardian Name (pediatric optional)').fill('Initial Guardian')
      await walkInForm
        .getByPlaceholder(/Life-Threatening Allergies/i)
        .fill('Penicillin, Lidocaine')
      await walkInForm
        .getByPlaceholder('Medical history notes (optional)')
        .fill('Initial allergy intake note')

      await walkInForm.getByRole('button', { name: 'Create Walk-In Chart' }).click()

      await expect(
        page.getByText(`Created walk-in chart for ${initialFirst} ${initialLast}.`),
      ).toBeVisible()

      // Verify persistent red AllergyAlertBanner in clinical detail panel
      const allergyAlert = page
        .getByRole('alert')
        .filter({ hasText: 'Life-Threatening Allergy Alert' })
      await expect(allergyAlert).toBeVisible()
      await expect(allergyAlert).toContainText('Penicillin')
      await expect(allergyAlert).toContainText('Lidocaine')

      // 2. Full inline patient edit flow (name, +63 phone, email, birthdate, guardian, allergies, medical history notes)
      await page.fill('#edit_first_name', updatedFirst)
      await page.fill('#edit_last_name', updatedLast)
      await page.fill('#edit_phone', '09189994455')
      await page.fill('#edit_birthdate', '1995-07-20')
      await page.fill('#edit_email', updatedEmail)
      await page.fill('#edit_allergies', 'Penicillin, Sulfa Drugs, Latex')
      await page.fill('#edit_guardian', updatedGuardian)
      await page.fill('#edit_medical_notes', updatedMedicalNotes)

      await page.getByRole('button', { name: 'Save Chart Updates' }).click()
      await expect(
        page.getByText(`Updated chart for ${updatedFirst} ${updatedLast}.`),
      ).toBeVisible()

      await expect(allergyAlert).toContainText('Sulfa Drugs')
      await expect(allergyAlert).toContainText('Latex')

      // 3. Reload and verify every edited field persisted cleanly
      await page.goto(clinicUrl('smilecare', '/app'))
      await moduleNav.getByRole('button', { name: 'Patients & Charts' }).click()
      await page.getByLabel('Search patients').fill(updatedLast)
      await page
        .getByRole('button', { name: new RegExp(`${updatedLast}, ${updatedFirst}`) })
        .click()

      await expect(
        page.getByRole('heading', { name: `${updatedFirst} ${updatedLast}` }),
      ).toBeVisible()
      await expect(page.getByText('+639189994455').first()).toBeVisible()
      await expect(page.getByText(updatedEmail).first()).toBeVisible()
      await expect(page.getByText('1995-07-20').first()).toBeVisible()
      await expect(page.getByText(updatedGuardian)).toBeVisible()
      await expect(page.locator('dd').filter({ hasText: updatedMedicalNotes })).toBeVisible()

      const reloadedAlert = page
        .getByRole('alert')
        .filter({ hasText: 'Life-Threatening Allergy Alert' })
      await expect(reloadedAlert).toContainText('Penicillin')
      await expect(reloadedAlert).toContainText('Sulfa Drugs')
      await expect(reloadedAlert).toContainText('Latex')

      // 4. Upload a private clinical attachment in PatientMediaGallery & verify 5-min signed URL returns HTTP 200
      const mediaSection = page.locator(
        'section[aria-label="Clinical Media and Sealed Consent PDFs"]',
      )
      await expect(mediaSection).toBeVisible()

      const uploadedFilename = `xray-${uniqueTag}.png`
      await mediaSection.locator('input[type="file"]').setInputFiles({
        name: uploadedFilename,
        mimeType: 'image/png',
        buffer: TINY_PNG_BUFFER,
      })

      await mediaSection.locator('select[id^="upload_category_"]').selectOption('xray')
      await mediaSection
        .locator('input[id^="upload_notes_"]')
        .fill(`Tooth 16 pre-op periapical ${uniqueTag}`)

      await mediaSection.getByRole('button', { name: 'Upload to Private Vault' }).click()
      await expect(mediaSection.getByText(new RegExp(`Uploaded ${uploadedFilename}`))).toBeVisible()

      // Verify thumbnail renders with a live signed URL that returns HTTP 200
      const uploadedCard = mediaSection.locator('article').filter({ hasText: uploadedFilename })
      await expect(uploadedCard).toBeVisible()

      const thumbImg = uploadedCard.locator(`img[alt="${uploadedFilename}"]`)
      await expect(thumbImg).toBeVisible()
      const thumbSignedUrl = await thumbImg.getAttribute('src')
      expect(thumbSignedUrl).toBeTruthy()

      const thumbRes = await page.request.get(thumbSignedUrl!)
      expect(thumbRes.status()).toBe(200)

      // Also verify minting a fresh 5-min signed URL via the "Open (5m URL)" endpoint returns HTTP 200
      const signedUrlResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes('/signed-url') &&
          res.request().method() === 'GET' &&
          res.status() === 200,
      )
      await uploadedCard.getByRole('button', { name: 'Open (5m URL)' }).click()
      const signedUrlRes = await signedUrlResponsePromise
      const signedPayload = (await signedUrlRes.json()) as {
        signed_url?: string
        ttl_seconds?: number
      }
      expect(signedPayload.signed_url).toBeTruthy()
      expect(signedPayload.ttl_seconds).toBeLessThanOrEqual(300)

      const freshDownloadRes = await page.request.get(signedPayload.signed_url!)
      expect(freshDownloadRes.status()).toBe(200)

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })
})
