import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider } from './lib/auth'

const ClinicLandingRenderer = lazy(() =>
  import('./features/landing/ClinicLandingRenderer').then((m) => ({
    default: m.ClinicLandingRenderer,
  })),
)
const LoginFlow = lazy(() =>
  import('./features/system-auth/LoginFlow').then((m) => ({
    default: m.LoginFlow,
  })),
)
const PatientSignupFlow = lazy(() =>
  import('./features/system-auth/PatientSignupFlow').then((m) => ({
    default: m.PatientSignupFlow,
  })),
)
const ResetPasswordFlow = lazy(() =>
  import('./features/system-auth/ResetPasswordFlow').then((m) => ({
    default: m.ResetPasswordFlow,
  })),
)
const ClinicWorkspaceShell = lazy(() =>
  import('./features/workspace/ClinicWorkspaceShell').then((m) => ({
    default: m.ClinicWorkspaceShell,
  })),
)

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
      gcTime: 5 * 60_000,
    },
  },
})

function RouteLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="flex min-h-screen items-center justify-center bg-slate-50 px-6 text-slate-600"
    >
      <div className="flex flex-col items-center gap-3">
        <div
          className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700"
          aria-hidden="true"
        />
        <span className="text-sm font-medium">Loading…</span>
      </div>
    </div>
  )
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Suspense fallback={<RouteLoadingFallback />}>
            <Routes>
              {/* Zone 1 — Customizable Clinic Landing Page */}
              <Route path="/" element={<ClinicLandingRenderer />} />

              {/* Zone 2 — Locked System Auth & RA 10173 Patient Onboarding */}
              <Route path="/patient/signup" element={<PatientSignupFlow />} />
              <Route path="/login" element={<LoginFlow />} />
              <Route path="/reset-password" element={<ResetPasswordFlow />} />

              {/* Zone 3 — Authenticated Clinic Workspace Shell */}
              <Route path="/app/*" element={<ClinicWorkspaceShell />} />

              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}

export default App
