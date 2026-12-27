export const IS_PROD_READONLY: boolean = process.env.PLAYWRIGHT_READONLY === 'true'

const rawRootDomain = process.env.PLAYWRIGHT_ROOT_DOMAIN?.trim() ?? ''

export const ROOT_DOMAIN: string | null =
  rawRootDomain
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .replace(/^\.+/, '') || null

export const IS_SUBDOMAIN_MODE: boolean = Boolean(ROOT_DOMAIN)

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Builds a clinic-scoped URL that works identically in:
 * - Production / subdomain mode (`PLAYWRIGHT_ROOT_DOMAIN=ngititap.live` -> `https://smilecare.ngititap.live/login`)
 * - Local / query-param mode (`http://localhost:5173` -> `/login?clinic=smilecare`)
 */
export function clinicUrl(slug: string, path = '/'): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`

  if (ROOT_DOMAIN) {
    return `https://${slug}.${ROOT_DOMAIN}${normalizedPath}`
  }

  const hasQuery = normalizedPath.includes('?')
  return `${normalizedPath}${hasQuery ? '&' : '?'}clinic=${encodeURIComponent(slug)}`
}

/**
 * Builds a URL matcher RegExp for Playwright `toHaveURL(...)` assertions that
 * matches clean paths on clinic subdomains OR `?clinic=<slug>` on localhost.
 */
export function clinicPathRegex(slug: string, pathPrefix: string): RegExp {
  const normalizedPrefix = pathPrefix.startsWith('/') ? pathPrefix : `/${pathPrefix}`
  const isRoot = normalizedPrefix === '/'
  const cleanPrefix = isRoot ? '/' : normalizedPrefix.replace(/\/+$/, '')
  const escapedSlug = escapeRegExp(encodeURIComponent(slug))

  if (IS_SUBDOMAIN_MODE && ROOT_DOMAIN) {
    const escapedDomain = escapeRegExp(ROOT_DOMAIN)
    if (isRoot) {
      return new RegExp(`^https://${escapedSlug}\\.${escapedDomain}/(?:[?#]|$)`, 'i')
    }
    return new RegExp(
      `^https://${escapedSlug}\\.${escapedDomain}${escapeRegExp(cleanPrefix)}(?:[/?#]|$)`,
      'i',
    )
  }

  if (isRoot) {
    return new RegExp(`^https?://[^/]+/\\?(?:[^#]*&)?clinic=${escapedSlug}(?:&|#|$)`, 'i')
  }

  return new RegExp(
    `^https?://[^/]+${escapeRegExp(cleanPrefix)}(?:/[^?#]*)?\\?(?:[^#]*&)?clinic=${escapedSlug}(?:&|#|$)`,
    'i',
  )
}
