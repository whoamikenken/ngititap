import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, CheckCircle2, Globe, Pencil, Plus, Search, Tag, X } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { ApiRequestError } from '../../lib/api'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import {
  centavosToPesoInput,
  formatPhpCentavos,
  parsePesoInputToCentavos,
} from '../billing/billingMath'
import {
  type ClinicProcedureRecord,
  DEFAULT_PROCEDURE_CATEGORIES,
  createClinicProcedure,
  deleteClinicProcedure,
  fetchClinicProcedures,
  updateClinicProcedure,
} from './proceduresApi'

interface ProcedureCatalogPanelProps {
  token: string
  clinicSlug: string
}

export function ProcedureCatalogPanel({ token, clinicSlug }: ProcedureCatalogPanelProps) {
  const queryClient = useQueryClient()

  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [showForm, setShowForm] = useState(false)
  const [editing, setEditing] = useState<ClinicProcedureRecord | null>(null)

  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [category, setCategory] = useState<string>('Preventive & Hygiene')
  const [description, setDescription] = useState('')
  const [pricePeso, setPricePeso] = useState('1500.00')
  const [durationMinutes, setDurationMinutes] = useState('45')
  const [isVatExemptEligible, setIsVatExemptEligible] = useState(false)
  const [isPublicOnLanding, setIsPublicOnLanding] = useState(false)
  const [isActive, setIsActive] = useState(true)

  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const queryKey = ['clinic', clinicSlug, 'procedures', debouncedSearch, categoryFilter] as const

  const { data, isLoading, isError, error } = useQuery({
    queryKey,
    queryFn: () =>
      fetchClinicProcedures(token, clinicSlug, {
        q: debouncedSearch,
        category: categoryFilter,
        active: 'all',
      }),
  })

  const procedures = data?.data ?? []
  const meta = data?.meta

  function resetForm() {
    setEditing(null)
    setCode('')
    setName('')
    setCategory('Preventive & Hygiene')
    setDescription('')
    setPricePeso('1500.00')
    setDurationMinutes('45')
    setIsVatExemptEligible(false)
    setIsPublicOnLanding(false)
    setIsActive(true)
    setErrorMsg(null)
  }

  function openCreate() {
    resetForm()
    setShowForm(true)
  }

  function openEdit(proc: ClinicProcedureRecord) {
    setEditing(proc)
    setCode(proc.code ?? '')
    setName(proc.name)
    setCategory(proc.category)
    setDescription(proc.description ?? '')
    setPricePeso(centavosToPesoInput(proc.default_price_centavos))
    setDurationMinutes(String(proc.default_duration_minutes))
    setIsVatExemptEligible(proc.is_vat_exempt_eligible)
    setIsPublicOnLanding(proc.is_public_on_landing)
    setIsActive(proc.is_active)
    setErrorMsg(null)
    setShowForm(true)
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const payload = {
        code: code.trim() || null,
        name: name.trim(),
        category: category.trim() || 'General Dentistry',
        description: description.trim() || null,
        default_price_centavos: parsePesoInputToCentavos(pricePeso),
        default_duration_minutes: Math.max(
          5,
          Math.min(480, Number.parseInt(durationMinutes || '30', 10) || 30),
        ),
        is_vat_exempt_eligible: isVatExemptEligible,
        is_public_on_landing: isPublicOnLanding,
        is_active: isActive,
      }

      if (editing) {
        return updateClinicProcedure(token, clinicSlug, editing.id, payload)
      }
      return createClinicProcedure(token, clinicSlug, payload)
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      setShowForm(false)
      resetForm()
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'procedures'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Unable to save procedure.',
      )
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (procedureId: string) => deleteClinicProcedure(token, clinicSlug, procedureId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'procedures'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Unable to archive procedure.',
      )
    },
  })

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) {
      setErrorMsg('Procedure name is required.')
      return
    }
    saveMutation.mutate()
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Procedure &amp; Fee Catalog</h2>
          <p className="text-xs text-slate-600">
            Standardize CDT/clinic procedure codes, peso fees, chairside durations, and optional
            Zone 1 public landing page listings.
          </p>
        </div>

        <button
          type="button"
          onClick={() => (showForm ? setShowForm(false) : openCreate())}
          className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          {showForm ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Close Form
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Procedure
            </>
          )}
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Catalog Procedures
          </p>
          <p className="hc-font-mono mt-1 text-xl font-bold text-slate-900">
            {meta?.total ?? procedures.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Active for Charting &amp; Billing
          </p>
          <p className="hc-font-mono mt-1 text-xl font-bold text-emerald-700">
            {meta?.active_count ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Published on Landing Page
          </p>
          <p className="hc-font-mono mt-1 text-xl font-bold text-sky-700">
            {meta?.public_count ?? 0}
          </p>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-900"
        >
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-medium text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {/* Create / Edit Form */}
      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="rounded-2xl border border-slate-200 bg-slate-50 p-5 space-y-4"
        >
          <h3 className="text-sm font-bold text-slate-900">
            {editing ? `Edit Procedure: ${editing.name}` : 'New Clinic Procedure'}
          </h3>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-3">
              <label htmlFor="proc_code" className="block text-xs font-semibold text-slate-700">
                Code (Optional)
              </label>
              <input
                id="proc_code"
                type="text"
                maxLength={32}
                placeholder="e.g. D1110"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="hc-font-mono mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs uppercase"
              />
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="proc_name" className="block text-xs font-semibold text-slate-700">
                Procedure Name *
              </label>
              <input
                id="proc_name"
                type="text"
                required
                placeholder="e.g. Oral Prophylaxis & Scaling"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>

            <div className="sm:col-span-4">
              <label htmlFor="proc_category" className="block text-xs font-semibold text-slate-700">
                Category
              </label>
              <select
                id="proc_category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {DEFAULT_PROCEDURE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-4">
              <label htmlFor="proc_price" className="block text-xs font-semibold text-slate-700">
                Default Fee (PHP ₱) *
              </label>
              <input
                id="proc_price"
                type="text"
                inputMode="decimal"
                required
                placeholder="1500.00"
                value={pricePeso}
                onChange={(e) => setPricePeso(e.target.value)}
                className="hc-font-mono mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums"
              />
            </div>

            <div className="sm:col-span-3">
              <label htmlFor="proc_duration" className="block text-xs font-semibold text-slate-700">
                Duration (mins)
              </label>
              <input
                id="proc_duration"
                type="number"
                min={5}
                max={480}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="hc-font-mono mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs tabular-nums"
              />
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="proc_desc" className="block text-xs font-semibold text-slate-700">
                Description (Optional)
              </label>
              <input
                id="proc_desc"
                type="text"
                placeholder="Short patient-friendly description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-800">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isVatExemptEligible}
                onChange={(e) => setIsVatExemptEligible(e.target.checked)}
              />
              <span>SC/PWD VAT-Exempt Eligible</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isPublicOnLanding}
                onChange={(e) => setIsPublicOnLanding(e.target.checked)}
              />
              <span>Publish on Public Landing Page</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Active</span>
            </label>
          </div>

          <div className="flex items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={saveMutation.isPending}
              className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {saveMutation.isPending
                ? 'Saving…'
                : editing
                  ? 'Update Procedure'
                  : 'Save Procedure'}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowForm(false)
                resetForm()
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Search & Category Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Search procedures"
            placeholder="Search by code, name, or category…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs"
          />
        </div>

        <select
          aria-label="Filter by category"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
        >
          <option value="all">All Categories</option>
          {DEFAULT_PROCEDURE_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      {isLoading ? (
        <SkeletonBlock variant="table" count={4} label="Loading procedure catalog..." />
      ) : isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-800">
          {error instanceof Error ? error.message : 'Unable to load clinic procedure catalog.'}
        </div>
      ) : procedures.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center space-y-2">
          <Tag className="mx-auto h-6 w-6 text-slate-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-slate-800">No procedures in your catalog yet</p>
          <p className="text-xs text-slate-500">
            Add your standard dental services and peso fees for one-click selection in Treatment
            Plans and Billing.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <th className="py-2.5 px-3 font-semibold">Code</th>
                <th className="py-2.5 px-3 font-semibold">Procedure</th>
                <th className="py-2.5 px-3 font-semibold">Category</th>
                <th className="py-2.5 px-3 font-semibold text-right">Default Fee</th>
                <th className="py-2.5 px-3 font-semibold text-right">Duration</th>
                <th className="py-2.5 px-3 font-semibold">Flags</th>
                <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {procedures.map((proc) => (
                <tr key={proc.id} className={!proc.is_active ? 'opacity-60' : ''}>
                  <td className="py-2.5 px-3 hc-font-mono font-semibold text-slate-700">
                    {proc.code ?? '—'}
                  </td>
                  <td className="py-2.5 px-3">
                    <p className="font-semibold text-slate-900">{proc.name}</p>
                    {proc.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-1">{proc.description}</p>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600">{proc.category}</td>
                  <td className="py-2.5 px-3 text-right hc-font-mono font-bold tabular-nums text-slate-900">
                    {formatPhpCentavos(proc.default_price_centavos)}
                  </td>
                  <td className="py-2.5 px-3 text-right hc-font-mono tabular-nums text-slate-600">
                    {proc.default_duration_minutes}m
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap gap-1">
                      {proc.is_active ? (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                          <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                          Active
                        </span>
                      ) : (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600">
                          Inactive
                        </span>
                      )}
                      {proc.is_public_on_landing && (
                        <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800">
                          <Globe className="h-3 w-3" aria-hidden="true" />
                          Public
                        </span>
                      )}
                      {proc.is_vat_exempt_eligible && (
                        <span className="rounded-full bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-800">
                          SC/PWD
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2.5 px-3 text-right">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Edit ${proc.name}`}
                        onClick={() => openEdit(proc)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Archive ${proc.name}`}
                        disabled={archiveMutation.isPending}
                        onClick={() => archiveMutation.mutate(proc.id)}
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
