import { createContext, useContext } from 'react'
import type { AuthUser, ClinicMembershipSummary } from '../types/api'

export interface AuthSessionState {
  token: string | null
  user: AuthUser | null
  memberships: ClinicMembershipSummary[]
}

export interface AuthContextValue extends AuthSessionState {
  isAuthenticated: boolean
  setSession: (session: AuthSessionState) => void
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside <AuthProvider>')
  }
  return ctx
}
