import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  LayoutTemplate,
  Palette,
  Phone,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiRequestError, fetchClinicLanding, updateClinicLandingConfig } from '../../lib/api'
import {
  isSubdomainTenantHost,
  sanitizeFontToken,
  sanitizeHexColor,
  sanitizeTemplateToken,
  withTenantPath,
} from '../../lib/tenant'
import type {
  AllowedClinicFont,
  AllowedClinicTemplate,
  ClinicHoursItem,
  ClinicLandingResponse,
  ClinicServiceItem,
  UpdateLandingConfigPayload,
} from '../../types/api'

interface CustomSectionDraft {
  id: string
  title: string
  body: string
  badge: string
}

interface LandingWithCustomSections {
  custom_sections?: Array<{
    id: string
    title: string
    body: string
    badge?: string | null
  }>
}

interface LandingBuilderPanelProps {
  token: string
  clinicSlug: string
}

interface ServiceRowDraft {
  id: string
  name: string
  description: string
  durationMinutes: string
}

interface HoursRowDraft {
  id: string
  day: string
  hours: string
}

interface LandingDraft {
  template: AllowedClinicTemplate
  primaryHex: string
  accentHex: string
  font: AllowedClinicFont
  heroTitle: string
  heroSubtitle: string
  aboutText: string
  showDoctorsSection: boolean
  services: ServiceRowDraft[]
  customSections: CustomSectionDraft[]
  clinicHours: HoursRowDraft[]
  contactPhone: string
  contactEmail: string
  contactAddress: string
}

const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/

const TEMPLATE_OPTIONS: readonly {
  value: AllowedClinicTemplate
  label: string
  specialty: string
  description: string
  swatchPrimary: string
  swatchAccent: string
}[] = [
  {
    value: 'classic',
    label: 'Classic',
    specialty: 'General purpose',
    description:
      'Clean single-column clinic overview with a gradient hero banner, treatment cards, and hours & contact directory.',
    swatchPrimary: '#0F766E',
    swatchAccent: '#14B8A6',
  },
  {
    value: 'family_general',
    label: 'Family & General Dentistry',
    specialty: 'Warm neighborhood care',
    description:
      'Sunlit split hero, 3-step first visit guide, reassurance trust strip, and calm family FAQ accordion.',
    swatchPrimary: '#005454',
    swatchAccent: '#14B8A6',
  },
  {
    value: 'cosmetic_aesthetic',
    label: 'Cosmetic & Aesthetic Dentistry',
    specialty: 'Editorial studio',
    description:
      'Refined gallery layout with a dark studio showcase, numbered signature treatments, and 4-step smile journey.',
    swatchPrimary: '#1E293B',
    swatchAccent: '#C2854C',
  },
  {
    value: 'orthodontics_implants',
    label: 'Orthodontics & Implants',
    specialty: 'Precision & clarity',
    description:
      'Structured clinical grid with interactive plan comparison tabs, treatment milestones, and tabular metrics.',
    swatchPrimary: '#4338CA',
    swatchAccent: '#F59E0B',
  },
  {
    value: 'pediatric_care',
    label: 'Pediatric Dental Care',
    specialty: 'Tear-free & parent-friendly',
    description:
      'Soft welcoming hero, interactive Ages 1–12 first visit guide, comfort pillars, and guardian-friendly FAQ.',
    swatchPrimary: '#0F6E6E',
    swatchAccent: '#D97757',
  },
]

const FONT_OPTIONS: { value: AllowedClinicFont; label: string; sample: string }[] = [
  {
    value: 'alata-instrument',
    label: 'Alata + Instrument Sans',
    sample: 'Dental Care Default',
  },
  { value: 'plus-jakarta', label: 'Plus Jakarta Sans', sample: 'Modern & friendly sans-serif' },
  { value: 'inter', label: 'Inter', sample: 'Crisp clinical clarity' },
  { value: 'dm-sans', label: 'DM Sans', sample: 'Geometric & warm' },
  { value: 'lora', label: 'Lora', sample: 'Editorial serif elegance' },
]

