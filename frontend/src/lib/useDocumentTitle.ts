import { useEffect } from 'react'

export const DEFAULT_DOCUMENT_TITLE = 'NgitiTap — Dental Clinic Management'
export const DEFAULT_FAVICON_HREF = '/icon.svg'

function inferFaviconMimeType(href: string): string | null {
  const cleanPath = href.split('?')[0]?.toLowerCase() ?? ''
  if (cleanPath.endsWith('.svg')) return 'image/svg+xml'
  if (cleanPath.endsWith('.webp')) return 'image/webp'
  if (cleanPath.endsWith('.png')) return 'image/png'
  if (cleanPath.endsWith('.jpg') || cleanPath.endsWith('.jpeg')) return 'image/jpeg'
  if (cleanPath.endsWith('.ico')) return 'image/x-icon'
  return null
}

/**
 * Updates `document.title` (and optionally the tab favicon) for the active clinic/page
 * so browser tabs display the clinic's name and brand mark.
 */
export function useDocumentTitle(title: string | null | undefined, faviconHref?: string | null) {
  useEffect(() => {
    const trimmed = title?.trim()
    document.title = trimmed ? trimmed : DEFAULT_DOCUMENT_TITLE
  }, [title])

  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) return
    const nextHref = faviconHref?.trim() || DEFAULT_FAVICON_HREF
    link.href = nextHref
    const inferredType = inferFaviconMimeType(nextHref)
    if (inferredType) {
      link.type = inferredType
    } else {
      link.removeAttribute('type')
    }
  }, [faviconHref])
}
