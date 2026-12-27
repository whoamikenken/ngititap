import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertCircle,
  BellRing,
  Building2,
  CheckCircle2,
  Globe,
  ImagePlus,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  ApiRequestError,
  deleteClinicLogo,
  fetchClinicSettings,
  updateClinicSettings,
  uploadClinicLogo,
} from '../../lib/api'
import type {
  ClinicSettingsRecord,
  ClinicSettingsResponse,
  ClinicWorkflowSettings,
  ReminderChannel,
  TaxStatus,
  ToothNotationSystem,
} from '../../types/api'

interface ClinicProfilePanelProps {
  token: string
  clinicSlug: string
  onClinicUpdated?: (clinic: ClinicSettingsRecord) => void
}

interface ProfileDraft {
  name: string
  taxStatus: TaxStatus
  defaultToothNotation: ToothNotationSystem
  timezone: string
  workflowSettings: ClinicWorkflowSettings
}

const COMMON_TIMEZONES = [
  { value: 'Asia/Manila', label: 'Asia/Manila (Philippine Standard Time, UTC+8)' },
  { value: 'Asia/Singapore', label: 'Asia/Singapore (SGT, UTC+8)' },
  { value: 'Asia/Hong_Kong', label: 'Asia/Hong_Kong (HKT, UTC+8)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (JST, UTC+9)' },
  { value: 'Australia/Sydney', label: 'Australia/Sydney (AEST/AEDT)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (PT)' },
  { value: 'America/New_York', label: 'America/New_York (ET)' },
  { value: 'Europe/London', label: 'Europe/London (GMT/BST)' },
  { value: 'UTC', label: 'UTC (Coordinated Universal Time)' },
] as const

const DEFAULT_WORKFLOW_SETTINGS: ClinicWorkflowSettings = {
  require_online_booking_approval: false,
  auto_schedule_24h_reminder: true,
  auto_schedule_6m_recall: true,
  default_reminder_channel: 'sms',
}

function buildDraft(clinic: ClinicSettingsRecord | undefined): ProfileDraft {
  const wf = clinic?.workflow_settings_json
  return {
    name: clinic?.name ?? '',
    taxStatus: clinic?.tax_status ?? 'non_vat',
    defaultToothNotation: clinic?.default_tooth_notation ?? 'fdi',
    timezone: clinic?.timezone ?? 'Asia/Manila',
    workflowSettings: {
      require_online_booking_approval:
        wf?.require_online_booking_approval ?? DEFAULT_WORKFLOW_SETTINGS.require_online_booking_approval,
      auto_schedule_24h_reminder:
        wf?.auto_schedule_24h_reminder ?? DEFAULT_WORKFLOW_SETTINGS.auto_schedule_24h_reminder,
      auto_schedule_6m_recall:
        wf?.auto_schedule_6m_recall ?? DEFAULT_WORKFLOW_SETTINGS.auto_schedule_6m_recall,
      default_reminder_channel:
        wf?.default_reminder_channel ?? DEFAULT_WORKFLOW_SETTINGS.default_reminder_channel,
    },
  }
}

