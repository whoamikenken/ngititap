import { useMutation, useQuery } from '@tanstack/react-query'
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, MailCheck, Moon, Sun } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, apiRequest, fetchClinicLanding } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { resolveClinicLogoSrc, resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useWorkspaceTheme } from '../../lib/workspaceTheme'
import type { AuthUser, ClinicMembershipSummary } from '../../types/api'
import { ClinicTrustHeader } from './ClinicTrustHeader'

const RECOVERY_BADGES = [
  { code: 'SMS', label: '6-Digit Code' },
  { code: 'EMAIL', label: 'Clinic Verified' },
  { code: '2FA', label: 'Session Reset' },
] as const

interface SendResetCodeResponse {
  message: string
  resend_after_seconds?: number
  dev_reset_code?: string
}

interface PasswordResetResponse {
  message: string
  token?: string
  user?: AuthUser
  memberships?: ClinicMembershipSummary[]
  clinic?: {
    id: string
    slug: string
    name: string
  }
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

/**
 * Zone 2 — Locked Account Recovery & First-Time Setup UI (`/reset-password`).
 * Uniform Studio Ivory & Cobalt system styling across all clinics (Light & Dark Mode);
 * strictly ignores `--clinic-primary` and clinic-custom overrides.
 */
export function ResetPasswordFlow() {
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

  useDocumentTitle(`Reset Password — ${clinicName}`, clinicLogoSrc)

  const [step, setStep] = useState<1 | 2>(1)
  const [identifier, setIdentifier] = useState('')
  const [code, setCode] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showNewPassword, setShowNewPassword] = useState(false)
  const [showConfirmPassword, setShowConfirmPassword] = useState(false)

