import { expect, test } from '@playwright/test'
import {
  DESKTOP_VIEWPORT,
  assertNoHorizontalOverflow,
  attachErrorGuards,
  getDemoCredentials,
  loginToClinic,
  skipIfReadonly,
} from './helpers/auth'
import { clinicUrl } from './helpers/tenantUrl'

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

test.describe('Zone 3 — Dentists & Roster, Staff Invites & Landing Page Builder', () => {
  test('Roster Specialty Filter Pills & Landing Builder Live Public Booking Landing Preview @prod-smoke', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })

      // 1. Dentists & Roster — verify Specialty Filter Pills
      await moduleNav.getByRole('button', { name: 'Dentists & Roster' }).click()
      await expect(page.getByRole('heading', { name: 'Dentists & Roster' })).toBeVisible()

      const specialtyGroup = page.getByRole('group', { name: 'Filter by specialty' })
      await expect(specialtyGroup).toBeVisible()
      const allPill = specialtyGroup.getByRole('button', { name: 'All', exact: true })
      const generalPill = specialtyGroup.getByRole('button', { name: 'General', exact: true })
      const surgeryPill = specialtyGroup.getByRole('button', { name: 'Oral Surgery', exact: true })
      const orthoPill = specialtyGroup.getByRole('button', { name: 'Orthodontics', exact: true })
      await expect(allPill).toHaveAttribute('aria-pressed', 'true')
      await expect(generalPill).toBeVisible()
      await expect(surgeryPill).toBeVisible()
      await expect(orthoPill).toBeVisible()

      await generalPill.click()
      await expect(generalPill).toHaveAttribute('aria-pressed', 'true')
      await allPill.click()
      await expect(allPill).toHaveAttribute('aria-pressed', 'true')
      await expect(page.getByText('Dr. Marco Alvarez, DMD').first()).toBeVisible()
      await assertNoHorizontalOverflow(page)

      // 2. Settings / Landing Builder — verify Live Public Booking Landing Preview pane
      await moduleNav.getByRole('button', { name: 'Settings / Landing Builder' }).click()
      await expect(page.getByRole('tab', { name: 'Landing Page Builder' })).toHaveAttribute(
        'aria-selected',
        'true',
      )

      const previewPane = page.getByRole('complementary', {
        name: 'Public Booking Landing Preview',
      })
      await expect(previewPane).toBeVisible()
      await expect(previewPane).toContainText('Public Booking Landing Preview')
      await expect(previewPane).toContainText('Live')
      await expect(previewPane).toContainText('smilecare.ngititap.ph')
      await expect(previewPane).toContainText('Book an Appointment')
      await assertNoHorizontalOverflow(page)

      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('Dentists & Roster: edit PRC license, specialty, commission bps, chair assignment, and weekly availability (restored in cleanup) @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    let ownerToken: string | null = null
    let targetMembershipId: string | null = null
    let originalProfile: Record<string, unknown> | null = null
    let page: import('@playwright/test').Page | null = null

    try {
      page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      await loginToClinic(page, 'smilecare', owner.email, owner.password)
      ownerToken = await getSessionToken(page)

      // Capture Dr. Marco Alvarez's exact original membership payload for deterministic cleanup
      const staffSnapshot = await page.evaluate(async (token) => {
        const res = await fetch('/api/v1/clinic/staff', {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Clinic-Slug': 'smilecare',
            Accept: 'application/json',
          },
        })
        if (!res.ok) throw new Error(`Failed to fetch staff: ${res.status}`)
        return (await res.json()) as {
          data: Array<{
            id: string
            role: string
            is_active: boolean
            prc_license_number: string | null
            specialty: string | null
            commission_rate_bps: number
            chair_assignment: string | null
            availability_json: Array<{ day: string; start: string; end: string }>
            user?: { email?: string; name?: string }
          }>
        }
      }, ownerToken)

      const marco = staffSnapshot.data.find((m) => m.user?.email === 'dentist@smilecare.com')
      expect(marco).toBeTruthy()
      targetMembershipId = marco!.id
      originalProfile = {
        role: marco!.role,
        is_active: marco!.is_active,
        prc_license_number: marco!.prc_license_number,
        specialty: marco!.specialty,
        commission_rate_bps: marco!.commission_rate_bps,
        chair_assignment: marco!.chair_assignment,
        availability_json: marco!.availability_json,
      }

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Dentists & Roster' }).click()
      await expect(page.getByRole('heading', { name: 'Dentists & Roster' })).toBeVisible()

      const marcoCard = page.locator('article', { hasText: 'Dr. Marco Alvarez, DMD' })
      await expect(marcoCard).toBeVisible()
      await marcoCard.getByRole('button', { name: 'Edit Profile' }).click()

      const editDialog = page.getByRole('dialog', { name: 'Edit Practitioner Profile' })
      await expect(editDialog).toBeVisible()

      await editDialog.getByLabel('PRC License #').fill('PRC-0099881')
      await editDialog.getByLabel('Specialty').fill('Endodontics & Microsurgery')
      await editDialog.getByLabel('Commission Rate (%)').fill('35')
      await editDialog.getByLabel('Chair Assignment').fill('Chair 3')
      await editDialog.getByRole('button', { name: 'Add Shift' }).click()

      await editDialog.getByRole('button', { name: 'Save Profile Changes' }).click()
      await expect(editDialog).toBeHidden()

      await expect(marcoCard).toContainText('PRC-0099881')
      await expect(marcoCard).toContainText('Endodontics & Microsurgery')
      await expect(marcoCard).toContainText('35%')
      await expect(marcoCard).toContainText('Chair 3')

      // Reload and verify persistence
      await page.reload()
      await page
        .getByRole('navigation', { name: 'Clinic Workspace Modules' })
        .getByRole('button', { name: 'Dentists & Roster' })
        .click()
      const reloadedMarcoCard = page.locator('article', { hasText: 'Dr. Marco Alvarez, DMD' })
      await expect(reloadedMarcoCard).toContainText('PRC-0099881')
      await expect(reloadedMarcoCard).toContainText('Chair 3')

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      if (page && ownerToken && targetMembershipId && originalProfile) {
        await page
          .evaluate(
            async ({ token, membershipId, body }) => {
              await fetch(`/api/v1/clinic/staff/${membershipId}`, {
                method: 'PATCH',
                headers: {
                  Authorization: `Bearer ${token}`,
                  'X-Clinic-Slug': 'smilecare',
                  'Content-Type': 'application/json',
                  Accept: 'application/json',
                },
                body: JSON.stringify(body),
              })
            },
            { token: ownerToken, membershipId: targetMembershipId, body: originalProfile },
          )
          .catch(() => {})
      }
      await context.close()
    }
  })

  test('StaffRosterPanel: verify staff invite flow & last-active-owner 422 guard @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    try {
      const page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6)
      const inviteName = `E2E Receptionist ${runId}`
      const inviteEmail = `e2e.staff.${runId}@smilecare.test`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)
      const ownerToken = await getSessionToken(page)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Settings / Landing Builder' }).click()
      await page.getByRole('tab', { name: 'Staff Roster & Invites' }).click()
      await expect(page.getByRole('heading', { name: 'Clinic Staff Roster' })).toBeVisible()

      // 1. UI last-active-owner protection check
      await expect(page.getByText(/Protected: last active clinic owner/i)).toBeVisible()
      const ownerSelect = page.getByLabel('Role for Dr. Maria Santos, DMD')
      await expect(ownerSelect).toBeDisabled()

      // 2. API-level last-active-owner 422 guard check
      const lastOwnerStatus = await page.evaluate(async (token) => {
        const listRes = await fetch('/api/v1/clinic/staff', {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Clinic-Slug': 'smilecare',
            Accept: 'application/json',
          },
        })
        const listJson = (await listRes.json()) as {
          data: Array<{ id: string; role: string; is_active: boolean }>
        }
        const activeOwner = listJson.data.find((m) => m.role === 'owner' && m.is_active)
        if (!activeOwner) return 0

        const patchRes = await fetch(`/api/v1/clinic/staff/${activeOwner.id}`, {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Clinic-Slug': 'smilecare',
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ is_active: false }),
        })
        return patchRes.status
      }, ownerToken)
      expect(lastOwnerStatus).toBe(422)

      // 3. Invite a new staff member via StaffRosterPanel
      await page.locator('#staff_invite_name').fill(inviteName)
      await page.locator('#staff_invite_email').fill(inviteEmail)
      await page.locator('#staff_invite_role').selectOption('receptionist')
      await page.locator('#staff_invite_phone').fill('09175551234')
      await page.getByRole('button', { name: 'Send Staff Invite' }).click()

      const credsBanner = page.getByRole('region', { name: 'Temporary staff credentials' })
      await expect(credsBanner).toBeVisible()
      await expect(credsBanner).toContainText(inviteEmail)
      await expect(page.getByText(inviteName).first()).toBeVisible()

      // Clean up by deactivating the newly invited E2E staff member
      const invitedRow = page.locator('section div.divide-y > div', { hasText: inviteEmail })
      await expect(invitedRow).toBeVisible()
      await invitedRow.getByRole('button', { name: 'Deactivate' }).click()
      await expect(invitedRow).toContainText('Inactive')

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      await context.close()
    }
  })

  test('LandingBuilderPanel: update clinic landing subtitle/copy + Custom Dynamic Section, verify Live Preview & Zone 1 cache-busted update, and restore in finally @mutating', async ({
    browser,
  }) => {
    skipIfReadonly()
    const context = await browser.newContext({ viewport: DESKTOP_VIEWPORT })

    let page: import('@playwright/test').Page | null = null
    let originalSubtitle: string | null = null
    let customSectionTitle: string | null = null
    let didMutate = false

    try {
      page = await context.newPage()
      const guards = attachErrorGuards(page)
      const owner = getDemoCredentials('owner', 'smilecare')
      const runId = Date.now().toString(36).slice(-6)
      const updatedSubtitle = `E2E Cache-Busted Subtitle ${runId} — gentle digital dentistry in Makati.`
      customSectionTitle = `E2E Safety Protocol ${runId}`

      await loginToClinic(page, 'smilecare', owner.email, owner.password)

      const moduleNav = page.getByRole('navigation', { name: 'Clinic Workspace Modules' })
      await moduleNav.getByRole('button', { name: 'Settings / Landing Builder' }).click()
      await expect(
        page.getByRole('tab', { name: 'Landing Page Builder' }),
      ).toHaveAttribute('aria-selected', 'true')

      const subtitleInput = page.locator('#landing_hero_subtitle')
      await expect(subtitleInput).toBeVisible()
      await expect(subtitleInput).not.toHaveValue('')
      originalSubtitle = await subtitleInput.inputValue()

      // Update subtitle + add a Custom Dynamic Section and verify Live Preview updates immediately
      await subtitleInput.fill(updatedSubtitle)
      await page.getByLabel('New custom section title').fill(customSectionTitle)
      await page.getByRole('button', { name: 'Add Section' }).click()

      const previewPane = page.getByRole('complementary', {
        name: 'Public Booking Landing Preview',
      })
      await expect(previewPane).toContainText(customSectionTitle)
      await expect(previewPane).toContainText(updatedSubtitle)

      await page.getByRole('button', { name: 'Save & Bust Clinic Cache' }).click()
      didMutate = true

      await expect(
        page.getByText('Landing page configuration saved and clinic Redis cache invalidated.'),
      ).toBeVisible()

      // Verify Zone 1 public landing reflects the cache-busted update immediately
      const zone1Page = await context.newPage()
      const zone1Guards = attachErrorGuards(zone1Page)
      await zone1Page.goto(clinicUrl('smilecare', '/'))
      await expect(zone1Page.getByText(updatedSubtitle).first()).toBeVisible({ timeout: 10_000 })
      await assertNoHorizontalOverflow(zone1Page)
      zone1Guards.assertClean()
      await zone1Page.close()

      await assertNoHorizontalOverflow(page)
      guards.assertClean()
    } finally {
      if (page && didMutate && originalSubtitle) {
        try {
          const subtitleInput = page.locator('#landing_hero_subtitle')
          if (await subtitleInput.isVisible()) {
            await subtitleInput.fill(originalSubtitle)
            if (customSectionTitle) {
              const removeBtn = page.getByRole('button', {
                name: `Remove custom section ${customSectionTitle}`,
              })
              if ((await removeBtn.count()) > 0) {
                await removeBtn.click()
              }
            }
            await page.getByRole('button', { name: 'Save & Bust Clinic Cache' }).click()
            await expect(
              page.getByText(
                'Landing page configuration saved and clinic Redis cache invalidated.',
              ),
            ).toBeVisible({ timeout: 10_000 })
          }
        } catch {
          // Best-effort restore
        }
      }
      await context.close()
    }
  })
})