function makeRowId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function buildDraftFromResponse(data: ClinicLandingResponse | undefined): LandingDraft {
  const landing = data?.landing
  const rawCustom = (landing as (ClinicLandingResponse['landing'] & LandingWithCustomSections) | undefined)
    ?.custom_sections ?? []
  return {
    template: sanitizeTemplateToken(landing?.theme_tokens.template),
    primaryHex: sanitizeHexColor(landing?.theme_tokens.primary, '#0F766E'),
    accentHex: sanitizeHexColor(landing?.theme_tokens.accent, '#14B8A6'),
    font: sanitizeFontToken(landing?.theme_tokens.font),
    heroTitle: landing?.hero_title ?? '',
    heroSubtitle: landing?.hero_subtitle ?? '',
    aboutText: landing?.about_text ?? '',
    showDoctorsSection: landing?.show_doctors_section ?? true,
    services: (landing?.services ?? []).map((item, idx) => ({
      id: `svc-${idx}-${item.name}`,
      name: item.name,
      description: item.description,
      durationMinutes: item.duration_minutes ? String(item.duration_minutes) : '',
    })),
    customSections: rawCustom.map((sec, idx) => ({
      id: sec.id || `custom-${idx}`,
      title: sec.title ?? '',
      body: sec.body ?? '',
      badge: sec.badge ?? '',
    })),
    clinicHours: (landing?.clinic_hours ?? []).map((item, idx) => ({
      id: `hrs-${idx}-${item.day}`,
      day: item.day,
      hours: item.hours,
    })),
    contactPhone: landing?.contact_info.phone ?? '',
    contactEmail: landing?.contact_info.email ?? '',
    contactAddress: landing?.contact_info.address ?? '',
  }
}