  const [resendSeconds, setResendSeconds] = useState(0)
  const [devResetCode, setDevResetCode] = useState<string | null>(null)
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (resendSeconds <= 0) return
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendSeconds])

  const sendCodeMutation = useMutation({
    mutationFn: () =>
      apiRequest<SendResetCodeResponse>('/api/v1/auth/password/send-code', {
        method: 'POST',
        body: { identifier: identifier.trim() },
        clinicSlug,
      }),
    onSuccess: (res) => {
      setErrorMessage(null)
      setResendSeconds(res.resend_after_seconds ?? 45)
      setDevResetCode(res.dev_reset_code ?? null)
      setStep(2)
      setNoticeMessage(
        res.message || `If an account matches ${identifier.trim()}, a 6-digit verification code has been sent.`,
      )
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('Unable to send verification code. Please check your connection.')
      }
    },
  })

  const resetMutation = useMutation({
    mutationFn: () =>
      apiRequest<PasswordResetResponse>('/api/v1/auth/password/reset', {
        method: 'POST',
        body: {
          identifier: identifier.trim(),
          code: code.trim(),
          password: newPassword,
          password_confirmation: confirmPassword,
        },
        clinicSlug,
      }),
    onSuccess: (res) => {
      setErrorMessage(null)
      if (res.token && res.user && res.memberships && res.memberships.length > 0) {
        setSession({
          token: res.token,
          user: res.user,
          memberships: res.memberships,
        })
        const targetSlug =
          res.memberships.find((m) => m.clinic_slug === clinicSlug)?.clinic_slug ??
          res.clinic?.slug ??
          res.memberships[0]?.clinic_slug ??
          clinicSlug
        navigate(withTenantPath('/app', targetSlug), { replace: true })
        return
      }
      setNoticeMessage(
        res.message || 'Password updated! Use Back to Sign In above to log in with your new password.',
      )
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setErrorMessage(err.message)
      } else {
        setErrorMessage('Unable to reset password. Please check your verification code and try again.')
      }
    },
  })

  function handleStep1Submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    setNoticeMessage(null)
    if (!identifier.trim()) {
      setErrorMessage('Please enter your clinic email, Patient ID, or mobile number.')
      return
    }
    sendCodeMutation.mutate()
  }

  function handleStep2Submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setErrorMessage(null)
    const cleanCode = code.replace(/\D/g, '')
    if (cleanCode.length !== 6) {
      setErrorMessage('Please enter the 6-digit verification code.')
      return
    }
    if (newPassword.length < 8) {
      setErrorMessage('New password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage('New password and confirmation do not match.')
      return
    }
    resetMutation.mutate()
  }

  const inputClass = `w-full rounded-[10px] border px-3.5 py-2.5 text-[14px] leading-[20px] transition-colors duration-150 focus:outline-none ${
    isDark
      ? 'border-[#444653] bg-[#1F1B17] text-[#EAE1DA] placeholder:text-[#8E909F] focus:border-[#B8C4FF]'
      : 'border-[#C4C5D5] bg-[#FCF2EB] text-[#1F1B17] placeholder:text-[#757684] focus:border-[#00288E]'
  }`

  const labelClass = `text-[12px] leading-[16px] font-bold tracking-[0.2px] ${
    isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
  }`

  return (
    <div
      data-reset-theme={isDark ? 'dark' : 'light'}
      className={`min-h-screen grid grid-cols-1 lg:grid-cols-12 font-[family-name:var(--font-lato)] antialiased transition-colors duration-150 ${
        isDark ? 'bg-[#17130F] text-[#EAE1DA]' : 'bg-[#FFF8F5] text-[#1F1B17]'
      }`}
    >
      {/* Left Cobalt Brand & Recovery Panel */}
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
            Account Recovery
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
            Reset your password or complete first-time account setup.
          </h1>
          <p
            className={`text-[14px] leading-[20px] ${
              isDark ? 'text-[#C4C5D5]' : 'text-white/90'
            }`}
          >
            Works for Clinic Staff, Dentists, and Patient accounts registered with your clinic.
          </p>
        </div>

        <div className="flex flex-col gap-5">
          <div
            className={`grid grid-cols-3 gap-3 pt-6 border-t text-center ${
              isDark ? 'border-[#444653]' : 'border-white/20'
            }`}
          >
            {RECOVERY_BADGES.map((badge) => (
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

      {/* Right Reset Password Card */}
      <main className="lg:col-span-7 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div
          className={`w-full max-w-md rounded-[16px] border p-6 lg:p-8 flex flex-col gap-6 shadow-sm ${
            isDark ? 'bg-[#110D0A] border-[#444653]' : 'bg-white border-[#C4C5D5]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <Link
              to={withTenantPath('/login', clinicSlug)}
              className={`inline-flex items-center gap-1 text-[12px] leading-[16px] font-bold hover:underline ${
                isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
              }`}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Sign In</span>
            </Link>
            <span
              className={`font-[family-name:var(--font-spline-sans-mono)] text-[12px] leading-[16px] tabular-nums ${
                isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
              }`}
            >
              Step {step} of 2
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <h2
              className={`font-[family-name:var(--font-crimson-pro)] text-[26px] leading-[32px] tracking-[-0.25px] font-semibold ${
                isDark ? 'text-[#EAE1DA]' : 'text-[#1F1B17]'
              }`}
            >
              Reset Password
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
              Enter your clinic email, Patient ID, or mobile number to receive a verification code.
            </p>
          </div>

          {noticeMessage && (
            <div
              role="status"
              className={`rounded-[10px] border px-3.5 py-2.5 text-[12px] leading-[18px] ${
                isDark
                  ? 'border-[#B8C4FF]/30 bg-[#1E40AF]/35 text-[#DDE1FF]'
                  : 'border-[#00288E]/20 bg-[#DDE1FF] text-[#001453]'
              }`}
            >
              {noticeMessage}
            </div>
          )}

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

          {step === 1 ? (
            <form onSubmit={handleStep1Submit} noValidate className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="reset_identifier" className={labelClass}>
                  Email, Patient ID, or Mobile Number
                </label>
                <input
                  id="reset_identifier"
                  name="identifier"
                  type="text"
                  required
                  autoComplete="username"
                  spellCheck={false}
                  enterKeyHint="send"
                  placeholder={`e.g. patient@${clinicSlug}.com, PT-0842, or +63917...`}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  aria-invalid={errorMessage ? 'true' : 'false'}
                  className={inputClass}
                />
              </div>

              <button
                type="submit"
                disabled={sendCodeMutation.isPending}
                className={`w-full py-3 px-4 rounded-[10px] text-[13px] leading-[18px] font-bold tracking-[0.1px] flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                  isDark
                    ? 'bg-[#B8C4FF] text-[#002584] hover:opacity-90'
                    : 'bg-[#00288E] text-white hover:bg-[#001453]'
                }`}
              >
                <span>
                  {sendCodeMutation.isPending ? 'Sending code…' : 'Send Verification Code'}
                </span>
                <MailCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            </form>
          ) : (
            <form onSubmit={handleStep2Submit} noValidate className="flex flex-col gap-4">
              <div
                className={`rounded-[10px] border p-3.5 flex items-center justify-between gap-2 ${
                  isDark
                    ? 'border-[#444653] bg-[#1F1B17]'
                    : 'border-[#C4C5D5] bg-[#FCF2EB]'
                }`}
              >
                <div className="min-w-0">
                  <p
                    className={`text-[12px] leading-[16px] font-bold ${
                      isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
                    }`}
                  >
                    Account identifier
                  </p>
                  <p
                    className={`truncate font-[family-name:var(--font-spline-sans-mono)] text-[13px] leading-[18px] ${
                      isDark ? 'text-[#EAE1DA]' : 'text-[#1F1B17]'
                    }`}
                  >
                    {identifier}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStep(1)
                    setErrorMessage(null)
                  }}
                  className={`shrink-0 text-[12px] leading-[16px] font-bold hover:underline cursor-pointer ${
                    isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
                  }`}
                >
                  Change
                </button>
              </div>

              {devResetCode && (
                <div
                  data-testid="dev-reset-code-hint"
                  className={`rounded-[10px] border px-3 py-2 text-[12px] flex items-center justify-between gap-2 ${
                    isDark
                      ? 'border-[#79DB8D]/30 bg-[#005323]/40 text-[#95F8A7]'
                      : 'border-[#006D30]/25 bg-[#C5FFCA]/70 text-[#00210A]'
                  }`}
                >
                  <span>Local / Test reset code:</span>
                  <span className="font-[family-name:var(--font-spline-sans-mono)] font-bold tracking-widest tabular-nums">
                    {devResetCode}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="reset_code" className={labelClass}>
                    6-Digit Verification Code
                  </label>
                  <button
                    type="button"
                    disabled={resendSeconds > 0 || sendCodeMutation.isPending}
                    onClick={() => sendCodeMutation.mutate()}
                    className={`text-[12px] leading-[16px] font-bold hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer ${
                      isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
                    }`}
                  >
                    {resendSeconds > 0
                      ? `Resend (${formatCountdown(resendSeconds)})`
                      : 'Resend code'}
                  </button>
                </div>
                <input
                  id="reset_code"
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  placeholder="000000"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className={`${inputClass} font-[family-name:var(--font-spline-sans-mono)] text-[15px] tracking-widest tabular-nums`}
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reset_password" className={labelClass}>
                  New Password
                </label>
                <div className="relative">
                  <input
                    id="reset_password"
                    name="password"
                    type={showNewPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className={`${inputClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                    aria-pressed={showNewPassword}
                    className={`absolute inset-y-0 right-0 flex items-center px-3 transition-colors duration-150 cursor-pointer ${
                      isDark
                        ? 'text-[#C4C5D5] hover:text-[#EAE1DA]'
                        : 'text-[#444653] hover:text-[#1F1B17]'
                    }`}
                  >
                    {showNewPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="reset_password_confirm" className={labelClass}>
                  Confirm New Password
                </label>
                <div className="relative">
                  <input
                    id="reset_password_confirm"
                    name="password_confirmation"
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    placeholder="Re-enter new password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className={`${inputClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={
                      showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                    }
                    aria-pressed={showConfirmPassword}
                    className={`absolute inset-y-0 right-0 flex items-center px-3 transition-colors duration-150 cursor-pointer ${
                      isDark
                        ? 'text-[#C4C5D5] hover:text-[#EAE1DA]'
                        : 'text-[#444653] hover:text-[#1F1B17]'
                    }`}
                  >
                    {showConfirmPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={resetMutation.isPending}
                className={`w-full py-3 px-4 rounded-[10px] text-[13px] leading-[18px] font-bold tracking-[0.1px] flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                  isDark
                    ? 'bg-[#B8C4FF] text-[#002584] hover:opacity-90'
                    : 'bg-[#00288E] text-white hover:bg-[#001453]'
                }`}
              >
                <span>
                  {resetMutation.isPending
                    ? 'Updating password…'
                    : 'Update Password & Sign In'}
                </span>
                <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            </form>
          )}

          <p
            className={`pt-4 border-t text-[12px] leading-[16px] ${
              isDark
                ? 'border-[#444653] text-[#C4C5D5]'
                : 'border-[#C4C5D5] text-[#444653]'
            }`}
          >
            First-time staff or dentist invite? Use your registered clinic email above to set your
            initial password.
          </p>
        </div>
      </main>
    </div>
  )
}
