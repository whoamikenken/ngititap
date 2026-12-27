import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  WORKSPACE_THEME_STORAGE_KEY,
  persistWorkspaceTheme,
  readStoredWorkspaceTheme,
  useWorkspaceTheme,
} from '../workspaceTheme'

describe('workspaceTheme utilities & useWorkspaceTheme hook', () => {
  beforeEach(() => {
    window.localStorage.clear()
  })

  afterEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('defaults to light mode when localStorage is empty or contains invalid values', () => {
    expect(readStoredWorkspaceTheme()).toBe('light')

    window.localStorage.setItem(WORKSPACE_THEME_STORAGE_KEY, 'sepia')
    expect(readStoredWorkspaceTheme()).toBe('light')
  })

  it('reads dark mode when persisted in localStorage', () => {
    persistWorkspaceTheme('dark')
    expect(window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY)).toBe('dark')
    expect(readStoredWorkspaceTheme()).toBe('dark')
  })

  it('toggles between light and dark mode and persists changes', () => {
    const { result } = renderHook(() => useWorkspaceTheme())

    expect(result.current.theme).toBe('light')
    expect(result.current.isDark).toBe(false)

    act(() => {
      result.current.toggleTheme()
    })

    expect(result.current.theme).toBe('dark')
    expect(result.current.isDark).toBe(true)
    expect(window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY)).toBe('dark')

    act(() => {
      result.current.toggleTheme()
    })

    expect(result.current.theme).toBe('light')
    expect(result.current.isDark).toBe(false)
    expect(window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY)).toBe('light')
  })

  it('supports explicit setTheme calls and reloads persisted theme on remount', () => {
    const { result, unmount } = renderHook(() => useWorkspaceTheme())

    act(() => {
      result.current.setTheme('dark')
    })

    expect(result.current.theme).toBe('dark')
    expect(window.localStorage.getItem(WORKSPACE_THEME_STORAGE_KEY)).toBe('dark')

    unmount()

    const { result: remounted } = renderHook(() => useWorkspaceTheme())
    expect(remounted.current.theme).toBe('dark')
    expect(remounted.current.isDark).toBe(true)
  })

  it('syncs theme across browser tabs via storage events', () => {
    const { result } = renderHook(() => useWorkspaceTheme())
    expect(result.current.theme).toBe('light')

    act(() => {
      window.dispatchEvent(
        new StorageEvent('storage', {
          key: WORKSPACE_THEME_STORAGE_KEY,
          newValue: 'dark',
        }),
      )
    })

    expect(result.current.theme).toBe('dark')
    expect(result.current.isDark).toBe(true)
  })

  it('handles localStorage access errors gracefully without throwing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })

    const { result } = renderHook(() => useWorkspaceTheme())
    expect(result.current.theme).toBe('light')

    act(() => {
      result.current.toggleTheme()
    })

    expect(result.current.theme).toBe('dark')
  })
})
