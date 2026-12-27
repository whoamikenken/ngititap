import { useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  EyeOff,
  Lock,
  MessageSquareCode,
  Moon,
  ShieldCheck,
  Sun,
} from 'lucide-react'
import {
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, apiRequest, fetchClinicLanding } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { resolveClinicLogoSrc, resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { useWorkspaceTheme } from '../../lib/workspaceTheme'
import type { PatientRegistrationPayload, PatientRegistrationResponse } from '../../types/api'
import { ClinicTrustHeader } from './ClinicTrustHeader'

const COMPLIANCE_BADGES = [
  { code: 'PRC', label: 'Licensed Dentists' },
  { code: 'FDI', label: '5-Surface Charting' },
  { code: 'BIR', label: 'SC / PWD Ready' },
] as const

interface SendPatientOtpResponse {
  message: string
  masked_phone?: string
  resend_after_seconds?: number
  dev_otp_code?: string
}

interface PatientOtpRegistrationPayload extends PatientRegistrationPayload {
  otp_code: string
}

function formatCountdown(seconds: number): string {
  const mins = Math.floor(seconds / 60)
  const secs = seconds % 60
  return `${mins}:${secs.toString().padStart(2, '0')}`
}

/**
 * Zone 2 — Locked Patient Account Creation & SMS OTP Verification UI (`/patient/signup`).
 * Uniform Studio Ivory & Cobalt system styling across all clinics (Light & Dark Mode);
 * strictly ignores `--clinic-primary` and clinic-custom overrides, and enforces
 * explicit Philippine Data Privacy Act (RA 10173) consent before OTP dispatch.
 */
export function PatientSignupFlow() {
  const location = useLocation()
  const navigate = useNavigate()
  const { setSession } = useAuth()
  const { isDark, toggleTheme } = useWorkspaceTheme()
  const clinicSlug = resolveClinicSlug(location.search)
  const claimToken = new URLSearchParams(location.search).get('claim')?.trim() || null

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

  useDocumentTitle(`Create Patient Account — ${clinicName}`, clinicLogoSrc)

  const [step, setStep] = useState<1 | 2>(1)

  // Step 1 fields
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [birthdate, setBirthdate] = useState('')
  const [sex, setSex] = useState<'female' | 'male' | 'other' | 'prefer_not_to_say'>('female')
  const [guardianName, setGuardianName] = useState('')
  const [hasAllergies, setHasAllergies] = useState(false)
  const [allergiesText, setAllergiesText] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [privacyConsent, setPrivacyConsent] = useState(false)

  // Step 2 OTP state
  const [maskedPhone, setMaskedPhone] = useState('')
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', ''])
  const [resendSeconds, setResendSeconds] = useState(0)
  const [devOtpCode, setDevOtpCode] = useState<string | null>(null)

  // Feedback state
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState('')

  const step1FormRef = useRef<HTMLFormElement>(null)
  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([])

  useEffect(() => {
    if (resendSeconds <= 0) return
    const timer = window.setInterval(() => {
      setResendSeconds((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [resendSeconds])

  const sendOtpMutation = useMutation({
    mutationFn: () =>
      apiRequest<SendPatientOtpResponse>('/api/v1/auth/patient/otp/send', {
        method: 'POST',
        body: { phone: phone.trim() },
        clinicSlug,
      }),
    onSuccess: (res) => {
      setFormError(null)
      setFieldErrors({})
      setMaskedPhone(res.masked_phone ?? phone.trim())
      setResendSeconds(res.resend_after_seconds ?? 45)
      setDevOtpCode(res.dev_otp_code ?? null)
      setOtpDigits(['', '', '', '', '', ''])
      setStep(2)
      const msg = res.message || '6-digit verification code sent via SMS.'
      setNoticeMessage(msg)
      setLiveAnnouncement(msg)
      window.setTimeout(() => {
        otpInputRefs.current[0]?.focus()
      }, 0)
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setFormError(err.message)
        const nextErrors: Record<string, string> = {}
        for (const [key, messages] of Object.entries(err.errors)) {
          if (messages[0]) nextErrors[key] = messages[0]
        }
        setFieldErrors(nextErrors)
        setLiveAnnouncement(err.message)
      } else {
        const msg = 'Unable to send SMS verification code. Please check your connection.'
        setFormError(msg)
        setLiveAnnouncement(msg)
      }
    },
  })

  const registerMutation = useMutation({
    mutationFn: (otpCode: string) => {
      const allergies = hasAllergies
        ? allergiesText
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : []

      const payload: PatientOtpRegistrationPayload = {
        first_name: firstName.trim(),
        last_name: lastName.trim(),
        birthdate,
        sex,
        phone: phone.trim(),
        email: email.trim(),
        password,
        guardian_name: guardianName.trim() || null,
        life_threatening_allergies: allergies,
        ra_10173_privacy_consent: privacyConsent,
        consent_version: 'ra10173-v1.0',
        otp_code: otpCode,
        ...(claimToken ? { claim_token: claimToken } : {}),
      }

      return apiRequest<PatientRegistrationResponse>('/api/v1/auth/patient/register', {
        method: 'POST',
        body: payload,
        clinicSlug,
      })
    },
    onSuccess: (res) => {
      setSession({
        token: res.token,
        user: res.user,
        memberships: [
          {
            membership_id: res.membership.id,
            clinic_id: res.clinic.id,
            clinic_slug: res.clinic.slug,
            clinic_name: res.clinic.name,
            role: res.membership.role,
            is_active: res.membership.is_active,
          },
        ],
      })
      navigate(withTenantPath('/app', res.clinic.slug), { replace: true })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setFormError(err.message)
        const nextErrors: Record<string, string> = {}
        for (const [key, messages] of Object.entries(err.errors)) {
          if (messages[0]) nextErrors[key] = messages[0]
        }
        setFieldErrors(nextErrors)
        setLiveAnnouncement(err.message)
      } else {
        const msg = 'Unable to complete registration. Please check your connection and try again.'
        setFormError(msg)
        setLiveAnnouncement(msg)
      }
    },
  })

  function handleStep1Submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    setNoticeMessage(null)
    setFieldErrors({})

    const nextErrors: Record<string, string> = {}
    if (!firstName.trim()) nextErrors.first_name = 'First name is required.'
    if (!lastName.trim()) nextErrors.last_name = 'Last name is required.'
    if (!phone.trim()) nextErrors.phone = 'Philippine mobile number (+639XXXXXXXXX) is required.'
    if (!email.trim()) nextErrors.email = 'Valid email address is required.'
    if (!birthdate) nextErrors.birthdate = 'Birthdate is required.'
    if (password.length < 8) nextErrors.password = 'Password must be at least 8 characters.'
    if (!privacyConsent) {
      nextErrors.ra_10173_privacy_consent =
        'You must agree to the Philippine Data Privacy Act (RA 10173) notice to continue.'
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      const firstKey = Object.keys(nextErrors)[0]
      setLiveAnnouncement(nextErrors[firstKey] ?? 'Please fix the highlighted form errors.')
      const el = step1FormRef.current?.querySelector<HTMLElement>(`[name="${firstKey}"]`)
      el?.focus()
      return
    }

    sendOtpMutation.mutate()
  }

  function handleOtpChange(index: number, rawValue: string) {
    const cleaned = rawValue.replace(/\D/g, '')
    if (!cleaned) {
      setOtpDigits((prev) => {
        const next = [...prev]
        next[index] = ''
        return next
      })
      return
    }

    if (cleaned.length > 1) {
      const chars = cleaned.slice(0, 6).split('')
      setOtpDigits((prev) => {
        const next = [...prev]
        for (let i = 0; i < chars.length && index + i < 6; i += 1) {
          next[index + i] = chars[i]
        }
        return next
      })
      const nextFocus = Math.min(index + chars.length, 5)
      otpInputRefs.current[nextFocus]?.focus()
      return
    }

    setOtpDigits((prev) => {
      const next = [...prev]
      next[index] = cleaned
      return next
    })
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus()
    }
  }

  function handleOtpKeyDown(index: number, event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus()
    } else if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault()
      otpInputRefs.current[index - 1]?.focus()
    } else if (event.key === 'ArrowRight' && index < 5) {
      event.preventDefault()
      otpInputRefs.current[index + 1]?.focus()
    }
  }

  function handleOtpPaste(event: ClipboardEvent<HTMLInputElement>) {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6)
    if (!pasted) return
    event.preventDefault()
    const next = ['', '', '', '', '', '']
    for (let i = 0; i < pasted.length; i += 1) {
      next[i] = pasted[i]
    }
    setOtpDigits(next)
    otpInputRefs.current[Math.min(pasted.length, 6) - 1]?.focus()
  }

  function handleStep2Submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
    const code = otpDigits.join('')
    if (code.length !== 6) {
      const msg = 'Please enter all 6 digits of your SMS verification code.'
      setFormError(msg)
      setLiveAnnouncement(msg)
      const firstEmpty = otpDigits.findIndex((digit) => !digit)
      otpInputRefs.current[firstEmpty >= 0 ? firstEmpty : 0]?.focus()
      return
    }
    registerMutation.mutate(code)
  }

  function handleChangePhone() {
    setStep(1)
    setFormError(null)
    setNoticeMessage(null)
    setFieldErrors({})
  }

  const inputClass = `w-full rounded-[10px] border px-3.5 py-2.5 text-[14px] leading-[20px] transition-colors duration-150 focus:outline-none ${
    isDark
      ? 'border-[#444653] bg-[#1F1B17] text-[#EAE1DA] placeholder:text-[#8E909F] focus:border-[#B8C4FF]'
      : 'border-[#C4C5D5] bg-[#FCF2EB] text-[#1F1B17] placeholder:text-[#757684] focus:border-[#00288E]'
  }`

  const labelClass = `text-[12px] leading-[16px] font-bold tracking-[0.2px] ${
    isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
  }`

  const errorTextClass = `mt-1 text-[12px] leading-[16px] ${
    isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'
  }`

  return (
    <div
      data-signup-theme={isDark ? 'dark' : 'light'}
      className={`min-h-screen grid grid-cols-1 lg:grid-cols-12 font-[family-name:var(--font-lato)] antialiased transition-colors duration-150 ${
        isDark ? 'bg-[#17130F] text-[#EAE1DA]' : 'bg-[#FFF8F5] text-[#1F1B17]'
      }`}
    >
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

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
            Your dental records, appointments, and post-care in one place.
          </h1>
          <p
            className={`text-[14px] leading-[20px] ${
              isDark ? 'text-[#C4C5D5]' : 'text-white/90'
            }`}
          >
            Verify your mobile number via SMS OTP to activate your Patient Mobile App profile.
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

      {/* Right Sign-Up & OTP Card */}
      <main className="lg:col-span-7 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div
          className={`w-full max-w-md rounded-[16px] border p-6 lg:p-8 flex flex-col gap-5 shadow-sm ${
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
              Create Patient Account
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
              Register with <strong>{clinicName}</strong> using your mobile number.
            </p>
          </div>

          {claimToken && (
            <div
              role="status"
              data-testid="claim-token-notice"
              className={`rounded-[10px] border px-3.5 py-2.5 text-[12px] leading-[18px] ${
                isDark
                  ? 'border-[#79DB8D]/30 bg-[#005323]/40 text-[#95F8A7]'
                  : 'border-[#006D30]/25 bg-[#C5FFCA]/70 text-[#00210A]'
              }`}
            >
              Clinic portal invite detected. Complete sign-up and RA 10173 privacy consent to link
              your existing dental chart.
            </div>
          )}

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

          {formError && (
            <div
              role="alert"
              className={`rounded-[10px] border px-3.5 py-2.5 text-[13px] leading-[18px] ${
                isDark
                  ? 'border-[#FFB4AB]/30 bg-[#93000A]/50 text-[#FFDAD6]'
                  : 'border-[#BA1A1A]/30 bg-[#FFDAD6] text-[#93000A]'
              }`}
            >
              {formError}
            </div>
          )}

          {step === 1 ? (
            <form
              ref={step1FormRef}
              onSubmit={handleStep1Submit}
              noValidate
              className="flex flex-col gap-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="first_name" className={labelClass}>
                    First Name <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                  </label>
                  <input
                    id="first_name"
                    name="first_name"
                    type="text"
                    required
                    autoComplete="given-name"
                    enterKeyHint="next"
                    placeholder="e.g. Elena"
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    aria-invalid={fieldErrors.first_name ? 'true' : 'false'}
                    aria-describedby={fieldErrors.first_name ? 'first_name_error' : undefined}
                    className={inputClass}
                  />
                  {fieldErrors.first_name && (
                    <p id="first_name_error" className={errorTextClass}>
                      {fieldErrors.first_name}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="last_name" className={labelClass}>
                    Last Name <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                  </label>
                  <input
                    id="last_name"
                    name="last_name"
                    type="text"
                    required
                    autoComplete="family-name"
                    enterKeyHint="next"
                    placeholder="e.g. Villanueva"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    aria-invalid={fieldErrors.last_name ? 'true' : 'false'}
                    aria-describedby={fieldErrors.last_name ? 'last_name_error' : undefined}
                    className={inputClass}
                  />
                  {fieldErrors.last_name && (
                    <p id="last_name_error" className={errorTextClass}>
                      {fieldErrors.last_name}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="phone" className={labelClass}>
                    Mobile Number (+63){' '}
                    <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                  </label>
                  <input
                    id="phone"
                    name="phone"
                    type="tel"
                    inputMode="tel"
                    required
                    autoComplete="tel"
                    enterKeyHint="next"
                    placeholder="+639171234567"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    aria-invalid={fieldErrors.phone ? 'true' : 'false'}
                    aria-describedby={fieldErrors.phone ? 'phone_error' : undefined}
                    className={`${inputClass} font-[family-name:var(--font-spline-sans-mono)] tabular-nums`}
                  />
                  {fieldErrors.phone && (
                    <p id="phone_error" className={errorTextClass}>
                      {fieldErrors.phone}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="birthdate" className={labelClass}>
                    Date of Birth{' '}
                    <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                  </label>
                  <input
                    id="birthdate"
                    name="birthdate"
                    type="date"
                    required
                    autoComplete="bday"
                    value={birthdate}
                    onChange={(e) => setBirthdate(e.target.value)}
                    aria-invalid={fieldErrors.birthdate ? 'true' : 'false'}
                    aria-describedby={fieldErrors.birthdate ? 'birthdate_error' : undefined}
                    className={`${inputClass} font-[family-name:var(--font-spline-sans-mono)] tabular-nums`}
                  />
                  {fieldErrors.birthdate && (
                    <p id="birthdate_error" className={errorTextClass}>
                      {fieldErrors.birthdate}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex flex-col gap-1">
                  <label htmlFor="email" className={labelClass}>
                    Email Address{' '}
                    <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                  </label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    required
                    autoComplete="username"
                    spellCheck={false}
                    enterKeyHint="next"
                    placeholder="elena@email.ph"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={fieldErrors.email ? 'true' : 'false'}
                    aria-describedby={fieldErrors.email ? 'email_error' : undefined}
                    className={inputClass}
                  />
                  {fieldErrors.email && (
                    <p id="email_error" className={errorTextClass}>
                      {fieldErrors.email}
                    </p>
                  )}
                </div>

                <div className="flex flex-col gap-1">
                  <label htmlFor="sex" className={labelClass}>
                    Sex <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                  </label>
                  <select
                    id="sex"
                    name="sex"
                    value={sex}
                    onChange={(e) =>
                      setSex(e.target.value as 'female' | 'male' | 'other' | 'prefer_not_to_say')
                    }
                    className={inputClass}
                  >
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                    <option value="other">Other</option>
                    <option value="prefer_not_to_say">Prefer not to say</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="password" className={labelClass}>
                  Create Password{' '}
                  <span className={isDark ? 'text-[#FFB4AB]' : 'text-[#BA1A1A]'}>*</span>
                </label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    autoComplete="new-password"
                    enterKeyHint="done"
                    placeholder="Minimum 8 characters"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    aria-invalid={fieldErrors.password ? 'true' : 'false'}
                    aria-describedby={fieldErrors.password ? 'password_error' : undefined}
                    className={`${inputClass} pr-11`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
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
                {fieldErrors.password && (
                  <p id="password_error" className={errorTextClass}>
                    {fieldErrors.password}
                  </p>
                )}
              </div>

              {/* Optional Guardian & Life-Threatening Allergies */}
              <details
                className={`rounded-[10px] border px-3.5 py-2.5 text-[12px] ${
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
                  Optional: Guardian &amp; Drug/Material Allergies
                </summary>
                <div className="mt-3 flex flex-col gap-3">
                  <div className="flex flex-col gap-1">
                    <label htmlFor="guardian_name" className={labelClass}>
                      Parent / Guardian Name
                    </label>
                    <input
                      id="guardian_name"
                      name="guardian_name"
                      type="text"
                      placeholder="For pediatric patients"
                      value={guardianName}
                      onChange={(e) => setGuardianName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasAllergies}
                      onChange={(e) => setHasAllergies(e.target.checked)}
                      className={`mt-0.5 h-4 w-4 rounded border ${
                        isDark
                          ? 'border-[#444653] bg-[#1F1B17] accent-[#B8C4FF]'
                          : 'border-[#C4C5D5] bg-white accent-[#00288E]'
                      }`}
                    />
                    <span className="flex items-center gap-1 text-[12px] leading-[16px]">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#9B4500]" aria-hidden="true" />
                      I have life-threatening allergies (e.g., Penicillin, Latex)
                    </span>
                  </label>
                  {hasAllergies && (
                    <input
                      id="allergies"
                      name="allergies"
                      type="text"
                      placeholder="Penicillin, Latex, Lidocaine"
                      value={allergiesText}
                      onChange={(e) => setAllergiesText(e.target.value)}
                      className={inputClass}
                    />
                  )}
                </div>
              </details>

              {/* Mandatory RA 10173 Privacy Consent Gate */}
              <div
                className={`rounded-[10px] border p-3.5 ${
                  isDark
                    ? 'border-[#444653] bg-[#1F1B17]'
                    : 'border-[#C4C5D5] bg-[#FCF2EB]'
                }`}
              >
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    id="ra_10173_privacy_consent"
                    name="ra_10173_privacy_consent"
                    type="checkbox"
                    required
                    checked={privacyConsent}
                    onChange={(e) => setPrivacyConsent(e.target.checked)}
                    aria-invalid={fieldErrors.ra_10173_privacy_consent ? 'true' : 'false'}
                    aria-describedby={
                      fieldErrors.ra_10173_privacy_consent ? 'consent_error' : undefined
                    }
                    className={`mt-0.5 h-4 w-4 rounded border ${
                      isDark
                        ? 'border-[#444653] bg-[#110D0A] accent-[#B8C4FF]'
                        : 'border-[#C4C5D5] bg-white accent-[#00288E]'
                    }`}
                  />
                  <span
                    className={`text-[12px] leading-[17px] ${
                      isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
                    }`}
                  >
                    <strong
                      className={`flex items-center gap-1 mb-0.5 ${
                        isDark ? 'text-[#EAE1DA]' : 'text-[#1F1B17]'
                      }`}
                    >
                      <ShieldCheck
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isDark ? 'text-[#79DB8D]' : 'text-[#006D30]'
                        }`}
                        aria-hidden="true"
                      />
                      Philippine Data Privacy Act (RA 10173) Consent
                    </strong>
                    I explicitly consent to <strong>{clinicName}</strong> processing my dental
                    records under RA 10173 (10-year RA 9484 retention) and receiving SMS OTP &amp;
                    appointment reminders.
                  </span>
                </label>
                {fieldErrors.ra_10173_privacy_consent && (
                  <p id="consent_error" className={`${errorTextClass} font-medium`}>
                    {fieldErrors.ra_10173_privacy_consent}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={sendOtpMutation.isPending}
                className={`w-full py-3 px-4 rounded-[10px] text-[13px] leading-[18px] font-bold tracking-[0.1px] flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                  isDark
                    ? 'bg-[#B8C4FF] text-[#002584] hover:opacity-90'
                    : 'bg-[#00288E] text-white hover:bg-[#001453]'
                }`}
              >
                <span>
                  {sendOtpMutation.isPending ? 'Sending SMS OTP…' : 'Send 6-Digit SMS OTP'}
                </span>
                <MessageSquareCode className="h-4 w-4 shrink-0" aria-hidden="true" />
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
                <div>
                  <p
                    className={`text-[12px] leading-[16px] font-bold ${
                      isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'
                    }`}
                  >
                    OTP sent to mobile
                  </p>
                  <p
                    data-testid="otp-target-mobile"
                    className={`font-[family-name:var(--font-spline-sans-mono)] text-[15px] leading-[22px] font-medium tabular-nums ${
                      isDark ? 'text-[#EAE1DA]' : 'text-[#1F1B17]'
                    }`}
                  >
                    {maskedPhone || phone}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleChangePhone}
                  className={`text-[12px] leading-[16px] font-bold hover:underline cursor-pointer ${
                    isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
                  }`}
                >
                  Change
                </button>
              </div>

              {devOtpCode && (
                <div
                  data-testid="dev-otp-hint"
                  className={`rounded-[10px] border px-3 py-2 text-[12px] flex items-center justify-between gap-2 ${
                    isDark
                      ? 'border-[#79DB8D]/30 bg-[#005323]/40 text-[#95F8A7]'
                      : 'border-[#006D30]/25 bg-[#C5FFCA]/70 text-[#00210A]'
                  }`}
                >
                  <span>Local / Test OTP code:</span>
                  <span className="font-[family-name:var(--font-spline-sans-mono)] font-bold tracking-widest tabular-nums">
                    {devOtpCode}
                  </span>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="otp-1" className={labelClass}>
                  Enter 6-Digit Verification Code
                </label>
                <div className="grid grid-cols-6 gap-2">
                  {otpDigits.map((digit, index) => (
                    <input
                      key={index}
                      ref={(el) => {
                        otpInputRefs.current[index] = el
                      }}
                      id={`otp-${index + 1}`}
                      name={`otp_${index + 1}`}
                      type="text"
                      inputMode="numeric"
                      autoComplete={index === 0 ? 'one-time-code' : 'off'}
                      maxLength={1}
                      aria-label={`OTP digit ${index + 1} of 6`}
                      value={digit}
                      onChange={(e) => handleOtpChange(index, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(index, e)}
                      onPaste={handleOtpPaste}
                      className={`text-center rounded-[10px] border py-2.5 font-[family-name:var(--font-spline-sans-mono)] text-[18px] leading-[24px] font-semibold tabular-nums transition-colors duration-150 focus:outline-none ${
                        isDark
                          ? 'border-[#444653] bg-[#1F1B17] text-[#EAE1DA] focus:border-[#B8C4FF]'
                          : 'border-[#C4C5D5] bg-[#FCF2EB] text-[#1F1B17] focus:border-[#00288E]'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 text-[12px] leading-[16px]">
                <span className={isDark ? 'text-[#C4C5D5]' : 'text-[#444653]'}>
                  Didn&apos;t receive the code?
                </span>
                <button
                  type="button"
                  disabled={resendSeconds > 0 || sendOtpMutation.isPending}
                  onClick={() => sendOtpMutation.mutate()}
                  className={`font-bold hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer ${
                    isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
                  }`}
                >
                  {resendSeconds > 0
                    ? `Resend OTP (${formatCountdown(resendSeconds)})`
                    : 'Resend OTP'}
                </button>
              </div>

              <button
                type="submit"
                disabled={registerMutation.isPending}
                className={`w-full py-3 px-4 rounded-[10px] text-[13px] leading-[18px] font-bold tracking-[0.1px] flex items-center justify-center gap-2 transition-colors duration-150 disabled:opacity-60 cursor-pointer ${
                  isDark
                    ? 'bg-[#B8C4FF] text-[#002584] hover:opacity-90'
                    : 'bg-[#00288E] text-white hover:bg-[#001453]'
                }`}
              >
                <span>
                  {registerMutation.isPending
                    ? 'Verifying & creating account…'
                    : 'Verify & Open Patient App'}
                </span>
                <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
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
            Already have a Patient ID (e.g. PT-0842)?{' '}
            <Link
              to={withTenantPath('/login', clinicSlug)}
              className={`font-bold hover:underline ${
                isDark ? 'text-[#B8C4FF]' : 'text-[#00288E]'
              }`}
            >
              Sign in here
            </Link>
            .
          </p>
        </div>
      </main>
    </div>
  )
}
