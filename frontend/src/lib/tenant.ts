import type { AllowedClinicFont, AllowedClinicTemplate } from '../types/api'

// RFC 1035 DNS label limit: 1 to 63 lowercase alphanumeric characters or internal hyphens
export const SLUG_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/
export const ALLOWED_FONTS: readonly AllowedClinicFont[] = [
  'inter',
  'plus-jakarta',
  'dm-sans',
  'lora',
  'alata-instrument',
]
export const ALLOWED_TEMPLATES: readonly AllowedClinicTemplate[] = [
  'classic',
  'family_general',
  'cosmetic_aesthetic',
  'orthodontics_implants',
  'pediatric_care',
]
export const RESERVED_SUBDOMAINS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'ngititap',
  'mail',
  'dev',
  'staging',
  'status',
  'docs',
  'support',
  'billing',
])
const SESSION_KEY = 'ngititap_active_clinic_slug'

export function normalizeClinicSlug(value: string | null | undefined): string | null {
  if (!value) return null
  const normalized = value.trim().toLowerCase()
  return SLUG_REGEX.test(normalized) ? normalized : null
}

/**
 * Resolves the active clinic slug from:
 * 1. Explicit `?clinic=<slug>` query param (instant localhost:5173 switching without /etc/hosts)
 * 2. Subdomain of `lvh.me`, `ngititap.localhost`, `ngititap.live`, or production domain (`{slug}.ngititap.live`)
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
 * Returns the apex/root domain URL when currently visiting a clinic subdomain host
 * (e.g. `unknown.ngititap.live` -> `https://ngititap.live`).
 */
export function getRootDomainUrl(
  hostname: string = window.location.hostname,
  protocol: string = window.location.protocol,
  port: string = window.location.port,
): string | null {
  if (!isSubdomainTenantHost(hostname)) {
    return null
  }
  const parts = hostname.toLowerCase().split('.')
  if (parts.length < 3) {
    return null
  }
  const rootHost = parts.slice(1).join('.')
  const portSuffix = port ? `:${port}` : ''
  return `${protocol}//${rootHost}${portSuffix}`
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

export function sanitizeTemplateToken(value: string | undefined): AllowedClinicTemplate {
  if (value && (ALLOWED_TEMPLATES as readonly string[]).includes(value)) {
    return value as AllowedClinicTemplate
  }
  return 'classic'
}

export const TEMPLATE_LOGO_ASSETS: Record<AllowedClinicTemplate, string> = {
  classic: '/landing-assets/family/logo.webp',
  family_general: '/landing-assets/family/logo.webp',
  cosmetic_aesthetic: '/landing-assets/cosmetic/logo.webp',
  orthodontics_implants: '/landing-assets/ortho/logo.webp',
  pediatric_care: '/landing-assets/pediatric/logo.webp',
}

export function resolveClinicLogoSrc(
  template: string | undefined | null,
  customLogoUrl?: string | null,
): string | null {
  const trimmedCustom = customLogoUrl?.trim()
  if (trimmedCustom) return trimmedCustom
  if (!template) return null
  return TEMPLATE_LOGO_ASSETS[sanitizeTemplateToken(template)]
}
