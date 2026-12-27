import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, Eye, EyeOff, ShieldCheck } from 'lucide-react'
import { type FormEvent, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ApiRequestError, fetchClinicLanding, registerPatient } from '../../lib/api'
import { useAuth } from '../../lib/auth-context'
import { resolveClinicSlug, withTenantPath } from '../../lib/tenant'
import { useDocumentTitle } from '../../lib/useDocumentTitle'
import { ClinicTrustHeader } from './ClinicTrustHeader'

/**
 * Zone 2 — Locked Patient Account Creation UI (`/patient/signup`).
 * Non-customizable layout & fields; ignores clinic theme tokens and enforces
 * explicit Philippine Data Privacy Act (RA 10173) consent before submission.
 */
export function PatientSignupFlow() {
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

  useDocumentTitle(`Patient Registration — ${clinicName}`)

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

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [liveAnnouncement, setLiveAnnouncement] = useState('')

  const formRef = useRef<HTMLFormElement>(null)

  const mutation = useMutation({
    mutationFn: () => {
      const allergies = hasAllergies
        ? allergiesText
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
        : []

      return registerPatient(clinicSlug, {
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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError(null)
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
      const el = formRef.current?.querySelector<HTMLElement>(`[name="${firstKey}"]`)
      el?.focus()
      return
    }

    mutation.mutate()
  }

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <ClinicTrustHeader clinicName={clinicName} clinicSlug={clinicSlug} />

      <div aria-live="polite" className="visually-hidden">
        {liveAnnouncement}
      </div>

      <main className="mx-auto max-w-2xl px-4 py-8 sm:py-12">
        <div className="rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 shadow-sm">
          <div className="border-b border-slate-100 pb-5">
            <h1 className="text-2xl font-bold text-slate-900">Patient Account Registration</h1>
            <p className="mt-1 text-sm text-slate-600">
              Create your secured patient profile for <strong>{clinicName}</strong>. This form is
              standardized by NgitiTap to protect your clinical privacy.
            </p>
          </div>

          {formError && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {formError}
            </div>
          )}

          <form ref={formRef} onSubmit={handleSubmit} noValidate className="mt-6 space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="first_name" className="block text-sm font-medium text-slate-800">
                  First Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="first_name"
                  name="first_name"
                  type="text"
                  required
                  autoComplete="given-name"
                  enterKeyHint="next"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  aria-invalid={fieldErrors.first_name ? 'true' : 'false'}
                  aria-describedby={fieldErrors.first_name ? 'first_name_error' : undefined}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.first_name && (
                  <p id="first_name_error" className="mt-1 text-xs text-red-600">
                    {fieldErrors.first_name}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="last_name" className="block text-sm font-medium text-slate-800">
                  Last Name <span className="text-red-600">*</span>
                </label>
                <input
                  id="last_name"
                  name="last_name"
                  type="text"
                  required
                  autoComplete="family-name"
                  enterKeyHint="next"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  aria-invalid={fieldErrors.last_name ? 'true' : 'false'}
                  aria-describedby={fieldErrors.last_name ? 'last_name_error' : undefined}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.last_name && (
                  <p id="last_name_error" className="mt-1 text-xs text-red-600">
                    {fieldErrors.last_name}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="phone" className="block text-sm font-medium text-slate-800">
                  Mobile Number (+63) <span className="text-red-600">*</span>
                </label>
                <input
                  id="phone"
                  name="phone"
                  type="tel"
                  inputMode="tel"
                  required
                  autoComplete="tel"
                  enterKeyHint="next"
                  placeholder="+639171234567 or 09171234567"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  aria-invalid={fieldErrors.phone ? 'true' : 'false'}
                  aria-describedby={fieldErrors.phone ? 'phone_error' : undefined}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.phone && (
                  <p id="phone_error" className="mt-1 text-xs text-red-600">
                    {fieldErrors.phone}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="email" className="block text-sm font-medium text-slate-800">
                  Email Address <span className="text-red-600">*</span>
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  autoComplete="username"
                  spellCheck={false}
                  enterKeyHint="next"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-invalid={fieldErrors.email ? 'true' : 'false'}
                  aria-describedby={fieldErrors.email ? 'email_error' : undefined}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.email && (
                  <p id="email_error" className="mt-1 text-xs text-red-600">
                    {fieldErrors.email}
                  </p>
                )}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="birthdate" className="block text-sm font-medium text-slate-800">
                  Birthdate <span className="text-red-600">*</span>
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
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                />
                {fieldErrors.birthdate && (
                  <p id="birthdate_error" className="mt-1 text-xs text-red-600">
                    {fieldErrors.birthdate}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="sex" className="block text-sm font-medium text-slate-800">
                  Sex <span className="text-red-600">*</span>
                </label>
                <select
                  id="sex"
                  name="sex"
                  value={sex}
                  onChange={(e) =>
                    setSex(e.target.value as 'female' | 'male' | 'other' | 'prefer_not_to_say')
                  }
                  aria-invalid="false"
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                  <option value="prefer_not_to_say">Prefer not to say</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="guardian_name" className="block text-sm font-medium text-slate-800">
                Parent / Guardian Name <span className="text-xs font-normal text-slate-500">(Optional — for pediatric patients)</span>
              </label>
              <input
                id="guardian_name"
                name="guardian_name"
                type="text"
                enterKeyHint="next"
                value={guardianName}
                onChange={(e) => setGuardianName(e.target.value)}
                aria-invalid="false"
                className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm focus:border-slate-900 focus:outline-none"
              />
            </div>

            {/* Life-Threatening Allergies Safety Flag */}
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasAllergies}
                  onChange={(e) => setHasAllergies(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                <span className="text-sm font-medium text-slate-900 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
                  I have life-threatening drug or material allergies (e.g., Penicillin, Lidocaine, Latex)
                </span>
              </label>

              {hasAllergies && (
                <div>
                  <label htmlFor="allergies" className="block text-xs font-medium text-slate-700">
                    List allergies separated by commas (displayed as a persistent red alert on your chart)
                  </label>
                  <input
                    id="allergies"
                    name="allergies"
                    type="text"
                    placeholder="Penicillin, Latex, Lidocaine"
                    value={allergiesText}
                    onChange={(e) => setAllergiesText(e.target.value)}
                    aria-invalid="false"
                    className="mt-1.5 w-full rounded-lg border border-amber-300 bg-white px-3.5 py-2 text-sm focus:border-slate-900 focus:outline-none"
                  />
                </div>
              )}
            </div>

            {/* Password with Show/Hide toggle */}
            <div>
              <label htmlFor="password" className="block text-sm font-medium text-slate-800">
                Create Password <span className="text-red-600">*</span>
              </label>
              <div className="relative mt-1.5">
                <input
                  id="password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  enterKeyHint="done"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  aria-invalid={fieldErrors.password ? 'true' : 'false'}
                  aria-describedby={fieldErrors.password ? 'password_error' : undefined}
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
              {fieldErrors.password && (
                <p id="password_error" className="mt-1 text-xs text-red-600">
                  {fieldErrors.password}
                </p>
              )}
            </div>

            {/* Mandatory RA 10173 Privacy Consent Gate */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
              <label className="flex items-start gap-3 cursor-pointer">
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
                  className="mt-1 h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                <span className="text-xs leading-relaxed text-slate-700">
                  <strong className="text-slate-900 flex items-center gap-1 mb-0.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                    Philippine Data Privacy Act of 2012 (RA 10173) Consent
                  </strong>
                  I explicitly consent to <strong>{clinicName}</strong> collecting, processing, and
                  securely storing my demographic and dental health records in compliance with RA
                  10173 and the 10-year clinical retention standard under RA 9484.
                </span>
              </label>
              {fieldErrors.ra_10173_privacy_consent && (
                <p id="consent_error" className="mt-2 text-xs font-medium text-red-600">
                  {fieldErrors.ra_10173_privacy_consent}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={mutation.isPending}
              className="w-full rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-60"
            >
              {mutation.isPending ? 'Creating account…' : 'Create Patient Account'}
            </button>

            <p className="text-center text-xs text-slate-600">
              Already have an account?{' '}
              <Link
                to={withTenantPath('/login', clinicSlug)}
                className="font-semibold text-slate-900 hover:underline"
              >
                Sign in
              </Link>
            </p>
          </form>
        </div>
      </main>
    </div>
  )
}
