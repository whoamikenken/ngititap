import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError, apiRequest, registerUnauthorizedHandler } from '../api'
import {
  formatAuditActionLabel,
  formatPhpCentavos,
  formatPhtDate,
  formatPhtDateTime,
  maskPhoneNumber,
} from '../formatters'
import { clinicQueryKeys } from '../queryKeys'

describe('clinicQueryKeys', () => {
  it('prefixes every key with clinic and clinicSlug for strict multi-tenant cache isolation', () => {
    const keys = clinicQueryKeys('smilecare')
    expect(keys.root).toEqual(['clinic', 'smilecare'])
    expect(keys.overview).toEqual(['clinic', 'smilecare', 'overview'])
    expect(keys.patientsList('cruz', 'exclude')).toEqual([
      'clinic',
      'smilecare',
      'patients',
      'cruz',
      'exclude',
    ])
    expect(keys.auditLogsList({ action: 'invoice.voided', page: 2 })).toEqual([
      'clinic',
      'smilecare',
      'audit-logs',
      { action: 'invoice.voided', page: 2 },
    ])
    expect(keys.patientAuditTimeline('pat-1')).toEqual([
      'clinic',
      'smilecare',
      'audit-logs',
      'patient',
      'pat-1',
    ])
  })
})

describe('formatters', () => {
  it('formats PHP centavos, PHT dates, masked PH phone numbers, and audit labels', () => {
    expect(formatPhpCentavos(125050)).toBe('₱1,250.50')
    expect(formatPhpCentavos(-5000)).toBe('-₱50.00')
    expect(formatPhpCentavos(0)).toBe('₱0.00')

    expect(maskPhoneNumber('+639171234567')).toBe('+63 917 ••• 4567')
    expect(maskPhoneNumber('09171234567')).toBe('0917 ••• 4567')
    expect(maskPhoneNumber(null)).toBe('—')

    expect(formatAuditActionLabel('patient.chart_claimed')).toBe('Patient · Chart Claimed')
    expect(formatPhtDate('2026-12-27T01:00:00Z')).toContain('2026')
    expect(formatPhtDateTime('2026-12-27T01:00:00Z')).toContain('PHT')
  })
})

describe('apiRequest global 401 unauthorized handler', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    registerUnauthorizedHandler(null)
  })

  it('invokes registered handler on 401 when a bearer token was sent, and ignores unauthenticated 401s', async () => {
    const onUnauthorized = vi.fn()
    const unsubscribe = registerUnauthorizedHandler(onUnauthorized)

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: 'Unauthenticated.' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      }),
    )

    // Unauthenticated 401 (e.g. bad login password) must NOT trigger session wipe
    await expect(
      apiRequest('/api/v1/auth/login', { method: 'POST', body: { email: 'a@b.com' } }),
    ).rejects.toBeInstanceOf(ApiRequestError)
    expect(onUnauthorized).not.toHaveBeenCalled()

    // Authenticated 401 MUST trigger registered handler
    await expect(
      apiRequest('/api/v1/patients', { token: 'revoked-token', clinicSlug: 'smilecare' }),
    ).rejects.toBeInstanceOf(ApiRequestError)
    expect(onUnauthorized).toHaveBeenCalledTimes(1)

    unsubscribe()
  })
})
