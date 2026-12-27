import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, Eye, EyeOff, Lock, Moon, Sun } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, fetchClinicLanding, loginUser } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { resolveClinicLogoSrc, resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useWorkspaceTheme } from '../../lib/workspaceTheme'
import { ClinicTrustHeader } from './ClinicTrustHeader'

const COMPLIANCE_BADGES = [
  { code: 'PRC', label: 'Licensed Dentists' },
  { code: 'FDI', label: '5-Surface Charting' },
  { code: 'BIR', label: 'SC / PWD Ready' },
] as const

/**
 * Zone 2 — Locked System Sign-In UI (`/login`).
 * Uniform Studio Ivory & Cobalt system styling across all clinics (Light & Dark Mode);
 * strictly ignores `--clinic-primary` and clinic-custom overrides.
 */
export function LoginFlow() {
  const location = useLocation()
  const navigate = useNavigate()
  const { setSession } = useAuth()
  const { isDark, toggleTheme } = useWorkspaceTheme()
  const clinicSlug = resolveClinicSlug(location.search)

  const { data: landingData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'landing'],
    queryFn: () => fetchClinicLanding(clinicSlug),
    staleTime: 60_000,
  })

  const clinicName = landingData?.clinic.name ?? clinicSlug
  const clinicLogoSrc = landingData
    ? resolveClinicLogoSrc(
        landingData.landing.theme_tokens?.template ?? 'classic',
        landingData.clinic.logo_url,
      )
    : null

  useDocumentTitle(`Sign In — ${clinicName}`, clinicLogoSrc)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [keepSignedIn, setKeepSignedIn] = useState(true)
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

  function handleForgotPassword() {
    navigate(withTenantPath('/reset-password', clinicSlug))
  }

  return (
    <div
      data-login-theme={isDark ? 'dark' : 'light'}
      className={`min-h-screen grid grid-cols-1 lg:grid-cols-12 font-[family-name:var(--font-lato)] antialiased transition-colors duration-150 ${
        isDark ? 'bg-[#17130F] text-[#EAE1DA]' : 'bg-[#FFF8F5] text-[#1F1B17]'
      }`}
    >
      {/* Left Cobalt Brand & Compliance Panel */}
      <aside
        className={`lg:col-span-5 p-6 sm:p-8 lg:p-12 flex flex-col justify-between gap-8 transition-colors duration-150 ${
          isDark
            ? 'bg-[#110D0A] text-[#EAE1DA] border-b lg:border-b-0 lg:border-r border-[#444653]'
            : 'bg-[#00288E] text-white'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <span
            className={`inline-flex w-fit rounded-full px-3 py-1 text-[12px] font-bold uppercase tracking-wide ${
              isDark
                ? 'bg-[#1F1B17] border border-[#444653] text-[#B8C4FF]'
                : 'bg-white/15 text-white'
            }`}
          >
            Unified Clinic Platform
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-pressed={isDark}
            className={`inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border px-3 py-1.5 text-[12px] font-bold tracking-[0.25px] transition-colors duration-150 cursor-pointer ${
              isDark
                ? 'border-[#444653] bg-[#1F1B17] text-[#EAE1DA] hover:border-[#B8C4FF]'
                : 'border-white/30 text-white hover:bg-white/10'
            }`}
          >
            {isDark ? (
              <>
                <Sun className="h-3.5 w-3.5 text-[#B8C4FF]" aria-hidden="true" />
                <span>Light</span>
              </>
            ) : (
              <>
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Dark</span>
              </>
            )}
          </button>
        </div>

        <div className="flex flex-col items-center text-center gap-5 max-w-md mx-auto">
          <ClinicTrustHeader
            clinicName={clinicName}
            clinicSlug={clinicSlug}
            logoSrc={clinicLogoSrc}
            variant="panel"
            isDark={isDark}
          />

          <h1
            className={`font-[family-name:var(--font-crimson-pro)] text-[28px] leading-[34px] lg:text-[32px] lg:leading-[38px] font-bold tracking-[-0.25px] ${
              isDark ? 'text-[#EAE1DA]' : 'text-white'
            }`}
          >
            Precision dental care, from chairside charting to patient follow-up.
          </h1>
          <p
            className={`text-[14px] leading-[20px] ${
              isDark ? 'text-[#C4C5D5]' : 'text-white/90'
            }`}
          >
            Sign in to access the Front Desk Backoffice, Dentist Chairside Portal, or your Patient
            Mobile Record.
          </p>
        </div>

        <div className="flex flex-col gap-5">
          <div
            className={`grid grid-cols-3 gap-3 pt-6 border-t text-center ${
              isDark ? 'border-[#444653]' : 'border-white/20'
            }`}
          >
            {COMPLIANCE_BADGES.map((badge) => (
              <div key={badge.code} className="flex flex-col gap-0.5">
                <span
                  className={`font-[family-name:var(--font-spline-sans-mono)] text-[15px] leading-[22px] font-medium tabular-nums ${
                    isDark ? 'text-[#EAE1DA]' : 'text-white'
                  }`}
                >
                  {badge.code}
                </span>
                <span
                  className={`text-[12px] leading-[16px] ${
                    isDark ? 'text-[#C4C5D5]' : 'text-white/80'
                  }`}
                >
                  {badge.label}
                </span>
              </div>
            ))}
          </div>

          <div className="text-center">
            <Link
              to={withTenantPath('/', clinicSlug)}
              className={`inline-flex items-center gap-1.5 text-[12px] font-bold transition-colors duration-150 hover:underline ${
                isDark ? 'text-[#B8C4FF]' : 'text-white/90 hover:text-white'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Back to clinic page
            </Link>
          </div>
        </div>
      </aside>

      {/* Right Sign-In Card */}
      <main className="lg:col-span-7 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div
          className={`w-full max-w-md rounded-[16px] border p-6 lg:p-8 flex flex-col gap-6 shadow-sm ${
            isDark
              ? 'bg-[#110D0A] border-[#444653]'
              : 'bg-white border-[#C4C5D5]'
          }`}
        >
          <div className="flex flex-col gap-1.5">
            <h2
              className={`font-[family-name:var(--font-crimson-pro)] text-[26px] leading-[32px] tracking-[-0.25px] font-semibold ${
                isDark ? 'text-[#EAE1DA]' : 'text-[#1F1B17]'
              }`}
            >
              Sign in to {clinicName}
              <span className="sr-only"> — Sign in to NgitiTap</span>
            </h2>
            <p
              className={`flex items-center gap-1.5 text-[12px] font-bold ${
                isDark ? 'text-[#B8C4FF]' : 'text-[#525C87]'
              }`}
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>NgitiTap Locked System Authentication</span>
            </p>
            <p
              className={`text-[13px] leading-[18px] ${
                isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
              }`}
            >
              Enter your credentials. We&apos;ll automatically direct you to your workspace.
            </p>
          </div>

          {/* Error Alert */}
          {errorMessage && (
            <div
              role="alert"
              className={`rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-[18px] ${
                isDark
                  ? 'border-[#FFB4AB]/30 bg-[#93000A]/50 text-[#FFDAD6]'
                  : 'border-[#BA1A1A]/30 bg-[#FFDAD6] text-[#93000A]'
              }`}
            >
              {errorMessage}
            </div>
          )}

          <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="login_email"
                className={`text-[12px] leading-[16px] font-bold tracking-[0.2px] ${
                  isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
                }`}
              >
                Email, Patient ID, or Mobile Number
              </label>
              <input
                id="login_email"
                name="email"
                type="email"
                required
                autoComplete="username"
                spellCheck={false}
                enterKeyHint="next"
                placeholder={`e.g. admin@${clinicSlug}.com, PT-0842, or 0917...`}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                aria-invalid={errorMessage ? 'true' : 'false'}
                className={`w-full rounded-[10px] border px-3.5 py-2.5 text-[14px] leading-[20px] transition-colors duration-150 focus:outline-none ${
                  isDark
                    ? 'border-[#444653] bg-[#1F1B17] text-[#EAE1DA] placeholder:text-[#8E909F] focus:border-[#B8C4FF]'
                    : 'border-[#C4C5D5] bg-[#FCF2EB] text-[#1F1B17] placeholder:text-[#757684] focus:border-[#00288E]'
                }`}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="login_password"
                  className={`text-[12px] leading-[16px] font-bold tracking-[0.2px] ${
                    isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
                  }`}
                >
                  Password
                </label>
                <button
                  type="button"
                  onClick={handleForgotPassword}
                  className={`text-[12px] leading-[16px] font-bold hover:underline cursor-pointer ${
                    isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
                  }`}
                >
                  Forgot password?
                </button>
              </div>
              <div className="relative">
                <input
                  id="login_password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  enterKeyHint="done"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={errorMessage ? 'true' : 'false'}
                  className={`w-full rounded-[10px] border pl-3.5 pr-11 py-2.5 text-[14px] leading-[20px] transition-colors duration-150 focus:outline-none ${
                    isDark
                      ? 'border-[#444653] bg-[#1F1B17] text-[#EAE1DA] placeholder:text-[#8E909F] focus:border-[#B8C4FF]'
                      : 'border-[#C4C5D5] bg-[#FCF2EB] text-[#1F1B17] placeholder:text-[#757684] focus:border-[#00288E]'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label="Toggle password visibility"
                  aria-pressed={showPassword}
                  className={`absolute inset-y-0 right-0 flex items-center px-3 transition-colors duration-150 cursor-pointer ${
                    isDark
                      ? 'text-[#C4C5D5] hover:text-[#EAE1DA]'
                      : 'text-[#444653] hover:text-[#1F1B17]'
                  }`}
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            <label
              className={`inline-flex items-center gap-2 text-[12px] leading-[16px] cursor-pointer select-none ${
                isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
              }`}
            >
              <input
                type="checkbox"
                checked={keepSignedIn}
                onChange={(e) => setKeepSignedIn(e.target.checked)}
                className={`h-4 w-4 rounded border ${
                  isDark
                    ? 'border-[#444653] bg-[#1F1B17] accent-[#B8C4FF]'
                    : 'border-[#C4C5D5] bg-white accent-[#00288E]'
                }`}
              />
              <span>Keep me signed in on this device</span>
            </label>

            <button
              type="submit"
              disabled={mutation.isPending}
              className={`w-full py-3 px-4 rounded-[10px] text-[13px] leading-[18px] font-bold tracking-[0.1px] flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                isDark
                  ? 'bg-[#B8C4FF] text-[#002584] hover:opacity-90'
                  : 'bg-[#00288E] text-white hover:bg-[#001453]'
              }`}
            >
              <span>{mutation.isPending ? 'Signing in…' : 'Sign In'}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </form>

          <p
            className={`pt-4 border-t text-[12px] leading-[16px] ${
              isDark
                ? 'border-[#444653] text-[#C4C5D5]'
                : 'border-[#C4C5D5] text-[#444653]'
            }`}
          >
            Your account type (Clinic Staff, Dentist, or Patient) is recognized automatically when
            you sign in.
          </p>

          {/* Local Demo Accounts Reference */}
          <details
            className={`rounded-[12px] border px-3.5 py-2.5 text-[12px] ${
              isDark
                ? 'border-[#444653] bg-[#1F1B17] text-[#C4C5D5]'
                : 'border-[#C4C5D5] bg-[#FCF2EB] text-[#444653]'
            }`}
          >
            <summary
              className={`cursor-pointer font-bold select-none ${
                isDark ? 'text-[#EAE1DA]' : 'text-[#1F1B17]'
              }`}
            >
              Local Demo Clinic Accounts (Password: password)
            </summary>
            <div className="mt-2 space-y-1 font-[family-name:var(--font-spline-sans-mono)] text-[11px] leading-[16px]">
              <p>SmileCare Admin: admin@smilecare.com</p>
              <p>SmileCare Dentist: dentist@smilecare.com</p>
              <p>SmileCare Patient: patient@smilecare.com</p>
              <p>BrightTooth: admin@brighttooth.com</p>
              <p>Lumina: admin@lumina.com</p>
              <p>LittleSmiles: admin@littlesmiles.com</p>
            </div>
          </details>

          <p
            className={`text-center text-[12px] leading-[16px] ${
              isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
            }`}
          >
            New patient at {clinicName}?{' '}
            <Link
              to={withTenantPath('/patient/signup', clinicSlug)}
              className={`font-bold hover:underline ${
                isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
              }`}
            >
              Create patient account
            </Link>
          </p>
        </div>
      </main>
    </div>
  )
}
