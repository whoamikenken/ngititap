import { useCallback, useEffect, useState } from 'react'

export type WorkspaceTheme = 'light' | 'dark'

export const WORKSPACE_THEME_STORAGE_KEY = 'ngititap_workspace_theme'

export function readStoredWorkspaceTheme(): WorkspaceTheme {
  if (typeof window === 'undefined') {
    return 'light'
  }

  try {
    const raw = window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY)
    return raw === 'dark' ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

export function persistWorkspaceTheme(theme: WorkspaceTheme): void {
  if (typeof window === 'undefined') {
    return
  }

  try {
    window.localStorage.setItem(WORKSPACE_THEME_STORAGE_KEY, theme)
  } catch {
    // Ignore storage quota or private browsing errors gracefully
  }
}

export interface UseWorkspaceThemeResult {
  theme: WorkspaceTheme
  isDark: boolean
  setTheme: (next: WorkspaceTheme) => void
  toggleTheme: () => void
}

/**
 * Zone 3 Studio Ivory & Cobalt Light/Dark theme preference hook.
 * Persists strictly in `localStorage` under `ngititap_workspace_theme` and defaults to `'light'`.
 * Scoped exclusively to `.hc-workspace-scope` — never affects Zone 1 or Zone 2.
 */
export function useWorkspaceTheme(): UseWorkspaceThemeResult {
  const [theme, setThemeState] = useState<WorkspaceTheme>(() => readStoredWorkspaceTheme())

  const setTheme = useCallback((next: WorkspaceTheme) => {
    setThemeState(next)
    persistWorkspaceTheme(next)
  }, [])

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: WorkspaceTheme = prev === 'light' ? 'dark' : 'light'
      persistWorkspaceTheme(next)
      return next
    })
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== WORKSPACE_THEME_STORAGE_KEY) {
        return
      }
      setThemeState(event.newValue === 'dark' ? 'dark' : 'light')
    }

    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  return {
    theme,
    isDark: theme === 'dark',
    setTheme,
    toggleTheme,
  }
}
