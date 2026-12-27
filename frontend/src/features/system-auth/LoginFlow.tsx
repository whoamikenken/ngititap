import { useMutation, useQuery } from '@tanstack/react-query'
import { Eye, EyeOff } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, fetchClinicLanding, loginUser } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { ClinicTrustHeader } from './ClinicTrustHeader'

/**
 * Zone 2 — Locked System Sign-In UI (`/login`).
 * Uniform across all clinics; ignores clinic theme tokens.
 */
export function LoginFlow() {
  const location = useLocation()
  const navigate = useNavigate()
  const { setSession } = useAuth()
  const clinicSlug = resolveClinicSlug(location.search)

  const { data: landingData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'landing'],
    queryFn: () => fetchClinicLanding(clinicSlug),
    staleTime: 60_000,
  })

  const clinicName = landingData?.clinic.name ?? clinicSlug

  useDocumentTitle(`Sign In — ${clinicName}`)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: () => loginUser(email.trim(), password),
    onSuccess: (res) => {
      setSession({
        token: res.token,
        user: res.user,
        memberships: res.memberships,
      })
      const targetSlug =
        res.memberships.find((m) => m.clinic_slug === clinicSlug)?.clinic_slug ??
        res.memberships[0]?.clinic_slug ??
        clinicSlug
      navigate(withTenantPath('/app', targetSlug), { replace: true })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('Sign in failed. Please check your connection.')
      }
    },
  })

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    if (!email.trim() || !password) {
      setErrorMessage('Please enter both your email address and password.')
      return
    }
    mutation.mutate()
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <ClinicTrustHeader clinicName={clinicName} clinicSlug={clinicSlug} />

      <main className="mx-auto max-w-md px-4 py-10 sm:py-16">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <h1 className="text-2xl font-bold text-slate-900">Sign in to NgitiTap</h1>
          <p className="mt-1 text-sm text-slate-600">
            Access your clinic workspace or patient portal for <strong>{clinicName}</strong>.
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="mt-6 space-y-4">
            <div>
              <label htmlFor="login_email" className="block text-sm font-medium text-slate-800">
                Email Address
              </label>
              <input
                id="login_email"
                name="email"
                type="email"
                required
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid="false"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="login_password" className="block text-sm font-medium text-slate-800">
                Password
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login_password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  enterKeyHint="done"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid="false"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 pr-11 text-sm focus:border-slate-900 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-500 hover:text-slate-900"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={mutation.isPending}
              className="w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-sm hover:bg-slate-800 disabled:opacity-60"
            >
              {mutation.isPending ? 'Signing in…' : 'Sign In'}
            </button>
          </form>

          <div className="mt-6 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600 space-y-1">
            <p className="font-semibold text-slate-800">Local Demo Clinic Owners (Password: password)</p>
            <p>SmileCare: <code>admin@smilecare.com</code></p>
            <p>Dentist (SmileCare): <code>dentist@smilecare.com</code></p>
            <p>Patient (SmileCare): <code>patient@smilecare.com</code></p>
            <p>BrightTooth: <code>admin@brighttooth.com</code></p>
            <p>Lumina: <code>admin@lumina.com</code></p>
            <p>LittleSmiles: <code>admin@littlesmiles.com</code></p>
          </div>

          <p className="mt-5 text-center text-xs text-slate-600">
            New patient at {clinicName}?{' '}
            <Link
              to={withTenantPath('/patient/signup', clinicSlug)}
              className="font-semibold text-slate-900 hover:underline"
            >
              Create patient account
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}
