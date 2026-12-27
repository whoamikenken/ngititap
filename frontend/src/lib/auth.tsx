import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { logoutUser, registerUnauthorizedHandler } from './api'
import { AuthContext, type AuthContextValue, type AuthSessionState } from './auth-context'
import { closeAllClinicDbs } from './dexie'

const STORAGE_KEY = 'ngititap_auth_session_v1'

function loadInitialSession(): AuthSessionState {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return { token: null, user: null, memberships: [] }
    }
    const parsed = JSON.parse(raw) as AuthSessionState
    if (parsed && typeof parsed.token === 'string' && parsed.user) {
      return parsed
    }
  } catch {
    // Ignore invalid storage payload
  }
  return { token: null, user: null, memberships: [] }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient()
  const [session, setSessionState] = useState<AuthSessionState>(loadInitialSession)

  const setSession = useCallback((next: AuthSessionState) => {
    setSessionState(next)
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Ignore storage errors
    }
  }, [])

  const clearLocalSession = useCallback(() => {
    setSessionState({ token: null, user: null, memberships: [] })
    try {
      window.sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      // Ignore storage errors
    }
    closeAllClinicDbs()
    queryClient.clear()
  }, [queryClient])

  useEffect(() => {
    return registerUnauthorizedHandler(() => {
      clearLocalSession()
    })
  }, [clearLocalSession])

  const logout = useCallback(async () => {
    const currentToken = session.token
    clearLocalSession()

    if (currentToken) {
      try {
        await logoutUser(currentToken)
      } catch {
        // Best-effort token revocation on logout
      }
    }
  }, [clearLocalSession, session.token])

  const value = useMemo<AuthContextValue>(
    () => ({
      ...session,
      isAuthenticated: Boolean(session.token && session.user),
      setSession,
      logout,
    }),
    [session, setSession, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