export function LandingBuilderPanel({ token, clinicSlug }: LandingBuilderPanelProps) {
  const queryClient = useQueryClient()

  const { data: landingData, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'landing'],
    queryFn: () => fetchClinicLanding(clinicSlug),
    enabled: Boolean(clinicSlug),
  })

  const [draft, setDraft] = useState<LandingDraft | null>(null)
  const [newCustomTitle, setNewCustomTitle] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [validationError, setValidationError] = useState<string | null>(null)

  const current = draft ?? buildDraftFromResponse(landingData)
  const isDirty = draft !== null

  function patchDraft(updater: (prev: LandingDraft) => LandingDraft) {
    setNotice(null)
    setValidationError(null)
    setDraft((prev) => updater(prev ?? buildDraftFromResponse(landingData)))
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const servicesPayload: ClinicServiceItem[] = current.services.map((row) => {
        const parsedDuration = row.durationMinutes.trim()
          ? Number.parseInt(row.durationMinutes.trim(), 10)
          : undefined
        return {
          name: row.name.trim(),
          description: row.description.trim(),
          ...(parsedDuration !== undefined && Number.isFinite(parsedDuration)
            ? { duration_minutes: parsedDuration }
            : {}),
        }
      })

      const hoursPayload: ClinicHoursItem[] = current.clinicHours.map((row) => ({
        day: row.day.trim(),
        hours: row.hours.trim(),
      }))

      const customSectionsPayload = current.customSections
        .filter((sec) => sec.title.trim().length > 0 && sec.body.trim().length > 0)
        .map((sec) => ({
          id: sec.id,
          title: sec.title.trim(),
          body: sec.body.trim(),
          ...(sec.badge.trim() ? { badge: sec.badge.trim() } : {}),
        }))

      const payload = {
        theme_tokens: {
          template: current.template,
          primary: current.primaryHex.trim().toUpperCase(),
          accent: current.accentHex.trim().toUpperCase(),
          font: current.font,
        },
        hero_title: current.heroTitle.trim(),
        hero_subtitle: current.heroSubtitle.trim(),
        about_text: current.aboutText.trim() || null,
        services_json: servicesPayload,
        custom_sections_json: customSectionsPayload,
        clinic_hours_json: hoursPayload,
        contact_info_json: {
          phone: current.contactPhone.trim() || undefined,
          email: current.contactEmail.trim() || undefined,
          address: current.contactAddress.trim() || undefined,
        },
        show_doctors_section: current.showDoctorsSection,
      }

      return updateClinicLandingConfig(
        token,
        clinicSlug,
        payload as UpdateLandingConfigPayload,
      )
    },
    onSuccess: (res) => {
      setValidationError(null)
      setNotice('Landing page configuration saved and clinic Redis cache invalidated.')
      queryClient.setQueryData<ClinicLandingResponse | undefined>(
        ['clinic', clinicSlug, 'landing'],
        (prev) => (prev ? { ...prev, landing: res.landing } : prev),
      )
      setDraft(null)
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'landing'] })
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const firstFieldErr = Object.values(err.errors)[0]?.[0]
        setValidationError(firstFieldErr ?? err.message)
      } else {
        setValidationError(err instanceof Error ? err.message : 'Failed to update landing page.')
      }
    },
  })

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setNotice(null)
    setValidationError(null)

    if (!HEX_COLOR_REGEX.test(current.primaryHex.trim())) {
      setValidationError('Primary color must be a valid 6-digit hex code (e.g. #0F766E).')
      return
    }
    if (!HEX_COLOR_REGEX.test(current.accentHex.trim())) {
      setValidationError('Accent color must be a valid 6-digit hex code (e.g. #14B8A6).')
      return
    }
    if (current.heroTitle.trim().length < 3) {
      setValidationError('Hero headline must be at least 3 characters.')
      return
    }
    if (current.heroSubtitle.trim().length < 3) {
      setValidationError('Hero subtitle must be at least 3 characters.')
      return
    }

    for (const [idx, svc] of current.services.entries()) {
      if (!svc.name.trim() || !svc.description.trim()) {
        setValidationError(`Service #${idx + 1} requires both a name and description.`)
        return
      }
      if (svc.durationMinutes.trim() !== '') {
        const parsed = Number.parseInt(svc.durationMinutes.trim(), 10)
        if (!Number.isInteger(parsed) || parsed < 5 || parsed > 480) {
          setValidationError(`Service #${idx + 1} duration must be between 5 and 480 minutes.`)
          return
        }
      }
    }

    for (const [idx, row] of current.clinicHours.entries()) {
      if (!row.day.trim() || !row.hours.trim()) {
        setValidationError(`Schedule row #${idx + 1} requires both day(s) and hours.`)
        return
      }
    }

    saveMutation.mutate()
  }

  if (isLoading) {
    return (
      <div className="py-10 text-center text-sm text-slate-500">
        Loading clinic landing configuration…
      </div>
    )
  }

  if (isError) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error instanceof Error ? error.message : 'Unable to load clinic landing configuration.'}
      </div>
    )
  }

  const safePreviewPrimary = sanitizeHexColor(current.primaryHex, '#0F766E')
  const safePreviewAccent = sanitizeHexColor(current.accentHex, '#14B8A6')
  const activeTemplateOption =
    TEMPLATE_OPTIONS.find((opt) => opt.value === current.template) ?? TEMPLATE_OPTIONS[0]

  function handleAddCustomSection() {
    const title = newCustomTitle.trim() || 'Holiday Promo / Safety Protocol'
    patchDraft((prev) => ({
      ...prev,
      customSections: [
        ...prev.customSections,
        {
          id: makeRowId('sec'),
          title,
          body: 'Share a plain-text clinic announcement, holiday schedule, or sterilization protocol.',
          badge: 'Highlight',
        },
      ],
    }))
    setNewCustomTitle('')
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {/* Feedback banners */}
      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <div className="flex-1">
            <span>{notice}</span>{' '}
            <Link
              to={withTenantPath('/', clinicSlug)}
              className="inline-flex items-center gap-1 font-semibold underline underline-offset-2"
            >
              Preview Public Page
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Link>
          </div>
        </div>
      )}

      {validationError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{validationError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 items-start">
        <div className="space-y-6 xl:col-span-7">
      {/* Section 0: Landing Page Template Selector */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <LayoutTemplate className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Landing Page Template
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Choose an allowlisted specialty layout for your Zone 1 public clinic homepage. All
              patient registration &amp; sign-in flows remain safely locked in Zone 2.
            </p>
          </div>
          <a
            href={withTenantPath('/', clinicSlug)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            Open Live Page
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        </div>

        <div
          role="group"
          aria-label="Landing Page Template"
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {TEMPLATE_OPTIONS.map((option) => {
            const isActive = current.template === option.value
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={isActive}
                onClick={() =>
                  patchDraft((prev) => ({
                    ...prev,
                    template: option.value,
                  }))
                }
                className={`flex flex-col justify-between gap-3 rounded-xl border p-4 text-left transition-colors ${
                  isActive
                    ? 'border-teal-700 bg-teal-50/50 ring-2 ring-teal-700/20'
                    : 'border-slate-200 bg-slate-50/40 hover:border-slate-300 hover:bg-white'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5" aria-hidden="true">
                      <span
                        className="h-4 w-4 rounded-full border border-slate-300/70"
                        style={{ backgroundColor: option.swatchPrimary }}
                      />
                      <span
                        className="h-4 w-4 rounded-full border border-slate-300/70"
                        style={{ backgroundColor: option.swatchAccent }}
                      />
                    </div>
                    {isActive ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-700 px-2.5 py-0.5 text-[11px] font-semibold text-white">
                        <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                        Active
                      </span>
                    ) : (
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                        {option.specialty}
                      </span>
                    )}
                  </div>

                  <div>
                    <p className="text-sm font-bold text-slate-900">{option.label}</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      {option.description}
                    </p>
                  </div>
                </div>

                <p className="font-mono text-[11px] text-slate-500">{option.value}</p>
              </button>
            )
          })}
        </div>
      </section>

      {/* Section 1: Theme Tokens */}
      <section className="rounded-xl border border-slate-200 bg-slate-50/50 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Palette className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Zone 1 Theme Tokens
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Only validated hex colors (<code className="font-mono">#RRGGBB</code>) and allowlisted
              font tokens are permitted. Zone 2 login &amp; patient registration stay locked.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs">
            <span
              className="h-4 w-4 rounded-full border border-slate-300"
              style={{ backgroundColor: safePreviewPrimary }}
              aria-hidden="true"
            />
            <span
              className="h-4 w-4 rounded-full border border-slate-300"
              style={{ backgroundColor: safePreviewAccent }}
              aria-hidden="true"
            />
            <span className="font-medium text-slate-700">{current.font}</span>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="landing_primary_hex" className="block text-xs font-semibold text-slate-700">
              Primary Color (#RRGGBB)
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                aria-label="Primary color picker"
                type="color"
                value={safePreviewPrimary}
                onChange={(e) =>
                  patchDraft((prev) => ({ ...prev, primaryHex: e.target.value.toUpperCase() }))
                }
                className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
              />
              <input
                id="landing_primary_hex"
                type="text"
                maxLength={7}
                value={current.primaryHex}
                onChange={(e) =>
                  patchDraft((prev) => ({ ...prev, primaryHex: e.target.value.toUpperCase() }))
                }
                placeholder="#0F766E"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="landing_accent_hex" className="block text-xs font-semibold text-slate-700">
              Accent Color (#RRGGBB)
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                aria-label="Accent color picker"
                type="color"
                value={safePreviewAccent}
                onChange={(e) =>
                  patchDraft((prev) => ({ ...prev, accentHex: e.target.value.toUpperCase() }))
                }
                className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
              />
              <input
                id="landing_accent_hex"
                type="text"
                maxLength={7}
                value={current.accentHex}
                onChange={(e) =>
                  patchDraft((prev) => ({ ...prev, accentHex: e.target.value.toUpperCase() }))
                }
                placeholder="#14B8A6"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="landing_font_token" className="block text-xs font-semibold text-slate-700">
              Allowlisted Font Token
            </label>
            <select
              id="landing_font_token"
              value={current.font}
              onChange={(e) =>
                patchDraft((prev) => ({ ...prev, font: e.target.value as AllowedClinicFont }))
              }
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
            >
              {FONT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label} — {opt.sample}
                </option>
              ))}
            </select>
          </div>
        </div>
      </section>

      {/* Section 2: Hero & About Copy */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Sparkles className="h-4 w-4 text-teal-700" aria-hidden="true" />
          Hero &amp; About Section
        </h2>

        <div>
          <label htmlFor="landing_hero_title" className="block text-sm font-medium text-slate-800">
            Hero Headline <span className="text-red-600">*</span>
          </label>
          <input
            id="landing_hero_title"
            type="text"
            required
            maxLength={200}
            value={current.heroTitle}
            onChange={(e) => patchDraft((prev) => ({ ...prev, heroTitle: e.target.value }))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
          />
        </div>

        <div>
          <label htmlFor="landing_hero_subtitle" className="block text-sm font-medium text-slate-800">
            Hero Subtitle <span className="text-red-600">*</span>
          </label>
          <textarea
            id="landing_hero_subtitle"
            rows={2}
            required
            maxLength={600}
            value={current.heroSubtitle}
            onChange={(e) => patchDraft((prev) => ({ ...prev, heroSubtitle: e.target.value }))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
          />
        </div>

        <div>
          <label htmlFor="landing_about_text" className="block text-sm font-medium text-slate-800">
            About Your Clinic
          </label>
          <textarea
            id="landing_about_text"
            rows={3}
            maxLength={2000}
            value={current.aboutText}
            onChange={(e) => patchDraft((prev) => ({ ...prev, aboutText: e.target.value }))}
            placeholder="Share your clinic's story, sterilization standards, and dental care philosophy…"
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
          />
        </div>

        <label className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-3 cursor-pointer">
          <input
            id="landing_show_doctors"
            type="checkbox"
            checked={current.showDoctorsSection}
            onChange={(e) =>
              patchDraft((prev) => ({ ...prev, showDoctorsSection: e.target.checked }))
            }
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
          />
          <span className="text-sm text-slate-800">
            <strong className="font-semibold">Show Licensed Dental Care Team section</strong>
            <span className="block text-xs text-slate-600">
              Displays the PRC-licensed dental team callout block on your Zone 1 public landing page.
            </span>
          </span>
        </label>
      </section>

      {/* Section 3: Services Editor */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Dental Services</h2>
            <p className="text-xs text-slate-600">
              Up to 30 featured procedures displayed on your clinic landing page.
            </p>
          </div>
          <button
            type="button"
            disabled={current.services.length >= 30}
            onClick={() =>
              patchDraft((prev) => ({
                ...prev,
                services: [
                  ...prev.services,
                  { id: makeRowId('svc'), name: '', description: '', durationMinutes: '45' },
                ],
              }))
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Service
          </button>
        </div>

        {current.services.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
            No services added yet. Click &ldquo;Add Service&rdquo; to showcase your clinic treatments.
          </p>
        ) : (
          <div className="space-y-3">
            {current.services.map((service, index) => (
              <div
                key={service.id}
                className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Service #{index + 1}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove service ${service.name || index + 1}`}
                    onClick={() =>
                      patchDraft((prev) => ({
                        ...prev,
                        services: prev.services.filter((row) => row.id !== service.id),
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
                  <div>
                    <label
                      htmlFor={`service_name_${service.id}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Service Name <span className="text-red-600">*</span>
                    </label>
                    <input
                      id={`service_name_${service.id}`}
                      type="text"
                      required
                      maxLength={120}
                      value={service.name}
                      onChange={(e) =>
                        patchDraft((prev) => ({
                          ...prev,
                          services: prev.services.map((row) =>
                            row.id === service.id ? { ...row, name: e.target.value } : row,
                          ),
                        }))
                      }
                      placeholder="e.g. Oral Prophylaxis & Wellness Check"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`service_duration_${service.id}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Duration (mins)
                    </label>
                    <input
                      id={`service_duration_${service.id}`}
                      type="number"
                      min={5}
                      max={480}
                      value={service.durationMinutes}
                      onChange={(e) =>
                        patchDraft((prev) => ({
                          ...prev,
                          services: prev.services.map((row) =>
                            row.id === service.id
                              ? { ...row, durationMinutes: e.target.value }
                              : row,
                          ),
                        }))
                      }
                      placeholder="45"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={`service_desc_${service.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Description <span className="text-red-600">*</span>
                  </label>
                  <textarea
                    id={`service_desc_${service.id}`}
                    rows={2}
                    required
                    maxLength={400}
                    value={service.description}
                    onChange={(e) =>
                      patchDraft((prev) => ({
                        ...prev,
                        services: prev.services.map((row) =>
                          row.id === service.id ? { ...row, description: e.target.value } : row,
                        ),
                      }))
                    }
                    placeholder="Briefly describe what patients can expect during this visit…"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 3b: Custom Dynamic Sections (Sanitized Text-Only) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900">Custom Dynamic Sections</h2>
            <p className="text-xs text-slate-600">
              Add sanitized plain-text sections (e.g. Holiday Promo, Safety Protocol, HMO Perks) to
              your public clinic landing page.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-700">
            {current.customSections.length} custom
          </span>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            aria-label="New custom section title"
            value={newCustomTitle}
            onChange={(e) => setNewCustomTitle(e.target.value)}
            placeholder="Add custom section (e.g. Holiday Promo, Safety Protocol)"
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900"
          />
          <button
            type="button"
            disabled={current.customSections.length >= 12}
            onClick={handleAddCustomSection}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-50 shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Section
          </button>
        </div>

        {current.customSections.length > 0 && (
          <div className="space-y-3">
            {current.customSections.map((sec, idx) => (
              <div
                key={sec.id}
                className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Custom Section #{idx + 1}
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove custom section ${sec.title || idx + 1}`}
                    onClick={() =>
                      patchDraft((prev) => ({
                        ...prev,
                        customSections: prev.customSections.filter((row) => row.id !== sec.id),
                      }))
                    }
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Remove
                  </button>
                </div>

                <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
                  <div>
                    <label
                      htmlFor={`custom_sec_title_${sec.id}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Section Title *
                    </label>
                    <input
                      id={`custom_sec_title_${sec.id}`}
                      type="text"
                      required
                      maxLength={120}
                      value={sec.title}
                      onChange={(e) =>
                        patchDraft((prev) => ({
                          ...prev,
                          customSections: prev.customSections.map((row) =>
                            row.id === sec.id ? { ...row, title: e.target.value } : row,
                          ),
                        }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`custom_sec_badge_${sec.id}`}
                      className="block text-xs font-medium text-slate-700"
                    >
                      Badge (Optional)
                    </label>
                    <input
                      id={`custom_sec_badge_${sec.id}`}
                      type="text"
                      maxLength={40}
                      value={sec.badge}
                      onChange={(e) =>
                        patchDraft((prev) => ({
                          ...prev,
                          customSections: prev.customSections.map((row) =>
                            row.id === sec.id ? { ...row, badge: e.target.value } : row,
                          ),
                        }))
                      }
                      placeholder="e.g. Promo"
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor={`custom_sec_body_${sec.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Body (Plain text only) *
                  </label>
                  <textarea
                    id={`custom_sec_body_${sec.id}`}
                    rows={2}
                    required
                    maxLength={800}
                    value={sec.body}
                    onChange={(e) =>
                      patchDraft((prev) => ({
                        ...prev,
                        customSections: prev.customSections.map((row) =>
                          row.id === sec.id ? { ...row, body: e.target.value } : row,
                        ),
                      }))
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 4: Clinic Hours */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <Clock className="h-4 w-4 text-teal-700" aria-hidden="true" />
              Clinic Hours
            </h2>
            <p className="text-xs text-slate-600">
              Operating schedule rows displayed on your public landing page.
            </p>
          </div>
          <button
            type="button"
            disabled={current.clinicHours.length >= 14}
            onClick={() =>
              patchDraft((prev) => ({
                ...prev,
                clinicHours: [...prev.clinicHours, { id: makeRowId('hrs'), day: '', hours: '' }],
              }))
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Schedule Row
          </button>
        </div>

        {current.clinicHours.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500">
            No clinic hours listed yet. Add a schedule row to show operating times.
          </p>
        ) : (
          <div className="space-y-2.5">
            {current.clinicHours.map((entry, index) => (
              <div
                key={entry.id}
                className="grid gap-2.5 sm:grid-cols-[1fr_1fr_auto] items-end rounded-lg border border-slate-200 bg-slate-50/60 p-3"
              >
                <div>
                  <label
                    htmlFor={`hours_day_${entry.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Day(s)
                  </label>
                  <input
                    id={`hours_day_${entry.id}`}
                    type="text"
                    required
                    maxLength={80}
                    value={entry.day}
                    onChange={(e) =>
                      patchDraft((prev) => ({
                        ...prev,
                        clinicHours: prev.clinicHours.map((row) =>
                          row.id === entry.id ? { ...row, day: e.target.value } : row,
                        ),
                      }))
                    }
                    placeholder="Monday – Friday"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
                <div>
                  <label
                    htmlFor={`hours_time_${entry.id}`}
                    className="block text-xs font-medium text-slate-700"
                  >
                    Hours
                  </label>
                  <input
                    id={`hours_time_${entry.id}`}
                    type="text"
                    required
                    maxLength={80}
                    value={entry.hours}
                    onChange={(e) =>
                      patchDraft((prev) => ({
                        ...prev,
                        clinicHours: prev.clinicHours.map((row) =>
                          row.id === entry.id ? { ...row, hours: e.target.value } : row,
                        ),
                      }))
                    }
                    placeholder="09:00 AM – 06:00 PM"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </div>
                <button
                  type="button"
                  aria-label={`Remove schedule row ${entry.day || index + 1}`}
                  onClick={() =>
                    patchDraft((prev) => ({
                      ...prev,
                      clinicHours: prev.clinicHours.filter((row) => row.id !== entry.id),
                    }))
                  }
                  className="inline-flex h-9 items-center justify-center rounded-lg px-2.5 text-xs font-medium text-red-700 hover:bg-red-50"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Section 5: Contact Info */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
        <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Phone className="h-4 w-4 text-teal-700" aria-hidden="true" />
          Contact &amp; Location
        </h2>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="contact_phone" className="block text-xs font-semibold text-slate-700">
              Clinic Phone
            </label>
            <input
              id="contact_phone"
              type="text"
              maxLength={30}
              value={current.contactPhone}
              onChange={(e) => patchDraft((prev) => ({ ...prev, contactPhone: e.target.value }))}
              placeholder="+639171234567"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label htmlFor="contact_email" className="block text-xs font-semibold text-slate-700">
              Clinic Email
            </label>
            <input
              id="contact_email"
              type="email"
              maxLength={160}
              value={current.contactEmail}
              onChange={(e) => patchDraft((prev) => ({ ...prev, contactEmail: e.target.value }))}
              placeholder="hello@clinic.test"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor="contact_address" className="block text-xs font-semibold text-slate-700">
            Clinic Address
          </label>
          <input
            id="contact_address"
            type="text"
            maxLength={300}
            value={current.contactAddress}
            onChange={(e) => patchDraft((prev) => ({ ...prev, contactAddress: e.target.value }))}
            placeholder="Unit 402, Salcedo Medical Plaza, Makati City, Metro Manila"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>
      </section>

      {/* Footer Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
        <p className="flex items-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 text-teal-600" aria-hidden="true" />
          Sanitized tokens only — never accepts raw CSS or JS.
        </p>

        <div className="flex items-center gap-2.5">
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                setDraft(null)
                setValidationError(null)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Discard Changes
            </button>
          )}

          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {saveMutation.isPending ? 'Saving…' : 'Save & Bust Clinic Cache'}
          </button>
        </div>
      </div>
        </div>

        {/* Right 5 Cols: Live Public Booking Landing Preview */}
        <aside
          aria-label="Public Booking Landing Preview"
          className="xl:col-span-5 xl:sticky xl:top-6 rounded-[16px] border p-5 space-y-4"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="hc-font-display text-lg font-bold">
                Public Booking Landing Preview
              </h2>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                {activeTemplateOption.label}
              </p>
            </div>
            <span
              className="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--hc-success-bg)',
                color: 'var(--hc-on-success-bg)',
              }}
            >
              Live
            </span>
          </div>

          <div
            className="rounded-[12px] border p-4 space-y-3"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            {/* URL / Phone Bar */}
            <div
              className="flex items-center justify-between border-b pb-2 text-[11px]"
              style={{ borderColor: 'var(--hc-outline)' }}
            >
              <span className="hc-font-mono font-bold truncate" style={{ color: safePreviewPrimary }}>
                {isSubdomainTenantHost() ? window.location.host : `${clinicSlug}.ngititap.live`}
              </span>
              <span className="hc-font-mono shrink-0" style={{ color: 'var(--hc-on-muted)' }}>
                {current.contactPhone || '+63 917 000 0000'}
              </span>
            </div>

            {/* Hero Preview Card */}
            <div
              className="rounded-[10px] border p-3.5 space-y-2"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <span
                className="text-[10px] font-bold uppercase tracking-wider"
                style={{ color: safePreviewPrimary }}
              >
                {landingData?.clinic.name ?? clinicSlug}
              </span>
              <h3 className="hc-font-display text-lg font-bold leading-snug">
                {current.heroTitle || 'Modern Dental Care'}
              </h3>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
                {current.heroSubtitle || 'Book your dental visit online.'}
              </p>
              <div className="pt-1 flex items-center gap-2">
                <span
                  className="inline-flex rounded-md px-3 py-1 text-[11px] font-bold text-white"
                  style={{ backgroundColor: safePreviewPrimary }}
                >
                  Book an Appointment
                </span>
                <span
                  className="inline-flex rounded-md px-2.5 py-1 text-[11px] font-bold text-white"
                  style={{ backgroundColor: safePreviewAccent }}
                >
                  Patient Portal
                </span>
              </div>
            </div>

            {/* Services Preview */}
            {current.services.length > 0 && (
              <div
                className="rounded-[10px] border p-3 space-y-1.5"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center justify-between text-xs font-bold">
                  <span>Featured Services</span>
                  <span className="hc-font-mono text-[11px]" style={{ color: safePreviewPrimary }}>
                    {current.services.length} active
                  </span>
                </div>
                <ul className="space-y-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  {current.services.slice(0, 3).map((s) => (
                    <li key={s.id} className="truncate">
                      • {s.name || 'Untitled Service'}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Custom Dynamic Sections Preview */}
            {current.customSections.map((sec) => (
              <div
                key={sec.id}
                className="rounded-[10px] border p-3 space-y-1"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold">{sec.title || 'Custom Section'}</span>
                  {sec.badge && (
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold text-white shrink-0"
                      style={{ backgroundColor: safePreviewAccent }}
                    >
                      {sec.badge}
                    </span>
                  )}
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
                  {sec.body}
                </p>
              </div>
            ))}

            {/* Hours & Location Preview */}
            <div
              className="rounded-[10px] border p-3 space-y-1 text-xs"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <p className="font-bold">
                {current.contactAddress || 'Clinic address synced from Settings'}
              </p>
              <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                {current.clinicHours[0]
                  ? `${current.clinicHours[0].day}: ${current.clinicHours[0].hours}`
                  : 'Operating hours'}
                {current.contactEmail ? ` · ${current.contactEmail}` : ''}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </form>
  )
}
