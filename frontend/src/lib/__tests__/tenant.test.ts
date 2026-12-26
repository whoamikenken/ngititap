import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getRootDomainUrl,
  isSubdomainTenantHost,
  normalizeClinicSlug,
  RESERVED_SUBDOMAINS,
  resolveClinicSlug,
  SLUG_REGEX,
  withTenantPath,
} from '../tenant'

describe('normalizeClinicSlug & RFC 1035 validation', () => {
  it('accepts valid lowercase alphanumeric slugs with internal hyphens', () => {
    expect(normalizeClinicSlug('smilecare')).toBe('smilecare')
    expect(normalizeClinicSlug('bright-tooth-2026')).toBe('bright-tooth-2026')
    expect(normalizeClinicSlug('a')).toBe('a')
    expect(normalizeClinicSlug('9')).toBe('9')
    expect(normalizeClinicSlug('  SmileCare  ')).toBe('smilecare')
  })

  it('enforces RFC 1035 63-character max label length', () => {
    const exact63 = 'a'.repeat(63)
    const tooLong64 = 'a'.repeat(64)

    expect(SLUG_REGEX.test(exact63)).toBe(true)
    expect(normalizeClinicSlug(exact63)).toBe(exact63)

    expect(SLUG_REGEX.test(tooLong64)).toBe(false)
    expect(normalizeClinicSlug(tooLong64)).toBeNull()
  })

  it('rejects leading/trailing hyphens, invalid characters, and empty inputs', () => {
    expect(normalizeClinicSlug(null)).toBeNull()
    expect(normalizeClinicSlug(undefined)).toBeNull()
    expect(normalizeClinicSlug('')).toBeNull()
    expect(normalizeClinicSlug('   ')).toBeNull()
    expect(normalizeClinicSlug('-smilecare')).toBeNull()
    expect(normalizeClinicSlug('smilecare-')).toBeNull()
    expect(normalizeClinicSlug('smile_care')).toBeNull()
    expect(normalizeClinicSlug('smile.care')).toBeNull()
    expect(normalizeClinicSlug('smile care')).toBeNull()
    expect(normalizeClinicSlug('smile/care')).toBeNull()
    expect(normalizeClinicSlug('<script>')).toBeNull()
  })
})

describe('resolveClinicSlug', () => {
  beforeEach(() => {
    window.sessionStorage.clear()
    vi.unstubAllEnvs()
  })

  afterEach(() => {
    window.sessionStorage.clear()
    vi.unstubAllEnvs()
  })

  it('prioritizes ?clinic= query param and persists it in sessionStorage', () => {
    const slug = resolveClinicSlug('?clinic=BrightTooth', 'localhost')

    expect(slug).toBe('brighttooth')
    expect(window.sessionStorage.getItem('ngititap_active_clinic_slug')).toBe('brighttooth')

    // Subsequent client-side navigation without ?clinic= keeps the sessionStorage clinic
    expect(resolveClinicSlug('', 'localhost')).toBe('brighttooth')
  })

  it('lets explicit ?clinic= query param override a subdomain host', () => {
    expect(resolveClinicSlug('?clinic=brighttooth', 'smilecare.lvh.me')).toBe('brighttooth')
    expect(window.sessionStorage.getItem('ngititap_active_clinic_slug')).toBe('brighttooth')
  })

  it('ignores invalid ?clinic= query params and falls back to subdomain or default', () => {
    expect(resolveClinicSlug('?clinic=-invalid-', 'brighttooth.lvh.me')).toBe('brighttooth')
    expect(resolveClinicSlug('?clinic=bad_slug!', 'localhost')).toBe('smilecare')
  })

  it('resolves subdomains on *.lvh.me, *.ngititap.localhost, and *.ngititap.live', () => {
    expect(resolveClinicSlug('', 'smilecare.lvh.me')).toBe('smilecare')
    expect(resolveClinicSlug('', 'brighttooth.lvh.me')).toBe('brighttooth')
    expect(resolveClinicSlug('', 'brighttooth.ngititap.localhost')).toBe('brighttooth')
    expect(resolveClinicSlug('', 'smilecare.ngititap.live')).toBe('smilecare')
    expect(resolveClinicSlug('', 'makati-dental-1.ngititap.live')).toBe('makati-dental-1')
  })

  it('does not treat apex ngititap.live or reserved subdomains as clinic slugs', () => {
    // Apex ngititap.live has first label `ngititap`, which is reserved
    expect(resolveClinicSlug('', 'ngititap.live')).toBe('smilecare')

    const requiredReserved = [
      'www',
      'api',
      'app',
      'admin',
      'ngititap',
      'mail',
      'dev',
      'staging',
    ]

    for (const sub of requiredReserved) {
      expect(RESERVED_SUBDOMAINS.has(sub)).toBe(true)
      expect(resolveClinicSlug('', `${sub}.ngititap.live`)).toBe('smilecare')
    }
  })

  it('falls back to VITE_DEFAULT_CLINIC_SLUG on localhost and IP hosts', () => {
    vi.stubEnv('VITE_DEFAULT_CLINIC_SLUG', 'brighttooth')

    expect(resolveClinicSlug('', 'localhost')).toBe('brighttooth')
    expect(resolveClinicSlug('', '127.0.0.1')).toBe('brighttooth')
    expect(resolveClinicSlug('', '192.168.1.42')).toBe('brighttooth')
    expect(resolveClinicSlug('', '::1')).toBe('brighttooth')
    expect(resolveClinicSlug('', 'ngititap.live')).toBe('brighttooth')
  })

  it('defaults to smilecare when VITE_DEFAULT_CLINIC_SLUG is empty or invalid', () => {
    vi.stubEnv('VITE_DEFAULT_CLINIC_SLUG', '')
    expect(resolveClinicSlug('', 'localhost')).toBe('smilecare')

    vi.stubEnv('VITE_DEFAULT_CLINIC_SLUG', 'invalid_slug!')
    expect(resolveClinicSlug('', '127.0.0.1')).toBe('smilecare')
  })

  it('handles sessionStorage access errors gracefully', () => {
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    const getItemSpy = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })

    expect(resolveClinicSlug('?clinic=brighttooth', 'localhost')).toBe('brighttooth')
    expect(resolveClinicSlug('', 'localhost')).toBe('smilecare')

    setItemSpy.mockRestore()
    getItemSpy.mockRestore()
  })
})

