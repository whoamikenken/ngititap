import type { AllowedClinicFont } from '../types/api'

const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,78}[a-z0-9])?$/
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/
const ALLOWED_FONTS: readonly AllowedClinicFont[] = ['inter', 'plus-jakarta', 'dm-sans', 'lora']
const RESERVED_SUBDOMAINS = new Set(['www', 'api', 'app', 'admin', 'ngititap'])
const SESSION_KEY = 'ngititap_active_clinic_slug'

export function normalizeClinicSlug(value: string | null | undefined): string | null {
  if (!value) return null
  const normalized = value.trim().toLowerCase()
  return SLUG_REGEX.test(normalized) ? normalized : null
}

/**
 * Resolves the active clinic slug from:
 * 1. Explicit `?clinic=<slug>` query param (instant localhost:5173 switching without /etc/hosts)
 * 2. Subdomain of `lvh.me`, `ngititap.localhost`, or production domain (`{slug}.lvh.me`)
 * 3. Tab-scoped sessionStorage fallback (preserves `?clinic=` across client-side navigations)
 * 4. `VITE_DEFAULT_CLINIC_SLUG` env fallback (defaults to `smilecare`)
 */
export function resolveClinicSlug(search: string = window.location.search, hostname: string = window.location.hostname): string {
  const params = new URLSearchParams(search)
  const fromQuery = normalizeClinicSlug(params.get('clinic'))
  if (fromQuery) {
    try {
      window.sessionStorage.setItem(SESSION_KEY, fromQuery)
    } catch {
      // Ignore storage access errors in private browsing modes
    }
    return fromQuery
  }

  const host = hostname.toLowerCase()
  const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')

  if (host && host !== 'localhost' && !isIp) {
    const parts = host.split('.')
    if (parts.length >= 2) {
      const candidate = normalizeClinicSlug(parts[0])
      if (candidate && !RESERVED_SUBDOMAINS.has(candidate)) {
        return candidate
      }
    }
  }

  try {
    const fromSession = normalizeClinicSlug(window.sessionStorage.getItem(SESSION_KEY))
    if (fromSession) {
      return fromSession
    }
  } catch {
    // Ignore storage access errors
  }

  return normalizeClinicSlug(import.meta.env.VITE_DEFAULT_CLINIC_SLUG) ?? 'smilecare'
}

export function isSubdomainTenantHost(hostname: string = window.location.hostname): boolean {
  const host = hostname.toLowerCase()
  if (!host || host === 'localhost' || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    return false
  }
  const parts = host.split('.')
  if (parts.length < 2) return false
  const candidate = normalizeClinicSlug(parts[0])
  return Boolean(candidate && !RESERVED_SUBDOMAINS.has(candidate))
}

/**
 * Preserves `?clinic=<slug>` on localhost links while keeping clean paths on subdomain hosts.
 */
export function withTenantPath(path: string, clinicSlug: string): string {
  if (isSubdomainTenantHost()) {
    return path
  }
  const separator = path.includes('?') ? '&' : '?'
  return `${path}${separator}clinic=${encodeURIComponent(clinicSlug)}`
}

export function sanitizeHexColor(value: string | undefined, fallback: string): string {
  if (value && HEX_COLOR_REGEX.test(value)) {
    return value.toUpperCase()
  }
  return fallback
}

export function sanitizeFontToken(value: string | undefined): AllowedClinicFont {
  if (value && (ALLOWED_FONTS as readonly string[]).includes(value)) {
    return value as AllowedClinicFont
  }
  return 'inter'
}
