import { useEffect } from 'react'

export const DEFAULT_DOCUMENT_TITLE = 'NgitiTap — Dental Clinic Management'

/**
 * Updates `document.title` for the active clinic/page so browser tabs display
 * the clinic's name instead of a generic placeholder title.
 */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    const trimmed = title?.trim()
    document.title = trimmed ? trimmed : DEFAULT_DOCUMENT_TITLE
  }, [title])
}