describe('isSubdomainTenantHost, getRootDomainUrl, and withTenantPath', () => {
  it('identifies tenant subdomain hosts vs localhost, IPs, and reserved hosts', () => {
    expect(isSubdomainTenantHost('smilecare.lvh.me')).toBe(true)
    expect(isSubdomainTenantHost('brighttooth.ngititap.localhost')).toBe(true)
    expect(isSubdomainTenantHost('smilecare.ngititap.live')).toBe(true)

    expect(isSubdomainTenantHost('localhost')).toBe(false)
    expect(isSubdomainTenantHost('127.0.0.1')).toBe(false)
    expect(isSubdomainTenantHost('ngititap.live')).toBe(false)
    expect(isSubdomainTenantHost('www.ngititap.live')).toBe(false)
    expect(isSubdomainTenantHost('api.ngititap.live')).toBe(false)
    expect(isSubdomainTenantHost('')).toBe(false)
  })

  it('computes the apex root domain URL for clinic subdomains', () => {
    expect(getRootDomainUrl('unknown.ngititap.live', 'https:', '')).toBe('https://ngititap.live')
    expect(getRootDomainUrl('smilecare.lvh.me', 'http:', '5173')).toBe('http://lvh.me:5173')
    expect(getRootDomainUrl('brighttooth.ngititap.localhost', 'http:', '5173')).toBe(
      'http://ngititap.localhost:5173',
    )

    expect(getRootDomainUrl('localhost', 'http:', '5173')).toBeNull()
    expect(getRootDomainUrl('ngititap.live', 'https:', '')).toBeNull()
    expect(getRootDomainUrl('www.ngititap.live', 'https:', '')).toBeNull()
  })

  it('appends ?clinic= or &clinic= on localhost hosts and omits it on subdomain hosts', () => {
    // jsdom defaults to http://localhost/
    expect(withTenantPath('/login', 'smilecare')).toBe('/login?clinic=smilecare')
    expect(withTenantPath('/patient/signup', 'brighttooth')).toBe(
      '/patient/signup?clinic=brighttooth',
    )
    expect(withTenantPath('/app?tab=billing', 'brighttooth')).toBe(
      '/app?tab=billing&clinic=brighttooth',
    )

    const originalLocation = window.location
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...originalLocation, hostname: 'smilecare.ngititap.live' },
    })

    try {
      expect(withTenantPath('/login', 'smilecare')).toBe('/login')
      expect(withTenantPath('/patient/signup', 'smilecare')).toBe('/patient/signup')
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: originalLocation,
      })
    }
  })
})
