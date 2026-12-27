import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { ClinicLandingRenderer } from './features/landing/ClinicLandingRenderer'
import { LoginFlow } from './features/system-auth/LoginFlow'
import { PatientSignupFlow } from './features/system-auth/PatientSignupFlow'
import { ResetPasswordFlow } from './features/system-auth/ResetPasswordFlow'
import { ClinicWorkspaceShell } from './features/workspace/ClinicWorkspaceShell'
import { AuthProvider } from './lib/auth'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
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
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  )
}

export default App
