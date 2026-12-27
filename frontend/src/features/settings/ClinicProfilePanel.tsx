import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, Building2, CheckCircle2, ImagePlus, RotateCcw, Trash2 } from 'lucide-react'
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react'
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
}

function buildDraft(clinic: ClinicSettingsRecord | undefined): ProfileDraft {
  return {
    name: clinic?.name ?? '',
    taxStatus: clinic?.tax_status ?? 'non_vat',
    defaultToothNotation: clinic?.default_tooth_notation ?? 'fdi',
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
      <div className="py-10 text-center text-sm text-slate-500">
        Loading clinic profile settings…
      </div>
    )
  }

  if (isError || !clinic) {
    return (
      <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {error instanceof Error ? error.message : 'Unable to load clinic profile settings.'}
      </div>
    )
  }

  return (
    <div className="max-w-2xl space-y-6">
      {/* Plan & Tenant Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {clinic.logo_url ? (
            <img
              src={clinic.logo_url}
              alt={`${clinic.name} logo`}
              className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-cover"
            />
          ) : (
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-900 text-white">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
          <div>
            <p className="text-sm font-bold text-slate-900">{clinic.name}</p>
            <p className="hc-font-mono tabular-nums text-xs text-slate-600">
              slug: {clinic.slug}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="rounded-full bg-white px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-200">
            Plan: {clinic.plan_tier.replace('_', ' ')}
          </span>
          <span className="hc-font-mono tabular-nums rounded-full bg-white px-2.5 py-1 font-semibold text-slate-700 ring-1 ring-slate-200">
            Patient Cap: {clinic.patient_cap}
          </span>
        </div>
      </div>

      {/* Clinic Logo & Browser Tab Favicon Upload */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          {clinic.logo_url ? (
            <img
              src={clinic.logo_url}
              alt={`${clinic.name} uploaded logo preview`}
              className="h-14 w-14 rounded-xl border border-slate-200 bg-slate-50 object-cover"
            />
          ) : (
            <div className="flex h-14 w-14 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-400">
              <ImagePlus className="h-6 w-6" aria-hidden="true" />
            </div>
          )}
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-slate-900">Clinic Logo &amp; Browser Tab Icon</h3>
            <p className="text-xs text-slate-600">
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
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 ${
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
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60"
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
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label htmlFor="clinic_profile_name" className="block text-sm font-semibold text-slate-800">
            Clinic Display Name <span className="text-red-600">*</span>
          </label>
          <input
            id="clinic_profile_name"
            type="text"
            required
            minLength={2}
            maxLength={160}
            value={current.name}
            onChange={(e) => patchDraft((prev) => ({ ...prev, name: e.target.value }))}
            className="mt-1.5 w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900"
          />
          <p className="mt-1 text-xs text-slate-500">
            Displayed on your Zone 1 public page, Zone 2 locked sign-in badge, and printed receipts.
          </p>
        </div>

        <fieldset className="space-y-2.5">
          <legend className="text-sm font-semibold text-slate-800">
            Philippine BIR Tax Status
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                current.taxStatus === 'non_vat'
                  ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="tax_status"
                value="non_vat"
                checked={current.taxStatus === 'non_vat'}
                onChange={() => patchDraft((prev) => ({ ...prev, taxStatus: 'non_vat' }))}
                className="mt-0.5 h-4 w-4 text-slate-900"
              />
              <div>
                <span className="block text-sm font-semibold text-slate-900">
                  Non-VAT Registered
                </span>
                <span className="mt-0.5 block text-xs text-slate-600">
                  0% VAT. Senior/PWD invoices deduct 20% directly from the subtotal.
                </span>
              </div>
            </label>

            <label
              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition ${
                current.taxStatus === 'vat_registered'
                  ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                  : 'border-slate-200 bg-white hover:bg-slate-50'
              }`}
            >
              <input
                type="radio"
                name="tax_status"
                value="vat_registered"
                checked={current.taxStatus === 'vat_registered'}
                onChange={() => patchDraft((prev) => ({ ...prev, taxStatus: 'vat_registered' }))}
                className="mt-0.5 h-4 w-4 text-slate-900"
              />
              <div>
                <span className="block text-sm font-semibold text-slate-900">
                  12% VAT-Registered
                </span>
                <span className="mt-0.5 block text-xs text-slate-600">
                  VAT-inclusive pricing. Senior/PWD invoices remove 12% VAT first, then deduct 20%.
                </span>
              </div>
            </label>
          </div>
          <p className="text-xs text-slate-500">
            Existing invoices keep their historical tax snapshot; changes apply to newly created invoices.
          </p>
        </fieldset>

        <div>
          <label
            htmlFor="clinic_default_tooth_notation"
            className="block text-sm font-semibold text-slate-800"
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
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900"
          >
            <option value="fdi">FDI Two-Digit (ISO 3950 — Philippine standard, e.g. 16, 46)</option>
            <option value="universal">Universal Numbering System (e.g. 3, 30)</option>
            <option value="palmer">Palmer Notation (e.g. UR6 / 6┘)</option>
          </select>
          <p className="mt-1 text-xs text-slate-500">
            All clinical records remain stored canonically as FDI ISO 3950; this sets the default display mode.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
          {isDirty && (
            <button
              type="button"
              onClick={() => {
                setDraft(null)
                setErrorMsg(null)
              }}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              Discard
            </button>
          )}
          <button
            type="submit"
            disabled={updateMutation.isPending}
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
          >
            {updateMutation.isPending ? 'Saving…' : 'Save Clinic Settings'}
          </button>
        </div>
      </form>
    </div>
  )
}