export function ClinicProfilePanel({
  token,
  clinicSlug,
  onClinicUpdated,
}: ClinicProfilePanelProps) {
  const queryClient = useQueryClient()

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'settings'],
    queryFn: () => fetchClinicSettings(token, clinicSlug),
    enabled: Boolean(token && clinicSlug),
  })

  const [draft, setDraft] = useState<ProfileDraft | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const logoInputRef = useRef<HTMLInputElement | null>(null)

  const clinic = data?.clinic
  const current = draft ?? buildDraft(clinic)
  const isDirty = draft !== null

  function patchDraft(updater: (prev: ProfileDraft) => ProfileDraft) {
    setNotice(null)
    setErrorMsg(null)
    setDraft((prev) => updater(prev ?? buildDraft(clinic)))
  }

  const updateMutation = useMutation({
    mutationFn: () =>
      updateClinicSettings(token, clinicSlug, {
        name: current.name.trim(),
        tax_status: current.taxStatus,
        default_tooth_notation: current.defaultToothNotation,
        timezone: current.timezone,
        workflow_settings_json: current.workflowSettings,
      }),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice('Clinic profile updated. Landing cache and billing tax defaults refreshed.')
      queryClient.setQueryData<ClinicSettingsResponse>(['clinic', clinicSlug, 'settings'], {
        clinic: res.clinic,
      })
      setDraft(null)
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'landing'] })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'invoices'] })
      onClinicUpdated?.(res.clinic)
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const firstFieldErr = Object.values(err.errors)[0]?.[0]
        setErrorMsg(firstFieldErr ?? err.message)
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to save clinic profile.')
      }
    },
  })

  const uploadLogoMutation = useMutation({
    mutationFn: (file: File) => uploadClinicLogo(token, clinicSlug, file),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      queryClient.setQueryData<ClinicSettingsResponse>(['clinic', clinicSlug, 'settings'], {
        clinic: res.clinic,
      })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'landing'] })
      onClinicUpdated?.(res.clinic)
      if (logoInputRef.current) {
        logoInputRef.current.value = ''
      }
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        const firstFieldErr = Object.values(err.errors)[0]?.[0]
        setErrorMsg(firstFieldErr ?? err.message)
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to upload clinic logo.')
      }
      if (logoInputRef.current) {
        logoInputRef.current.value = ''
      }
    },
  })

  const deleteLogoMutation = useMutation({
    mutationFn: () => deleteClinicLogo(token, clinicSlug),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      queryClient.setQueryData<ClinicSettingsResponse>(['clinic', clinicSlug, 'settings'], {
        clinic: res.clinic,
      })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'landing'] })
      onClinicUpdated?.(res.clinic)
    },
    onError: (err) => {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to reset clinic logo.')
    },
  })

  function handleLogoFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    setNotice(null)
    setErrorMsg(null)
    if (file.size > 2 * 1024 * 1024) {
      setErrorMsg('Clinic logo must be 2 MB or smaller (PNG, JPG, WebP, or ICO).')
      event.target.value = ''
      return
    }
    uploadLogoMutation.mutate(file)
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setNotice(null)
    setErrorMsg(null)

    if (current.name.trim().length < 2) {
      setErrorMsg('Clinic name must be at least 2 characters.')
      return
    }

    updateMutation.mutate()
  }

  if (isLoading) {
    return (
      <div className="max-w-2xl space-y-4">
        <SkeletonBlock
          variant="rows"
          count={3}
          label="Loading clinic profile settings..."
        />
      </div>
    )
  }

  if (isError || !clinic) {
    return (
      <div
        role="alert"
        className="rounded-xl border p-4 text-sm"
        style={{
          backgroundColor: 'var(--hc-error-bg)',
          borderColor: 'var(--hc-error)',
          color: 'var(--hc-on-error-bg)',
        }}
      >
        {error instanceof Error ? error.message : 'Unable to load clinic profile settings.'}
      </div>
    )
  }

  return (
    <div className="max-w-2xl space-y-6">
      {/* Plan & Tenant Summary Card */}
      <div
        className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-center gap-3">
          {clinic.logo_url ? (
            <img
              src={clinic.logo_url}
              alt={`${clinic.name} logo`}
              className="h-11 w-11 rounded-xl border object-cover"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
              }}
            />
          ) : (
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--hc-primary)',
                color: 'var(--hc-on-primary)',
              }}
            >
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
          <div>
            <p className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              {clinic.name}
            </p>
            <p
              className="hc-font-mono tabular-nums text-xs"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              slug: {clinic.slug}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span
            className="rounded-full border px-2.5 py-1 font-semibold"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            Plan: {clinic.plan_tier.replace('_', ' ')}
          </span>
          <span
            className="hc-font-mono tabular-nums rounded-full border px-2.5 py-1 font-semibold"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            Patient Cap: {clinic.patient_cap}
          </span>
        </div>
      </div>

      {/* Clinic Logo & Browser Tab Favicon Upload */}
      <div
        className="rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-center gap-3.5">
          {clinic.logo_url ? (
            <img
              src={clinic.logo_url}
              alt={`${clinic.name} uploaded logo preview`}
              className="h-14 w-14 rounded-xl border object-cover"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            />
          ) : (
            <div
              className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-muted)',
              }}
            >
              <ImagePlus className="h-6 w-6" aria-hidden="true" />
            </div>
          )}
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              Clinic Logo &amp; Browser Tab Icon
            </h3>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              PNG, JPG, WebP, or ICO (max 2 MB). Automatically updates your landing page, login
              panel, sidebar brand mark, and browser tab favicon.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={logoInputRef}
            id="clinic-logo-upload"
            type="file"
            accept="image/png,image/jpeg,image/webp,image/x-icon,.ico"
            onChange={handleLogoFileChange}
            className="sr-only"
          />
          <label
            htmlFor="clinic-logo-upload"
            className={`hc-btn-primary inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              uploadLogoMutation.isPending ? 'pointer-events-none opacity-60' : ''
            }`}
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            {uploadLogoMutation.isPending
              ? 'Uploading…'
              : clinic.logo_url
                ? 'Replace Logo'
                : 'Upload Logo'}
          </label>

          {clinic.logo_url && (
            <button
              type="button"
              onClick={() => deleteLogoMutation.mutate()}
              disabled={deleteLogoMutation.isPending}
              className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold disabled:opacity-60"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {deleteLogoMutation.isPending ? 'Resetting…' : 'Reset Default'}
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            borderColor: 'var(--hc-success)',
            color: 'var(--hc-on-success-bg)',
          }}
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label
            htmlFor="clinic_profile_name"
            className="block text-sm font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Clinic Display Name <span style={{ color: 'var(--hc-error)' }}>*</span>
          </label>
          <input
            id="clinic_profile_name"
            type="text"
            required
            minLength={2}
            maxLength={160}
            value={current.name}
            onChange={(e) => patchDraft((prev) => ({ ...prev, name: e.target.value }))}
            className="mt-1.5 w-full rounded-lg border px-3.5 py-2 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
          <p className="mt-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Displayed on your Zone 1 public page, Zone 2 locked sign-in badge, and printed receipts.
          </p>
        </div>

        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
            Philippine BIR Tax Status
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition"
              style={{
                backgroundColor:
                  current.taxStatus === 'non_vat' ? 'var(--hc-surface-low)' : 'var(--hc-card)',
                borderColor:
                  current.taxStatus === 'non_vat' ? 'var(--hc-primary)' : 'var(--hc-outline)',
                boxShadow:
                  current.taxStatus === 'non_vat' ? '0 0 0 1px var(--hc-primary)' : undefined,
              }}
            >
              <input
                type="radio"
                name="tax_status"
                value="non_vat"
                checked={current.taxStatus === 'non_vat'}
                onChange={() => patchDraft((prev) => ({ ...prev, taxStatus: 'non_vat' }))}
                className="mt-0.5 h-4 w-4"
                style={{ accentColor: 'var(--hc-primary)' }}
              />
              <div>
                <span className="block text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                  Non-VAT Registered
                </span>
                <span className="mt-0.5 block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  0% VAT. Senior/PWD invoices deduct 20% directly from the subtotal.
                </span>
              </div>
            </label>

            <label
              className="flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition"
              style={{
                backgroundColor:
                  current.taxStatus === 'vat_registered'
                    ? 'var(--hc-surface-low)'
                    : 'var(--hc-card)',
                borderColor:
                  current.taxStatus === 'vat_registered'
                    ? 'var(--hc-primary)'
                    : 'var(--hc-outline)',
                boxShadow:
                  current.taxStatus === 'vat_registered'
                    ? '0 0 0 1px var(--hc-primary)'
                    : undefined,
              }}
            >
              <input
                type="radio"
                name="tax_status"
                value="vat_registered"
                checked={current.taxStatus === 'vat_registered'}
                onChange={() => patchDraft((prev) => ({ ...prev, taxStatus: 'vat_registered' }))}
                className="mt-0.5 h-4 w-4"
                style={{ accentColor: 'var(--hc-primary)' }}
              />
              <div>
                <span className="block text-sm font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                  12% VAT-Registered
                </span>
                <span className="mt-0.5 block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  VAT-inclusive pricing. Senior/PWD invoices remove 12% VAT first, then deduct 20%.
                </span>
              </div>
            </label>
          </div>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Existing invoices keep their historical tax snapshot; changes apply to newly created invoices.
          </p>
        </fieldset>

        <div>
          <label
            htmlFor="clinic_default_tooth_notation"
            className="block text-sm font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Default Odontogram Tooth Notation
          </label>
          <select
            id="clinic_default_tooth_notation"
            value={current.defaultToothNotation}
            onChange={(e) =>
              patchDraft((prev) => ({
                ...prev,
                defaultToothNotation: e.target.value as ToothNotationSystem,
              }))
            }
            className="mt-1.5 w-full rounded-lg border px-3.5 py-2 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <option value="fdi">FDI Two-Digit (ISO 3950 — Philippine standard, e.g. 16, 46)</option>
            <option value="universal">Universal Numbering System (e.g. 3, 30)</option>
            <option value="palmer">Palmer Notation (e.g. UR6 / 6┘)</option>
          </select>
          <p className="mt-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            All clinical records remain stored canonically as FDI ISO 3950; this sets the default display mode.
          </p>
        </div>

        {/* Clinic Timezone */}
        <div>
          <label
            htmlFor="clinic_timezone"
            className="flex items-center gap-1.5 text-sm font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <Globe className="h-4 w-4" aria-hidden="true" />
            Clinic Timezone
          </label>
          <select
            id="clinic_timezone"
            value={current.timezone}
            onChange={(e) =>
              patchDraft((prev) => ({
                ...prev,
                timezone: e.target.value,
              }))
            }
            className="mt-1.5 w-full rounded-lg border px-3.5 py-2 text-sm"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            {!COMMON_TIMEZONES.some((tz) => tz.value === current.timezone) && (
              <option value={current.timezone}>{current.timezone}</option>
            )}
            {COMMON_TIMEZONES.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Used for daily schedule boundaries, real-time booking slot windows, dashboard KPIs, and
            patient reminder formatting. Defaults to Asia/Manila (PHT).
          </p>
        </div>

        {/* Workflow Automation & Recall Toggles */}
        <fieldset
          className="rounded-xl border p-4 space-y-3.5"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <legend
            className="flex items-center gap-1.5 px-1 text-sm font-semibold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            <BellRing className="h-4 w-4" aria-hidden="true" />
            Workflow Automation &amp; Recall Lifecycle
          </legend>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={current.workflowSettings.require_online_booking_approval}
              onChange={(e) =>
                patchDraft((prev) => ({
                  ...prev,
                  workflowSettings: {
                    ...prev.workflowSettings,
                    require_online_booking_approval: e.target.checked,
                  },
                }))
              }
              className="mt-0.5 h-4 w-4 rounded"
              style={{ accentColor: 'var(--hc-primary)' }}
            />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                Require front-desk approval for online bookings
              </span>
              <span className="block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Patient portal bookings enter the Pending Approval queue until approved by staff.
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={current.workflowSettings.auto_schedule_24h_reminder}
              onChange={(e) =>
                patchDraft((prev) => ({
                  ...prev,
                  workflowSettings: {
                    ...prev.workflowSettings,
                    auto_schedule_24h_reminder: e.target.checked,
                  },
                }))
              }
              className="mt-0.5 h-4 w-4 rounded"
              style={{ accentColor: 'var(--hc-primary)' }}
            />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                Auto-schedule 24-hour appointment confirmation reminders
              </span>
              <span className="block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Automatically queues a reminder 24 hours prior when an online booking is approved.
              </span>
            </span>
          </label>

          <label className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={current.workflowSettings.auto_schedule_6m_recall}
              onChange={(e) =>
                patchDraft((prev) => ({
                  ...prev,
                  workflowSettings: {
                    ...prev.workflowSettings,
                    auto_schedule_6m_recall: e.target.checked,
                  },
                }))
              }
              className="mt-0.5 h-4 w-4 rounded"
              style={{ accentColor: 'var(--hc-primary)' }}
            />
            <span className="space-y-0.5">
              <span className="block text-sm font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                Auto-schedule 6-month preventive recall on visit completion
              </span>
              <span className="block text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Creates a 6-month oral prophylaxis recall reminder whenever a visit is marked
                completed.
              </span>
            </span>
          </label>

          <div className="pt-1">
            <label
              htmlFor="clinic_default_reminder_channel"
              className="block text-xs font-semibold uppercase tracking-wider"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Default Automated Reminder Channel
            </label>
            <select
              id="clinic_default_reminder_channel"
              value={current.workflowSettings.default_reminder_channel}
              onChange={(e) =>
                patchDraft((prev) => ({
                  ...prev,
                  workflowSettings: {
                    ...prev.workflowSettings,
                    default_reminder_channel: e.target.value as ReminderChannel,
                  },
                }))
              }
              className="mt-1.5 w-full max-w-xs rounded-lg border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              <option value="sms">SMS (+63 Mobile)</option>
              <option value="email">Email</option>
            </select>
          </div>
        </fieldset>

        <div
          className="flex flex-wrap items-center justify-end gap-2.5 border-t pt-4"
          style={{ borderColor: 'var(--hc-outline)' }}
        >
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                setDraft(null)
                setErrorMsg(null)
              }}
              className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Discard
            </button>
          )}
          <button
            type="submit"
            disabled={updateMutation.isPending}
            className="hc-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold disabled:opacity-60"
          >
            {updateMutation.isPending ? 'Saving…' : 'Save Clinic Settings'}
          </button>
        </div>
      </form>
    </div>
  )
}
