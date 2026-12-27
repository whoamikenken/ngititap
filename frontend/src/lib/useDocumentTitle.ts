import { useEffect } from 'react'

export const DEFAULT_DOCUMENT_TITLE = 'NgitiTap — Dental Clinic Management'
export const DEFAULT_FAVICON_HREF = '/icon.svg'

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
    link.type = nextHref.endsWith('.webp') ? 'image/webp' : 'image/svg+xml'
  }, [faviconHref])
}
