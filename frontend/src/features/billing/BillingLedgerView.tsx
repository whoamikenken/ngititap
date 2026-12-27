import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  CheckCircle2,
  CreditCard,
  Plus,
  Printer,
  Receipt,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import {
  ApiRequestError,
  apiRequest,
  createInvoice,
  fetchInvoices,
  fetchPatients,
  recordInvoicePayment,
  voidInvoice,
} from '../../lib/api'
import type {
  InvoiceRecord,
  InvoiceStatus,
  PaymentMethod,
  TaxStatus,
} from '../../types/api'

type BillingInvoiceRecord = InvoiceRecord & {
  official_receipt_number?: string | null
  official_receipt_issued_at?: string | null
}

interface IssueOfficialReceiptResponse {
  message: string
  official_receipt_number: string
  official_receipt_issued_at: string
  invoice: BillingInvoiceRecord
}

function issueOfficialReceipt(
  token: string,
  clinicSlug: string,
  invoiceId: string,
): Promise<IssueOfficialReceiptResponse> {
  return apiRequest<IssueOfficialReceiptResponse>(
    `/api/v1/invoices/${encodeURIComponent(invoiceId)}/official-receipt`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}
import { fetchClinicDentists } from '../roster/rosterApi'
import { fetchClinicProcedures } from '../settings/proceduresApi'
import {
  calculatePhilippineBilling,
  centavosToPesoInput,
  formatPhpCentavos,
  parsePesoInputToCentavos,
} from './billingMath'

interface BillingLedgerViewProps {
  token: string
  clinicSlug: string
  clinicName: string
}

interface DraftLineItem {
  id: string
  description: string
  quantity: number
  unitPricePeso: string
  procedureId?: string | null
  dentistUserId?: string | null
}

const PROCEDURE_PRESETS: { description: string; unitPricePeso: string }[] = [
  { description: 'Oral Prophylaxis & Scaling', unitPricePeso: '1500.00' },
  { description: 'Composite Restoration (1 Surface)', unitPricePeso: '2000.00' },
  { description: 'Orthodontic Monthly Adjustment', unitPricePeso: '2500.00' },
  { description: 'Simple Tooth Extraction', unitPricePeso: '1800.00' },
  { description: 'Periapical Digital X-Ray', unitPricePeso: '560.00' },
]

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'gcash', label: 'GCash' },
  { value: 'maya', label: 'Maya' },
  { value: 'bank_transfer', label: 'Bank Transfer' },
  { value: 'card', label: 'Debit / Credit Card' },
  { value: 'hmo', label: 'HMO Coverage' },
]

function statusBadgeClasses(status: InvoiceStatus): string {
  switch (status) {
    case 'paid':
      return 'bg-emerald-100 text-emerald-800'
    case 'partially_paid':
      return 'bg-amber-100 text-amber-800'
    case 'voided':
      return 'bg-red-100 text-red-800'
    case 'draft':
      return 'bg-slate-200 text-slate-700'
    case 'issued':
    default:
      return 'bg-sky-100 text-sky-800'
  }
}

function formatStatusLabel(status: InvoiceStatus): string {
  return status.replace('_', ' ')
}

function makeLineItem(
  description = '',
  unitPricePeso = '',
  procedureId: string | null = null,
): DraftLineItem {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    description,
    quantity: 1,
    unitPricePeso,
    procedureId,
    dentistUserId: null,
  }
}

export function BillingLedgerView({
  token,
  clinicSlug,
  clinicName,
}: BillingLedgerViewProps) {
  const queryClient = useQueryClient()

  // Filter & selection state
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [statusFilter, setStatusFilter] = useState<InvoiceStatus | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  // New Invoice form state
  const [patientId, setPatientId] = useState('')
  const [invoiceDentistId, setInvoiceDentistId] = useState('')
  const [isSeniorOrPwd, setIsSeniorOrPwd] = useState(false)
  const [seniorPwdIdNumber, setSeniorPwdIdNumber] = useState('')
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([
    makeLineItem('Oral Prophylaxis & Scaling', '1500.00'),
  ])

  // Payment recorder state (scoped per selected invoice)
  const [paymentAmountPeso, setPaymentAmountPeso] = useState<string | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentRef, setPaymentRef] = useState('')
  const [paymentNotes, setPaymentNotes] = useState('')

  // Void confirmation state
  const [showVoidBox, setShowVoidBox] = useState(false)
  const [voidReason, setVoidReason] = useState('')

  // BIR Official Receipt preview modal state
  const [orPreviewInvoice, setOrPreviewInvoice] = useState<BillingInvoiceRecord | null>(null)

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ['clinic', clinicSlug, 'invoices', debouncedSearch, statusFilter],
    queryFn: () => fetchInvoices(token, clinicSlug, { q: debouncedSearch, status: statusFilter }),
  })

  const { data: patientsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', 'billing-select'],
    queryFn: () => fetchPatients(token, clinicSlug, { archived: 'exclude' }),
  })

  const { data: dentistsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'dentists', 'billing-select'],
    queryFn: () => fetchClinicDentists(token, clinicSlug),
  })

  const { data: catalogData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'procedures', 'billing-quickpick'],
    queryFn: () => fetchClinicProcedures(token, clinicSlug, { active: 'true' }),
  })

  const clinicTaxStatus: TaxStatus = data?.meta.clinic_tax_status ?? 'non_vat'
  const invoices = (data?.data ?? []) as BillingInvoiceRecord[]
  const patients = patientsData?.data ?? []
  const dentists = dentistsData?.data ?? []
  const catalogProcedures = catalogData?.data ?? []

  const selectedInvoice: BillingInvoiceRecord | null =
    invoices.find((inv) => inv.id === selectedId) ?? invoices[0] ?? null

  const effectivePatientId = patientId || patients[0]?.id || ''

  // Live BIR / SC-PWD exact centavo receipt preview
  const draftLineTotals = useMemo(
    () =>
      lineItems.map((item) => {
        const qty = Math.max(1, Math.trunc(item.quantity || 1))
        const unitCentavos = parsePesoInputToCentavos(item.unitPricePeso)
        return {
          ...item,
          qty,
          unitCentavos,
          lineTotalCentavos: qty * unitCentavos,
        }
      }),
    [lineItems],
  )

  const draftSubtotalCentavos = useMemo(
    () => draftLineTotals.reduce((acc, item) => acc + item.lineTotalCentavos, 0),
    [draftLineTotals],
  )

  const liveBreakdown = useMemo(
    () => calculatePhilippineBilling(draftSubtotalCentavos, clinicTaxStatus, isSeniorOrPwd),
    [draftSubtotalCentavos, clinicTaxStatus, isSeniorOrPwd],
  )

  const createMutation = useMutation({
    mutationFn: () => {
      if (!effectivePatientId) {
        throw new Error('Please select a patient before issuing an invoice.')
      }
      const validItems = draftLineTotals
        .filter((item) => item.description.trim().length > 0)
        .map((item) => ({
          description: item.description.trim(),
          quantity: item.qty,
          unit_price_centavos: item.unitCentavos,
          procedure_id: item.procedureId ?? null,
          dentist_user_id: item.dentistUserId || null,
        }))

      if (validItems.length === 0) {
        throw new Error('Add at least one procedure or line item.')
      }

      return createInvoice(token, clinicSlug, {
        patient_id: effectivePatientId,
        dentist_user_id: invoiceDentistId || null,
        is_senior_or_pwd: isSeniorOrPwd,
        senior_pwd_id_number: isSeniorOrPwd ? seniorPwdIdNumber.trim() : null,
        status: 'issued',
        items: validItems,
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Issued ${res.invoice.invoice_number} for ${formatPhpCentavos(res.invoice.total_centavos)}.`)
      setShowCreateForm(false)
      setInvoiceDentistId('')
      setIsSeniorOrPwd(false)
      setSeniorPwdIdNumber('')
      setLineItems([makeLineItem('Oral Prophylaxis & Scaling', '1500.00')])
      setSelectedId(res.invoice.id)
      setPaymentAmountPeso(null)
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'invoices'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError || err instanceof Error ? err.message : 'Failed to issue invoice.')
    },
  })

  const paymentMutation = useMutation({
    mutationFn: (invoice: InvoiceRecord) => {
      const amountCentavos = parsePesoInputToCentavos(
        paymentAmountPeso ?? centavosToPesoInput(invoice.balance_due_centavos),
      )
      if (amountCentavos <= 0) {
        throw new Error('Enter a valid payment amount greater than ₱0.00.')
      }
      return recordInvoicePayment(token, clinicSlug, invoice.id, {
        amount_centavos: amountCentavos,
        method: paymentMethod,
        reference_number: paymentRef.trim() || null,
        notes: paymentNotes.trim() || null,
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Recorded ${formatPhpCentavos(res.payment.amount_centavos)} (${res.payment.method.replace('_', ' ')}) on ${res.invoice.invoice_number}.`,
      )
      setPaymentAmountPeso(null)
      setPaymentRef('')
      setPaymentNotes('')
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'invoices'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError || err instanceof Error ? err.message : 'Failed to record payment.')
    },
  })

  const voidMutation = useMutation({
    mutationFn: (invoice: InvoiceRecord) => {
      if (voidReason.trim().length < 3) {
        throw new Error('Provide an audit reason (at least 3 characters) to void this invoice.')
      }
      return voidInvoice(token, clinicSlug, invoice.id, {
        void_reason: voidReason.trim(),
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Voided ${res.invoice.invoice_number}. Record retained in audit ledger.`)
      setShowVoidBox(false)
      setVoidReason('')
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'invoices'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError || err instanceof Error ? err.message : 'Failed to void invoice.')
    },
  })

  const issueOrMutation = useMutation({
    mutationFn: (invoice: BillingInvoiceRecord) =>
      issueOfficialReceipt(token, clinicSlug, invoice.id),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Official Receipt ${res.official_receipt_number} issued and ready to print.`)
      setOrPreviewInvoice({
        ...res.invoice,
        official_receipt_number: res.official_receipt_number,
        official_receipt_issued_at: res.official_receipt_issued_at,
      })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'invoices'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Failed to issue Official Receipt.',
      )
    },
  })

  function handleCreateSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMsg(null)
    createMutation.mutate()
  }

  function handlePaymentSubmit(e: FormEvent<HTMLFormElement>, invoice: InvoiceRecord) {
    e.preventDefault()
    setErrorMsg(null)
    paymentMutation.mutate(invoice)
  }

  function handleVoidSubmit(e: FormEvent<HTMLFormElement>, invoice: InvoiceRecord) {
    e.preventDefault()
    setErrorMsg(null)
    voidMutation.mutate(invoice)
  }

  function updateLineItem(id: string, patch: Partial<DraftLineItem>) {
    setLineItems((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  function removeLineItem(id: string) {
    setLineItems((prev) => (prev.length > 1 ? prev.filter((item) => item.id !== id) : prev))
  }

  function addPresetItem(description: string, unitPricePeso: string, procedureId: string | null = null) {
    setLineItems((prev) => [...prev, makeLineItem(description, unitPricePeso, procedureId)])
  }

  return (
    <div className="mt-5 space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            BIR Tax Regime
          </p>
          <p className="mt-1 text-sm font-bold text-slate-900">
            {clinicTaxStatus === 'vat_registered' ? 'VAT-Registered (12%)' : 'Non-VAT Practice'}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {clinicTaxStatus === 'vat_registered'
              ? 'SC/PWD removes 12% VAT before 20% off'
              : 'SC/PWD applies 20% off directly (0% VAT)'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Total Billed (Active)
          </p>
          <p className="hc-font-mono mt-1 text-lg font-bold text-slate-900 tabular-nums">
            {formatPhpCentavos(data?.meta.total_billed_centavos ?? 0)}
          </p>
        </div>

        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
            Total Collected
          </p>
          <p className="hc-font-mono mt-1 text-lg font-bold text-emerald-900 tabular-nums">
            {formatPhpCentavos(data?.meta.total_collected_centavos ?? 0)}
          </p>
        </div>

        <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
            Outstanding Balance
          </p>
          <p className="hc-font-mono mt-1 text-lg font-bold text-amber-900 tabular-nums">
            {formatPhpCentavos(data?.meta.total_outstanding_centavos ?? 0)}
          </p>
        </div>
      </div>

      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
              aria-hidden="true"
            />
            <input
              type="search"
              placeholder="Search invoice # or patient name…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search invoices"
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm focus:border-slate-900 focus:outline-none"
            />
          </div>

          <select
            aria-label="Invoice status filter"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as InvoiceStatus | 'all')
              setSelectedId(null)
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          >
            <option value="all">All Statuses</option>
            <option value="issued">Issued</option>
            <option value="partially_paid">Partially Paid</option>
            <option value="paid">Paid</option>
            <option value="draft">Draft</option>
            <option value="voided">Voided</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreateForm((v) => !v)
            setErrorMsg(null)
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800"
        >
          {showCreateForm ? (
            <>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
              Close Builder
            </>
          ) : (
            <>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              New Invoice
            </>
          )}
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-900">
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {/* New Invoice Builder + Live BIR / SC-PWD Receipt Preview */}
      {showCreateForm && (
        <form
          onSubmit={handleCreateSubmit}
          className="grid gap-5 rounded-2xl border border-slate-200 bg-slate-50 p-5 lg:grid-cols-[1.25fr_1fr]"
        >
          <div className="space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Receipt className="h-4 w-4" aria-hidden="true" />
              Create Dental Invoice
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="billing_patient" className="block text-xs font-semibold text-slate-700">
                  Patient *
                </label>
                <select
                  id="billing_patient"
                  required
                  value={effectivePatientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {patients.length === 0 ? (
                    <option value="">No active patients found</option>
                  ) : (
                    patients.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.last_name}, {p.first_name} ({p.phone})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label htmlFor="billing_dentist" className="block text-xs font-semibold text-slate-700">
                  Attending Practitioner (Commission Attribution)
                </label>
                <select
                  id="billing_dentist"
                  value={invoiceDentistId}
                  onChange={(e) => setInvoiceDentistId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="">Unassigned / Auto-detect</option>
                  {dentists.map((d) => (
                    <option key={d.user_id} value={d.user_id}>
                      {d.name ?? 'Practitioner'}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Quick Dental Procedure Presets (Clinic Fee Catalog with default fallback) */}
            <div className="space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                {catalogProcedures.length > 0 ? 'Clinic Procedure Catalog Quick-Pick' : 'Quick Add Procedure'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {catalogProcedures.length > 0
                  ? catalogProcedures.slice(0, 12).map((proc) => (
                      <button
                        key={proc.id}
                        type="button"
                        onClick={() =>
                          addPresetItem(
                            proc.code ? `[${proc.code}] ${proc.name}` : proc.name,
                            centavosToPesoInput(proc.default_price_centavos),
                            proc.id,
                          )
                        }
                        className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        + {proc.name} ({formatPhpCentavos(proc.default_price_centavos)})
                      </button>
                    ))
                  : PROCEDURE_PRESETS.map((preset) => (
                      <button
                        key={preset.description}
                        type="button"
                        onClick={() => addPresetItem(preset.description, preset.unitPricePeso)}
                        className="rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                      >
                        + {preset.description} (₱{preset.unitPricePeso})
                      </button>
                    ))}
              </div>
            </div>

            {/* Dynamic Line Items */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Line Items *</span>
                <button
                  type="button"
                  onClick={() => setLineItems((prev) => [...prev, makeLineItem()])}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-800 hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  Add Row
                </button>
              </div>

              {lineItems.map((item, idx) => (
                <div
                  key={item.id}
                  className="grid gap-2 sm:grid-cols-[1fr_140px_68px_115px_32px] items-center"
                >
                  <input
                    type="text"
                    required
                    aria-label={`Item ${idx + 1} description`}
                    placeholder="Procedure / Service description"
                    value={item.description}
                    onChange={(e) => updateLineItem(item.id, { description: e.target.value })}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                  <select
                    aria-label={`Item ${idx + 1} practitioner`}
                    value={item.dentistUserId ?? ''}
                    onChange={(e) =>
                      updateLineItem(item.id, { dentistUserId: e.target.value || null })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs text-slate-700"
                  >
                    <option value="">Invoice default</option>
                    {dentists.map((d) => (
                      <option key={d.user_id} value={d.user_id}>
                        {d.name ?? 'Practitioner'}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={1}
                    max={1000}
                    required
                    aria-label={`Item ${idx + 1} quantity`}
                    value={item.quantity}
                    onChange={(e) =>
                      updateLineItem(item.id, {
                        quantity: Math.max(1, Number.parseInt(e.target.value || '1', 10)),
                      })
                    }
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs tabular-nums"
                  />
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                      ₱
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      aria-label={`Item ${idx + 1} unit price in pesos`}
                      placeholder="0.00"
                      value={item.unitPricePeso}
                      onChange={(e) => updateLineItem(item.id, { unitPricePeso: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-6 pr-2.5 text-xs tabular-nums"
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove line item ${idx + 1}`}
                    disabled={lineItems.length === 1}
                    onClick={() => removeLineItem(item.id)}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>

            {/* SC / PWD Toggle + Statutory ID Input */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 space-y-3">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isSeniorOrPwd}
                  onChange={(e) => setIsSeniorOrPwd(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-slate-900"
                />
                <span className="text-xs text-slate-800">
                  <strong className="font-semibold">
                    Apply Senior Citizen (RA 9994) / PWD (RA 10754) Privilege
                  </strong>
                  <span className="block text-[11px] text-slate-600 mt-0.5">
                    {clinicTaxStatus === 'vat_registered'
                      ? 'VAT-exempt: removes 12% VAT first, then applies statutory 20% discount.'
                      : 'Non-VAT clinic: applies statutory 20% discount directly (0% VAT).'}
                  </span>
                </span>
              </label>

              {isSeniorOrPwd && (
                <div>
                  <label
                    htmlFor="sc_pwd_id_input"
                    className="block text-xs font-semibold text-teal-950"
                  >
                    OSCA Senior Citizen / PWD ID Number *
                  </label>
                  <input
                    id="sc_pwd_id_input"
                    type="text"
                    required={isSeniorOrPwd}
                    placeholder="e.g. OSCA-MKT-2026-0042 or PWD-QC-9981"
                    value={seniorPwdIdNumber}
                    onChange={(e) => setSeniorPwdIdNumber(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-teal-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={createMutation.isPending || patients.length === 0}
              className="rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {createMutation.isPending ? 'Issuing Invoice…' : 'Issue Invoice'}
            </button>
          </div>

          {/* Live Receipt Preview */}
          <div className="rounded-xl border border-slate-300 bg-white p-4 shadow-2xs flex flex-col justify-between space-y-4">
            <div className="space-y-3">
              <div className="border-b border-dashed border-slate-300 pb-3 text-center">
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
                  Live BIR Receipt Preview
                </p>
                <p className="mt-0.5 text-sm font-bold text-slate-900">{clinicName}</p>
                <p className="text-[11px] text-slate-500">
                  {clinicTaxStatus === 'vat_registered'
                    ? 'VAT-Registered Clinic (Prices 12% VAT-Inclusive)'
                    : 'Non-VAT Registered Dental Practice'}
                </p>
              </div>

              <div className="space-y-1.5 text-xs">
                {draftLineTotals.map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-2">
                    <span className="text-slate-700">
                      {item.description.trim() || 'Untitled service'}{' '}
                      <span className="text-slate-400">× {item.qty}</span>
                    </span>
                    <span className="hc-font-mono font-medium tabular-nums text-slate-900">
                      {formatPhpCentavos(item.lineTotalCentavos)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="hc-font-mono border-t border-dashed border-slate-300 pt-3 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between text-slate-600">
                  <span>Gross Subtotal</span>
                  <span>{formatPhpCentavos(liveBreakdown.subtotalCentavos)}</span>
                </div>

                {clinicTaxStatus === 'vat_registered' && !isSeniorOrPwd && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>VATable Sales (÷ 1.12)</span>
                      <span>{formatPhpCentavos(liveBreakdown.vatableSalesCentavos)}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>12% VAT</span>
                      <span>{formatPhpCentavos(liveBreakdown.vatCentavos)}</span>
                    </div>
                  </>
                )}

                {clinicTaxStatus === 'vat_registered' && isSeniorOrPwd && (
                  <>
                    <div className="flex justify-between text-teal-700">
                      <span>Less: 12% VAT (Exempt)</span>
                      <span>-{formatPhpCentavos(liveBreakdown.lessVatCentavos)}</span>
                    </div>
                    <div className="flex justify-between text-slate-700">
                      <span>VAT-Exempt Sales</span>
                      <span>{formatPhpCentavos(liveBreakdown.vatExemptSalesCentavos)}</span>
                    </div>
                    <div className="flex justify-between text-teal-700">
                      <span>Less: 20% SC/PWD Discount</span>
                      <span>-{formatPhpCentavos(liveBreakdown.discountCentavos)}</span>
                    </div>
                  </>
                )}

                {clinicTaxStatus === 'non_vat' && isSeniorOrPwd && (
                  <div className="flex justify-between text-teal-700">
                    <span>Less: 20% SC/PWD Discount</span>
                    <span>-{formatPhpCentavos(liveBreakdown.discountCentavos)}</span>
                  </div>
                )}

                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                  <span>Total Amount Due</span>
                  <span>{formatPhpCentavos(liveBreakdown.totalCentavos)}</span>
                </div>
              </div>
            </div>

            {isSeniorOrPwd && (
              <div className="rounded-lg bg-teal-50 px-3 py-2 text-[11px] text-teal-900">
                SC/PWD ID: <strong>{seniorPwdIdNumber.trim() || 'Required before issuing'}</strong>
              </div>
            )}
          </div>
        </form>
      )}

      {/* Split Invoice Ledger + Detail Panel */}
      {isLoading ? (
        <SkeletonBlock variant="rows" count={4} label="Loading billing ledger..." />
      ) : isError ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
          {error instanceof Error ? error.message : 'Unable to load invoices.'}
        </div>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.05fr_1fr]">
          {/* Invoice List */}
          <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
            {invoices.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-800">
                  No invoices match your current filter.
                </p>
                <p className="text-xs text-slate-500">
                  Clear active filters or click <strong>New Invoice</strong> to bill a patient.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {(search || statusFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('')
                        setStatusFilter('all')
                      }}
                      className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
                    >
                      Clear Filters
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowCreateForm(true)
                      setErrorMsg(null)
                    }}
                    className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Create First Invoice
                  </button>
                </div>
              </div>
            ) : (
              invoices.map((invoice) => {
                const isSelected = selectedInvoice?.id === invoice.id
                return (
                  <button
                    key={invoice.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(invoice.id)
                      setPaymentAmountPeso(null)
                      setShowVoidBox(false)
                      setVoidReason('')
                    }}
                    className={`w-full px-4 py-3.5 text-left transition flex flex-col gap-1.5 ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="hc-font-mono tabular-nums text-xs font-bold">
                          {invoice.invoice_number}
                        </span>
                        {invoice.official_receipt_number && (
                          <span
                            className={`hc-font-mono rounded px-1.5 py-0.5 text-[10px] font-bold ${
                              isSelected
                                ? 'bg-emerald-400/20 text-emerald-200'
                                : 'bg-emerald-100 text-emerald-800'
                            }`}
                          >
                            {invoice.official_receipt_number}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {invoice.is_senior_or_pwd && (
                          <span
                            className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                              isSelected
                                ? 'bg-teal-400/20 text-teal-200'
                                : 'bg-teal-100 text-teal-800'
                            }`}
                          >
                            SC/PWD
                          </span>
                        )}
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isSelected
                              ? 'bg-white/15 text-white'
                              : statusBadgeClasses(invoice.status)
                          }`}
                        >
                          {formatStatusLabel(invoice.status)}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className={isSelected ? 'text-slate-200 font-medium' : 'text-slate-700 font-medium'}>
                        {invoice.patient
                          ? `${invoice.patient.last_name}, ${invoice.patient.first_name}`
                          : 'Patient record'}
                      </span>
                      <span className="hc-font-mono font-bold tabular-nums">
                        {formatPhpCentavos(invoice.total_centavos)}
                      </span>
                    </div>

                    <div
                      className={`hc-font-mono flex items-center justify-between text-[11px] tabular-nums ${
                        isSelected ? 'text-slate-300' : 'text-slate-500'
                      }`}
                    >
                      <span>
                        {invoice.tax_status_snapshot === 'vat_registered' ? 'VAT 12%' : 'Non-VAT'}
                      </span>
                      <span>
                        {invoice.status === 'voided'
                          ? 'Voided'
                          : invoice.balance_due_centavos === 0
                            ? 'Settled'
                            : `Bal: ${formatPhpCentavos(invoice.balance_due_centavos)}`}
                      </span>
                    </div>
                  </button>
                )
              })
            )}
          </div>

          {/* Invoice Detail, Installments & Void Panel */}
          {selectedInvoice ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="hc-font-mono tabular-nums text-base font-bold text-slate-900">
                      {selectedInvoice.invoice_number}
                    </h2>
                    <span
                      className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadgeClasses(
                        selectedInvoice.status,
                      )}`}
                    >
                      {formatStatusLabel(selectedInvoice.status)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600">
                    {selectedInvoice.patient
                      ? `${selectedInvoice.patient.first_name} ${selectedInvoice.patient.last_name} · ${selectedInvoice.patient.phone}`
                      : 'Patient chart'}
                    {selectedInvoice.dentist_name ? ` · Dr.: ${selectedInvoice.dentist_name}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 ring-1 ring-slate-200">
                    {selectedInvoice.tax_status_snapshot === 'vat_registered'
                      ? 'VAT-Registered'
                      : 'Non-VAT'}
                  </span>
                  {selectedInvoice.status !== 'voided' && (
                    <button
                      type="button"
                      disabled={issueOrMutation.isPending}
                      onClick={() => {
                        if (selectedInvoice.official_receipt_number) {
                          setOrPreviewInvoice(selectedInvoice)
                        } else {
                          issueOrMutation.mutate(selectedInvoice)
                        }
                      }}
                      className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold disabled:opacity-60"
                    >
                      <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                      {issueOrMutation.isPending
                        ? 'Issuing OR…'
                        : selectedInvoice.official_receipt_number
                          ? `View OR (${selectedInvoice.official_receipt_number})`
                          : 'Issue Official Receipt'}
                    </button>
                  )}
                </div>
              </div>

              {selectedInvoice.official_receipt_number && (
                <div
                  className="rounded-lg border px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2"
                  style={{
                    backgroundColor: 'var(--hc-success-bg)',
                    borderColor: 'var(--hc-success)',
                    color: 'var(--hc-on-success-bg)',
                  }}
                >
                  <span>
                    BIR Official Receipt Issued:{' '}
                    <strong className="hc-font-mono">
                      {selectedInvoice.official_receipt_number}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setOrPreviewInvoice(selectedInvoice)}
                    className="inline-flex items-center gap-1 font-bold underline"
                  >
                    <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                    Preview &amp; Print OR
                  </button>
                </div>
              )}

              {selectedInvoice.status === 'voided' && (
                <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-900 space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    Voided Invoice (Audit Record Preserved)
                  </div>
                  <p>Reason: {selectedInvoice.void_reason}</p>
                </div>
              )}

              {selectedInvoice.is_senior_or_pwd && (
                <div className="rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
                  RA 9994 / RA 10754 SC/PWD Discount Applied · ID:{' '}
                  <strong>{selectedInvoice.senior_pwd_id_number ?? 'On file'}</strong>
                </div>
              )}

              {/* Line Items + BIR Totals */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 text-xs">
                <div className="space-y-1.5">
                  {selectedInvoice.items.map((item) => (
                    <div key={item.id} className="flex justify-between gap-2">
                      <span className="text-slate-700">
                        {item.description}{' '}
                        <span className="text-slate-400">
                          ({item.quantity} × {formatPhpCentavos(item.unit_price_centavos)})
                        </span>
                        {item.dentist_name && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">
                            {item.dentist_name}
                          </span>
                        )}
                      </span>
                      <span className="hc-font-mono font-semibold tabular-nums text-slate-900">
                        {formatPhpCentavos(item.line_total_centavos)}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="hc-font-mono border-t border-slate-100 pt-2.5 space-y-1 tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <span>Gross Subtotal</span>
                    <span>{formatPhpCentavos(selectedInvoice.subtotal_centavos)}</span>
                  </div>
                  {selectedInvoice.vatable_sales_centavos > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>VATable Sales</span>
                      <span>{formatPhpCentavos(selectedInvoice.vatable_sales_centavos)}</span>
                    </div>
                  )}
                  {selectedInvoice.vat_centavos > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>12% VAT</span>
                      <span>{formatPhpCentavos(selectedInvoice.vat_centavos)}</span>
                    </div>
                  )}
                  {selectedInvoice.less_vat_centavos > 0 && (
                    <div className="flex justify-between text-teal-700">
                      <span>Less: 12% VAT (Exempt)</span>
                      <span>-{formatPhpCentavos(selectedInvoice.less_vat_centavos)}</span>
                    </div>
                  )}
                  {selectedInvoice.vat_exempt_sales_centavos > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>VAT-Exempt Sales</span>
                      <span>{formatPhpCentavos(selectedInvoice.vat_exempt_sales_centavos)}</span>
                    </div>
                  )}
                  {selectedInvoice.discount_centavos > 0 && (
                    <div className="flex justify-between text-teal-700">
                      <span>Less: 20% SC/PWD Discount</span>
                      <span>-{formatPhpCentavos(selectedInvoice.discount_centavos)}</span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900">
                    <span>Invoice Total</span>
                    <span>{formatPhpCentavos(selectedInvoice.total_centavos)}</span>
                  </div>
                </div>
              </div>

              {/* Installment Balance Summary */}
              <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-200 bg-white p-3.5 text-xs tabular-nums">
                <div>
                  <p className="text-slate-500">Amount Paid</p>
                  <p className="hc-font-mono mt-0.5 text-sm font-bold text-emerald-700">
                    {formatPhpCentavos(selectedInvoice.amount_paid_centavos)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Balance Due</p>
                  <p className="hc-font-mono mt-0.5 text-sm font-bold text-slate-900">
                    {formatPhpCentavos(selectedInvoice.balance_due_centavos)}
                  </p>
                </div>
              </div>

              {/* Record Installment Payment Form */}
              {selectedInvoice.status !== 'voided' && selectedInvoice.status !== 'paid' && (
                <form
                  onSubmit={(e) => handlePaymentSubmit(e, selectedInvoice)}
                  className="rounded-xl border border-slate-200 bg-white p-4 space-y-3"
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                    <CreditCard className="h-3.5 w-3.5" aria-hidden="true" />
                    Record Payment / Installment
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="payment_amount_peso"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        Amount (PHP) *
                      </label>
                      <input
                        id="payment_amount_peso"
                        type="text"
                        inputMode="decimal"
                        required
                        value={
                          paymentAmountPeso ??
                          centavosToPesoInput(selectedInvoice.balance_due_centavos)
                        }
                        onChange={(e) => setPaymentAmountPeso(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs tabular-nums"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="payment_method"
                        className="block text-[11px] font-medium text-slate-600"
                      >
                        Method *
                      </label>
                      <select
                        id="payment_method"
                        value={paymentMethod}
                        onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                      >
                        {PAYMENT_METHODS.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    <input
                      type="text"
                      placeholder="Reference # (GCash / Maya / Bank)"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                    <input
                      type="text"
                      placeholder="Notes (e.g. Installment 1 of 3)"
                      value={paymentNotes}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={paymentMutation.isPending}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    {paymentMutation.isPending ? 'Recording…' : 'Record Payment'}
                  </button>
                </form>
              )}

              {/* Payment History */}
              {selectedInvoice.payments.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                    Installment & Payment History ({selectedInvoice.payments.length})
                  </p>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white overflow-hidden">
                    {selectedInvoice.payments.map((pmt) => (
                      <div key={pmt.id} className="px-3.5 py-2.5 text-xs flex justify-between gap-2">
                        <div>
                          <span className="font-semibold capitalize text-slate-900">
                            {pmt.method.replace('_', ' ')}
                          </span>
                          {pmt.reference_number && (
                            <span className="ml-2 font-mono text-[11px] text-slate-500">
                              Ref: {pmt.reference_number}
                            </span>
                          )}
                          {pmt.notes && <p className="text-[11px] text-slate-500">{pmt.notes}</p>}
                        </div>
                        <div className="text-right tabular-nums">
                          <p className="hc-font-mono font-bold text-emerald-700">
                            {formatPhpCentavos(pmt.amount_centavos)}
                          </p>
                          {pmt.recorded_by_name && (
                            <p className="text-[10px] text-slate-400">{pmt.recorded_by_name}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Void Action (no hard deletes) */}
              {selectedInvoice.status !== 'voided' && (
                <div className="border-t border-slate-200 pt-3">
                  {!showVoidBox ? (
                    <button
                      type="button"
                      onClick={() => setShowVoidBox(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                    >
                      <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      Void Invoice
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => handleVoidSubmit(e, selectedInvoice)}
                      className="rounded-xl border border-red-200 bg-red-50/70 p-3.5 space-y-2.5"
                    >
                      <label
                        htmlFor="void_reason_input"
                        className="block text-xs font-semibold text-red-900"
                      >
                        Audit Reason for Voiding (record is never hard-deleted) *
                      </label>
                      <input
                        id="void_reason_input"
                        type="text"
                        required
                        minLength={3}
                        placeholder="e.g. Wrong procedure billed; re-issued under new invoice"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        className="w-full rounded-lg border border-red-300 bg-white px-3 py-1.5 text-xs"
                      />
                      <div className="flex items-center gap-2">
                        <button
                          type="submit"
                          disabled={voidMutation.isPending}
                          className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                        >
                          {voidMutation.isPending ? 'Voiding…' : 'Confirm Void'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowVoidBox(false)
                            setVoidReason('')
                          }}
                          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center text-sm text-slate-500">
              Select an invoice to inspect BIR tax breakdown, record installments, or void.
            </div>
          )}
        </div>
      )}

      {/* Printable BIR Official Receipt Preview Modal */}
      {orPreviewInvoice && (
        <AccessibleModal
          id="bir-or-preview-modal"
          isOpen={Boolean(orPreviewInvoice)}
          onClose={() => setOrPreviewInvoice(null)}
          titleId="bir-or-modal-title"
        >
          <div
            className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[16px] border p-6 space-y-5 shadow-xl"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <div className="flex items-start justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--hc-outline)' }}>
              <div>
                <p
                  className="text-[11px] font-bold uppercase tracking-wider"
                  style={{ color: 'var(--hc-primary)' }}
                >
                  BIR-Compliant Official Receipt
                </p>
                <h3 id="bir-or-modal-title" className="hc-font-display text-2xl font-bold mt-0.5">
                  {clinicName}
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--hc-on-muted)' }}>
                  {orPreviewInvoice.tax_status_snapshot === 'vat_registered'
                    ? 'VAT-Registered Dental Practice (12% VAT)'
                    : 'Non-VAT Dental Practice (Percentage Tax)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setOrPreviewInvoice(null)}
                aria-label="Close Official Receipt preview"
                className="hc-btn-secondary inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div
              className="grid grid-cols-2 gap-3 rounded-[12px] border p-3.5 text-xs"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  Official Receipt #
                </p>
                <p className="hc-font-mono text-base font-bold mt-0.5" style={{ color: 'var(--hc-primary)' }}>
                  {orPreviewInvoice.official_receipt_number ?? 'Pending'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  Date Issued
                </p>
                <p className="hc-font-mono font-semibold mt-0.5">
                  {orPreviewInvoice.official_receipt_issued_at
                    ? new Date(orPreviewInvoice.official_receipt_issued_at).toLocaleString('en-PH', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : 'Just now'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  Received From
                </p>
                <p className="font-bold mt-0.5">
                  {orPreviewInvoice.patient
                    ? `${orPreviewInvoice.patient.first_name} ${orPreviewInvoice.patient.last_name}`
                    : 'Patient'}
                </p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  Invoice Reference
                </p>
                <p className="hc-font-mono font-semibold mt-0.5">{orPreviewInvoice.invoice_number}</p>
              </div>
            </div>

            {orPreviewInvoice.is_senior_or_pwd && (
              <div
                className="rounded-[10px] border px-3.5 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-primary-container)',
                  borderColor: 'var(--hc-primary)',
                  color: 'var(--hc-on-primary-container)',
                }}
              >
                Senior Citizen / PWD Statutory Discount (RA 9994 / RA 10754) · ID #:{' '}
                <span className="hc-font-mono">
                  {orPreviewInvoice.senior_pwd_id_number ?? 'On file'}
                </span>
              </div>
            )}

            <div
              className="rounded-[12px] border p-4 space-y-2.5 text-xs"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <p className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                Itemized Dental Services
              </p>
              <div className="space-y-1.5">
                {orPreviewInvoice.items.map((item) => (
                  <div key={item.id} className="flex justify-between gap-2">
                    <span>
                      {item.description} ({item.quantity} ×{' '}
                      {formatPhpCentavos(item.unit_price_centavos)})
                    </span>
                    <span className="hc-font-mono font-semibold tabular-nums">
                      {formatPhpCentavos(item.line_total_centavos)}
                    </span>
                  </div>
                ))}
              </div>

              <div
                className="hc-font-mono border-t pt-2.5 space-y-1 tabular-nums"
                style={{ borderColor: 'var(--hc-outline)' }}
              >
                <div className="flex justify-between" style={{ color: 'var(--hc-on-muted)' }}>
                  <span>Gross Fee</span>
                  <span>{formatPhpCentavos(orPreviewInvoice.subtotal_centavos)}</span>
                </div>
                {orPreviewInvoice.vatable_sales_centavos > 0 && (
                  <div className="flex justify-between" style={{ color: 'var(--hc-on-muted)' }}>
                    <span>VATable Sales</span>
                    <span>{formatPhpCentavos(orPreviewInvoice.vatable_sales_centavos)}</span>
                  </div>
                )}
                {orPreviewInvoice.vat_centavos > 0 && (
                  <div className="flex justify-between" style={{ color: 'var(--hc-on-muted)' }}>
                    <span>12% VAT</span>
                    <span>{formatPhpCentavos(orPreviewInvoice.vat_centavos)}</span>
                  </div>
                )}
                {orPreviewInvoice.less_vat_centavos > 0 && (
                  <div className="flex justify-between" style={{ color: 'var(--hc-success)' }}>
                    <span>Less 12% VAT (SC/PWD Exempt)</span>
                    <span>-{formatPhpCentavos(orPreviewInvoice.less_vat_centavos)}</span>
                  </div>
                )}
                {orPreviewInvoice.vat_exempt_sales_centavos > 0 && (
                  <div className="flex justify-between" style={{ color: 'var(--hc-on-muted)' }}>
                    <span>VAT-Exempt Sales</span>
                    <span>{formatPhpCentavos(orPreviewInvoice.vat_exempt_sales_centavos)}</span>
                  </div>
                )}
                {orPreviewInvoice.discount_centavos > 0 && (
                  <div className="flex justify-between" style={{ color: 'var(--hc-warning)' }}>
                    <span>Less 20% SC/PWD Discount</span>
                    <span>-{formatPhpCentavos(orPreviewInvoice.discount_centavos)}</span>
                  </div>
                )}
                <div
                  className="flex justify-between border-t pt-2 text-sm font-bold"
                  style={{ borderColor: 'var(--hc-outline)', color: 'var(--hc-primary)' }}
                >
                  <span>Net Amount Payable</span>
                  <span>{formatPhpCentavos(orPreviewInvoice.total_centavos)}</span>
                </div>
                <div className="flex justify-between text-xs" style={{ color: 'var(--hc-success)' }}>
                  <span>Amount Paid</span>
                  <span>{formatPhpCentavos(orPreviewInvoice.amount_paid_centavos)}</span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOrPreviewInvoice(null)}
                className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-xs font-bold"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print Official Receipt
              </button>
            </div>
          </div>
        </AccessibleModal>
      )}
    </div>
  )
}
