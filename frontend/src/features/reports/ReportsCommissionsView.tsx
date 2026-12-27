import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Pencil,
  Percent,
  Plus,
  Receipt,
  Search,
  ShieldCheck,
  Stethoscope,
  Trash2,
  Wallet,
  X,
} from 'lucide-react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { ApiRequestError, fetchPatients } from '../../lib/api'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import { CommissionPayoutsPanel } from './CommissionPayoutsPanel'
import {
  buildBirOrSummaryCsv,
  buildReportsCsv,
  createHmoClaim,
  deleteHmoClaim,
  fetchBirOrSummary,
  fetchHmoClaims,
  fetchMyCommissions,
  fetchOwnerCommissions,
  fetchReportsSummary,
  formatBpsPercent,
  formatPhpCentavos,
  getCurrentMonthRange,
  getPreviousMonthRange,
  getYearToDateRange,
  HMO_CLAIM_STATUSES,
  PAYMENT_METHOD_LABELS,
  triggerCsvDownload,
  updateHmoClaim,
  type CreateHmoClaimPayload,
  type HmoClaimRecord,
  type HmoClaimStatus,
  type UpdateHmoClaimPayload,
} from './reportsApi'

function getHmoStatusStyle(status: HmoClaimStatus): { bg: string; color: string; label: string } {
  switch (status) {
    case 'paid':
      return { bg: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)', label: 'Paid' }
    case 'approved':
      return { bg: 'var(--hc-primary-container)', color: 'var(--hc-on-primary-container)', label: 'Approved' }
    case 'submitted':
      return { bg: 'var(--hc-warning-bg)', color: 'var(--hc-on-warning-bg)', label: 'Submitted' }
    case 'denied':
      return { bg: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)', label: 'Denied' }
    case 'draft':
    default:
      return { bg: 'var(--hc-surface-mid)', color: 'var(--hc-on-muted)', label: 'Draft' }
  }
}

function pesosToCentavos(val: string): number {
  const parsed = Number.parseFloat(val)
  if (!Number.isFinite(parsed) || parsed < 0) return 0
  return Math.round(parsed * 100)
}

function centavosToInput(centavos: number): string {
  return (centavos / 100).toFixed(2)
}

function formatRoleLabel(role: string): string {
  return role
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}

function formatVisitDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export function ReportsCommissionsView({
  token,
  clinicSlug,
  clinicName,
  role,
  onNavigateTab,
  onOpenPatientChart,
}: WorkspaceModuleViewProps) {
  const queryClient = useQueryClient()
  const defaultRange = getCurrentMonthRange()
  const [activeReportTab, setActiveReportTab] = useState<'financial' | 'hmo'>('financial')
  const [fromDate, setFromDate] = useState(defaultRange.from)
  const [toDate, setToDate] = useState(defaultRange.to)

  // BIR OR Summary modal state
  const [showBirOrModal, setShowBirOrModal] = useState(false)

  // HMO Claims tracker state
  const [hmoStatusFilter, setHmoStatusFilter] = useState<HmoClaimStatus | 'all'>('all')
  const [hmoSearch, setHmoSearch] = useState('')
  const debouncedHmoSearch = useDebouncedValue(hmoSearch, 250)
  const [showHmoModal, setShowHmoModal] = useState(false)
  const [editingClaim, setEditingClaim] = useState<HmoClaimRecord | null>(null)
  const [hmoPatientId, setHmoPatientId] = useState('')
  const [hmoProvider, setHmoProvider] = useState('Maxicare')
  const [hmoLoaNumber, setHmoLoaNumber] = useState('')
  const [hmoClaimAmount, setHmoClaimAmount] = useState('2500.00')
  const [hmoApprovedAmount, setHmoApprovedAmount] = useState('0.00')
  const [hmoStatus, setHmoStatus] = useState<HmoClaimStatus>('submitted')
  const [hmoNotes, setHmoNotes] = useState('')
  const [hmoFormError, setHmoFormError] = useState<string | null>(null)
  const [hmoNotice, setHmoNotice] = useState<string | null>(null)

  const isRangeValid = Boolean(fromDate && toDate && fromDate <= toDate)
  const isOwner = role === 'owner'
  const isAssociateOrHygienist = role === 'associate_dentist' || role === 'hygienist'

  const summaryQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'reports', 'summary', fromDate, toDate],
    queryFn: () => fetchReportsSummary(token, clinicSlug, fromDate, toDate),
    enabled: Boolean(token && clinicSlug && isRangeValid),
  })

  const birOrQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'reports', 'bir-or-summary', fromDate, toDate],
    queryFn: () => fetchBirOrSummary(token, clinicSlug, fromDate, toDate),
    enabled: Boolean(token && clinicSlug && isRangeValid && showBirOrModal),
  })

  const hmoClaimsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'hmo-claims', { status: hmoStatusFilter, q: debouncedHmoSearch }],
    queryFn: () =>
      fetchHmoClaims(token, clinicSlug, {
        status: hmoStatusFilter,
        q: debouncedHmoSearch,
      }),
    enabled: Boolean(token && clinicSlug && activeReportTab === 'hmo'),
  })

  const patientsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', 'hmo-claim-select'],
    queryFn: () => fetchPatients(token, clinicSlug),
    enabled: Boolean(token && clinicSlug && showHmoModal && !editingClaim),
  })

  const createHmoMutation = useMutation({
    mutationFn: (payload: CreateHmoClaimPayload) => createHmoClaim(token, clinicSlug, payload),
    onSuccess: (res) => {
      setShowHmoModal(false)
      setHmoFormError(null)
      setHmoNotice(res.message || `Created HMO claim for ${res.claim.hmo_provider}.`)
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'hmo-claims'] })
    },
    onError: (err) => {
      setHmoFormError(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Failed to create HMO claim.',
      )
    },
  })

  const updateHmoMutation = useMutation({
    mutationFn: ({ claimId, payload }: { claimId: string; payload: UpdateHmoClaimPayload }) =>
      updateHmoClaim(token, clinicSlug, claimId, payload),
    onSuccess: (res) => {
      setShowHmoModal(false)
      setEditingClaim(null)
      setHmoFormError(null)
      setHmoNotice(res.message || `Updated HMO claim status to ${res.claim.status}.`)
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'hmo-claims'] })
    },
    onError: (err) => {
      setHmoFormError(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Failed to update HMO claim.',
      )
    },
  })

  const deleteHmoMutation = useMutation({
    mutationFn: (claimId: string) => deleteHmoClaim(token, clinicSlug, claimId),
    onSuccess: (res) => {
      setHmoNotice(res.message || 'HMO claim archived.')
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'hmo-claims'] })
    },
  })

  function openCreateHmoModal() {
    setEditingClaim(null)
    setHmoPatientId('')
    setHmoProvider('Maxicare')
    setHmoLoaNumber('')
    setHmoClaimAmount('2500.00')
    setHmoApprovedAmount('0.00')
    setHmoStatus('submitted')
    setHmoNotes('')
    setHmoFormError(null)
    setShowHmoModal(true)
  }

  function openEditHmoModal(claim: HmoClaimRecord) {
    setEditingClaim(claim)
    setHmoPatientId(claim.patient_id)
    setHmoProvider(claim.hmo_provider)
    setHmoLoaNumber(claim.loa_number ?? '')
    setHmoClaimAmount(centavosToInput(claim.claim_amount_centavos))
    setHmoApprovedAmount(centavosToInput(claim.approved_amount_centavos))
    setHmoStatus(claim.status)
    setHmoNotes(claim.notes ?? '')
    setHmoFormError(null)
    setShowHmoModal(true)
  }

  function handleHmoSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setHmoFormError(null)

    if (!hmoProvider.trim()) {
      setHmoFormError('HMO provider name is required.')
      return
    }
    const claimCentavos = pesosToCentavos(hmoClaimAmount)
    const approvedCentavos = pesosToCentavos(hmoApprovedAmount)
    if (claimCentavos <= 0) {
      setHmoFormError('Claim amount must be greater than ₱0.00.')
      return
    }

    if (editingClaim) {
      updateHmoMutation.mutate({
        claimId: editingClaim.id,
        payload: {
          hmo_provider: hmoProvider.trim(),
          loa_number: hmoLoaNumber.trim() || null,
          claim_amount_centavos: claimCentavos,
          approved_amount_centavos: approvedCentavos,
          status: hmoStatus,
          notes: hmoNotes.trim() || null,
        },
      })
    } else {
      const effectivePatientId = hmoPatientId || patientsQuery.data?.data?.[0]?.id || ''
      if (!effectivePatientId) {
        setHmoFormError('Please select a patient.')
        return
      }
      createHmoMutation.mutate({
        patient_id: effectivePatientId,
        hmo_provider: hmoProvider.trim(),
        loa_number: hmoLoaNumber.trim() || null,
        claim_amount_centavos: claimCentavos,
        approved_amount_centavos: approvedCentavos,
        status: hmoStatus,
        notes: hmoNotes.trim() || null,
      })
    }
  }

  function handleExportBirOrCsv() {
    if (!birOrQuery.data) return
    const csv = buildBirOrSummaryCsv(birOrQuery.data)
    const safeSlug = clinicSlug.replace(/[^a-z0-9-_]/gi, '_')
    triggerCsvDownload(`ngititap-${safeSlug}-bir-or-summary-${fromDate}-to-${toDate}.csv`, csv)
  }

  const ownerCommissionsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'reports', 'commissions', fromDate, toDate],
    queryFn: () => fetchOwnerCommissions(token, clinicSlug, fromDate, toDate),
    enabled: Boolean(token && clinicSlug && isRangeValid && isOwner),
  })

  const myCommissionsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'reports', 'my-commissions', fromDate, toDate],
    queryFn: () => fetchMyCommissions(token, clinicSlug, fromDate, toDate),
    enabled: Boolean(token && clinicSlug && isRangeValid && isAssociateOrHygienist),
  })

  const summary = summaryQuery.data
  const ownerCommissions = ownerCommissionsQuery.data
  const myCommissions = myCommissionsQuery.data

  const paymentMethodEntries = summary
    ? Object.entries(summary.collections_by_method).sort(
        (a, b) => b[1].amount_centavos - a[1].amount_centavos,
      )
    : []
  const maxMethodAmount = paymentMethodEntries.reduce(
    (max, [, bucket]) => Math.max(max, bucket.amount_centavos),
    0,
  )
  const totalMethodCollected = paymentMethodEntries.reduce(
    (acc, [, bucket]) => acc + bucket.amount_centavos,
    0,
  )

  const completionRate =
    summary && summary.appointments.total > 0
      ? Math.round((summary.appointments.completed / summary.appointments.total) * 100)
      : 0
  const noShowRate =
    summary && summary.appointments.total > 0
      ? Math.round((summary.appointments.no_show / summary.appointments.total) * 100)
      : 0

  function handleExportCsv() {
    const csv = buildReportsCsv({
      clinicName,
      from: fromDate,
      to: toDate,
      summary,
      ownerCommissions: isOwner ? ownerCommissions : undefined,
      myCommissions: isAssociateOrHygienist ? myCommissions : undefined,
    })
    const safeSlug = clinicSlug.replace(/[^a-z0-9-_]/gi, '_')
    triggerCsvDownload(`ngititap-${safeSlug}-report-${fromDate}-to-${toDate}.csv`, csv)
  }

  return (
    <div className="mt-6 space-y-6">
      {/* Header + Date Range Controls + Export CSV */}
      <section
        className="rounded-[16px] border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider"
              style={{
                backgroundColor: 'var(--hc-success-bg)',
                color: 'var(--hc-on-success-bg)',
              }}
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              Reports &amp; Dentist Commissions
            </span>
            <h2
              className="hc-font-display text-2xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Financial Analytics, BIR Breakdown &amp; Payouts
            </h2>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Exact integer centavo collections, 12% VAT &amp; SC/PWD statutory discounts, and
              practitioner commission statements for <strong>{clinicName}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowBirOrModal(true)}
              disabled={!isRangeValid}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              View BIR OR Summary
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!summary || !isRangeValid}
              className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('billing')}
              className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              Billing Ledger
            </button>
          </div>
        </div>

        {/* Sub-Tab Switcher: Financial & Commissions vs HMO & Insurance Claims */}
        <div
          className="flex flex-wrap items-center gap-2 pt-1"
          role="tablist"
          aria-label="Reports sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeReportTab === 'financial'}
            data-active={activeReportTab === 'financial'}
            onClick={() => setActiveReportTab('financial')}
            className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold"
          >
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            Financial &amp; Commissions
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeReportTab === 'hmo'}
            data-active={activeReportTab === 'hmo'}
            onClick={() => setActiveReportTab('hmo')}
            className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-1.5 text-xs font-bold"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            HMO &amp; Insurance Claims
          </button>
        </div>

        {/* Date Picker Row */}
        <div
          className="flex flex-col gap-3 pt-3 border-t sm:flex-row sm:flex-wrap sm:items-end sm:justify-between"
          style={{ borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                From Date
              </span>
              <input
                type="date"
                aria-label="Report from date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="rounded-[10px] border px-3 py-1.5 text-xs hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>

            <label className="space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <span className="flex items-center gap-1">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                To Date
              </span>
              <input
                type="date"
                aria-label="Report to date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="rounded-[10px] border px-3 py-1.5 text-xs hc-font-mono"
                style={{
                  backgroundColor: 'var(--hc-card)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const r = getCurrentMonthRange()
                setFromDate(r.from)
                setToDate(r.to)
              }}
              className="hc-btn-secondary rounded-full px-3 py-1.5 text-[11px] font-bold"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => {
                const r = getPreviousMonthRange()
                setFromDate(r.from)
                setToDate(r.to)
              }}
              className="hc-btn-secondary rounded-full px-3 py-1.5 text-[11px] font-bold"
            >
              Last Month
            </button>
            <button
              type="button"
              onClick={() => {
                const r = getYearToDateRange()
                setFromDate(r.from)
                setToDate(r.to)
              }}
              className="hc-btn-secondary rounded-full px-3 py-1.5 text-[11px] font-bold"
            >
              Year to Date
            </button>
          </div>
        </div>

        {!isRangeValid && (
          <div
            role="alert"
            className="rounded-[10px] border p-3 text-xs font-semibold flex items-center gap-2"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              borderColor: 'var(--hc-error)',
              color: 'var(--hc-on-error-bg)',
            }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>The &ldquo;From Date&rdquo; must be on or before the &ldquo;To Date&rdquo;.</span>
          </div>
        )}
      </section>

      {/* Error State */}
      {summaryQuery.isError && (
        <div
          role="alert"
          className="rounded-[14px] border p-4 text-xs font-semibold flex items-center gap-2"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Unable to load financial summary report for this date range.</span>
        </div>
      )}

      {/* 4 Financial KPI Cards */}
      <section aria-label="Financial Summary KPIs" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article
          className="rounded-[16px] border p-5 space-y-2"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              Gross Billed
            </p>
            <FileSpreadsheet className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
          </div>
          <p className="hc-font-mono text-2xl font-bold break-all" style={{ color: 'var(--hc-on-surface)' }}>
            {formatPhpCentavos(summary?.revenue.billed_centavos ?? 0)}
          </p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            <span className="hc-font-mono font-semibold">{summary?.revenue.invoice_count ?? 0}</span>{' '}
            invoices issued
          </p>
        </article>

        <article
          className="rounded-[16px] border p-5 space-y-2"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              Total Collected
            </p>
            <Wallet className="h-4 w-4" style={{ color: 'var(--hc-success)' }} aria-hidden="true" />
          </div>
          <p className="hc-font-mono text-2xl font-bold break-all" style={{ color: 'var(--hc-success)' }}>
            {formatPhpCentavos(summary?.revenue.collected_centavos ?? 0)}
          </p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            <span className="hc-font-mono font-semibold">{summary?.revenue.paid_invoice_count ?? 0}</span>{' '}
            fully paid invoices
          </p>
        </article>

        <article
          className="rounded-[16px] border p-5 space-y-2"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              Outstanding AR
            </p>
            <Receipt className="h-4 w-4" style={{ color: 'var(--hc-warning)' }} aria-hidden="true" />
          </div>
          <p
            className="hc-font-mono text-2xl font-bold break-all"
            style={{
              color:
                (summary?.revenue.outstanding_centavos ?? 0) > 0
                  ? 'var(--hc-warning)'
                  : 'var(--hc-on-surface)',
            }}
          >
            {formatPhpCentavos(summary?.revenue.outstanding_centavos ?? 0)}
          </p>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Unpaid balances in period
          </p>
        </article>

        <article
          className="rounded-[16px] border p-5 space-y-2"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex items-center justify-between">
            <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              BIR VAT &amp; SC/PWD
            </p>
            <Percent className="h-4 w-4" style={{ color: 'var(--hc-secondary)' }} aria-hidden="true" />
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: 'var(--hc-on-muted)' }}>12% VAT</span>
              <span className="hc-font-mono font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                {formatPhpCentavos(summary?.revenue.vat_centavos ?? 0)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span style={{ color: 'var(--hc-on-muted)' }}>SC/PWD 20%</span>
              <span className="hc-font-mono font-bold" style={{ color: 'var(--hc-primary)' }}>
                {formatPhpCentavos(summary?.revenue.sc_pwd_discount_centavos ?? 0)}
              </span>
            </div>
          </div>
          <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
            <span className="hc-font-mono font-semibold">{summary?.revenue.sc_pwd_invoice_count ?? 0}</span>{' '}
            SC/PWD statutory invoices
          </p>
        </article>
      </section>

      {/* Two-Column Analytics Grid: Payment Methods + Appointment Metrics */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Collections by Payment Method */}
        <section
          className="lg:col-span-7 rounded-[16px] border p-5 space-y-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div>
            <h3
              className="hc-font-display text-xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Collections by Payment Method
            </h3>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Distribution across Cash, GCash, Maya, Bank Transfer, Card, and HMO
            </p>
          </div>

          {summaryQuery.isLoading ? (
            <SkeletonBlock variant="rows" count={4} label="Loading payment method breakdown..." />
          ) : (
            <div className="space-y-3">
              {paymentMethodEntries.map(([methodKey, bucket]) => {
                const widthPct =
                  maxMethodAmount > 0
                    ? Math.max(
                        bucket.amount_centavos > 0 ? 4 : 0,
                        Math.round((bucket.amount_centavos / maxMethodAmount) * 100),
                      )
                    : 0
                const sharePct =
                  totalMethodCollected > 0
                    ? Math.round((bucket.amount_centavos / totalMethodCollected) * 100)
                    : 0

                return (
                  <div key={methodKey} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        {PAYMENT_METHOD_LABELS[methodKey] ?? methodKey}{' '}
                        <span className="font-normal" style={{ color: 'var(--hc-on-muted)' }}>
                          ({bucket.count})
                        </span>
                      </span>
                      <span className="hc-font-mono font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        {formatPhpCentavos(bucket.amount_centavos)}{' '}
                        <span className="font-normal" style={{ color: 'var(--hc-on-muted)' }}>
                          ({sharePct}%)
                        </span>
                      </span>
                    </div>
                    <div
                      className="h-2.5 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--hc-surface-high)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${widthPct}%`,
                          backgroundColor: 'var(--hc-primary)',
                        }}
                      />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Appointment & Operations Metrics */}
        <section
          className="lg:col-span-5 rounded-[16px] border p-5 space-y-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div>
            <h3
              className="hc-font-display text-xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Appointment &amp; Queue Performance
            </h3>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Completion rate, walk-in volume, cancellations, and no-shows
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div
              className="rounded-[12px] border p-3.5"
              style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
            >
              <p className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                Total Visits
              </p>
              <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-on-surface)' }}>
                {summary?.appointments.total ?? 0}
              </p>
            </div>

            <div
              className="rounded-[12px] border p-3.5"
              style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
            >
              <p className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                Completed
              </p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <p className="hc-font-display text-3xl font-bold" style={{ color: 'var(--hc-success)' }}>
                  {summary?.appointments.completed ?? 0}
                </p>
                <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  ({completionRate}%)
                </span>
              </div>
            </div>

            <div
              className="rounded-[12px] border p-3.5"
              style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
            >
              <p className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                Walk-Ins
              </p>
              <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-primary)' }}>
                {summary?.appointments.walk_in ?? 0}
              </p>
            </div>

            <div
              className="rounded-[12px] border p-3.5"
              style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
            >
              <p className="text-[11px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                No-Show / Cancelled
              </p>
              <div className="flex items-baseline gap-1.5 mt-1">
                <p className="hc-font-display text-3xl font-bold" style={{ color: 'var(--hc-warning)' }}>
                  {(summary?.appointments.no_show ?? 0) + (summary?.appointments.cancelled ?? 0)}
                </p>
                <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  ({noShowRate}% NS)
                </span>
              </div>
            </div>
          </div>

          {summary && summary.daily_collections.length > 0 && (
            <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--hc-outline)' }}>
              <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                Recent Daily Collections
              </p>
              <ul className="space-y-1.5 max-h-36 overflow-y-auto pr-1">
                {summary.daily_collections.slice(-6).map((day) => (
                  <li
                    key={day.date}
                    className="flex items-center justify-between text-xs rounded-[8px] px-2.5 py-1.5"
                    style={{ backgroundColor: 'var(--hc-surface-low)' }}
                  >
                    <span className="hc-font-mono" style={{ color: 'var(--hc-on-muted)' }}>
                      {day.date} ({day.payment_count})
                    </span>
                    <span className="hc-font-mono font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      {formatPhpCentavos(day.amount_centavos)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      {/* Role-Specific Commissions Section */}
      {isOwner && (
        <section
          className="rounded-[16px] border p-5 space-y-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3
                className="hc-font-display text-xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Per-Practitioner Commission Payouts
              </h3>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Calculated with exact integer half-up basis-point arithmetic on attributed collections
              </p>
            </div>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--hc-primary-container)',
                color: 'var(--hc-on-primary-container)',
              }}
            >
              <Stethoscope className="h-3 w-3" aria-hidden="true" />
              Owner Statement
            </span>
          </div>

          {ownerCommissionsQuery.isError && (
            <div
              role="alert"
              className="rounded-[12px] border p-3 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--hc-error-bg)',
                borderColor: 'var(--hc-error)',
                color: 'var(--hc-on-error-bg)',
              }}
            >
              Unable to load clinic-wide practitioner commissions.
            </div>
          )}

          {ownerCommissionsQuery.isLoading ? (
            <SkeletonBlock variant="table" count={3} label="Loading practitioner commissions..." />
          ) : ownerCommissions && ownerCommissions.data.length > 0 ? (
            <>
              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr
                      className="border-b text-[11px] uppercase tracking-wider"
                      style={{ borderColor: 'var(--hc-outline)', color: 'var(--hc-on-muted)' }}
                    >
                      <th className="py-2.5 pr-4 font-bold">Practitioner</th>
                      <th className="py-2.5 px-3 font-bold">PRC #</th>
                      <th className="py-2.5 px-3 font-bold text-right">Completed Visits</th>
                      <th className="py-2.5 px-3 font-bold text-right">Gross Collections</th>
                      <th className="py-2.5 px-3 font-bold text-right">Rate</th>
                      <th className="py-2.5 pl-3 font-bold text-right">Commission Payout</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ownerCommissions.data.map((row) => (
                      <tr
                        key={row.user_id}
                        className="border-b"
                        style={{ borderColor: 'var(--hc-outline)' }}
                      >
                        <td className="py-3 pr-4">
                          <p className="font-bold text-sm" style={{ color: 'var(--hc-on-surface)' }}>
                            {row.name ?? 'Practitioner'}
                          </p>
                          <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                            {formatRoleLabel(row.role)}
                            {row.specialty ? ` · ${row.specialty}` : ''}
                          </p>
                        </td>
                        <td className="py-3 px-3 hc-font-mono" style={{ color: 'var(--hc-on-muted)' }}>
                          {row.prc_license_number ?? '—'}
                        </td>
                        <td className="py-3 px-3 text-right hc-font-mono font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                          {row.completed_visits}
                        </td>
                        <td className="py-3 px-3 text-right hc-font-mono font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                          {formatPhpCentavos(row.gross_collections_centavos)}
                        </td>
                        <td className="py-3 px-3 text-right hc-font-mono font-bold" style={{ color: 'var(--hc-primary)' }}>
                          {formatBpsPercent(row.commission_rate_bps)}
                        </td>
                        <td className="py-3 pl-3 text-right hc-font-mono font-bold text-sm" style={{ color: 'var(--hc-success)' }}>
                          {formatPhpCentavos(row.commission_centavos)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr
                      className="font-bold"
                      style={{ backgroundColor: 'var(--hc-surface-low)' }}
                    >
                      <td className="py-3 px-3 rounded-l-[10px]" colSpan={2} style={{ color: 'var(--hc-on-surface)' }}>
                        Totals
                      </td>
                      <td className="py-3 px-3 text-right hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
                        {ownerCommissions.totals.completed_visits}
                      </td>
                      <td className="py-3 px-3 text-right hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
                        {formatPhpCentavos(ownerCommissions.totals.gross_collections_centavos)}
                      </td>
                      <td className="py-3 px-3 text-right hc-font-mono" style={{ color: 'var(--hc-on-muted)' }}>
                        —
                      </td>
                      <td className="py-3 px-3 text-right hc-font-mono text-sm rounded-r-[10px]" style={{ color: 'var(--hc-success)' }}>
                        {formatPhpCentavos(ownerCommissions.totals.commission_centavos)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {/* Mobile Stacked Cards (Zero overflow at 390px) */}
              <div className="space-y-3 md:hidden">
                {ownerCommissions.data.map((row) => (
                  <div
                    key={row.user_id}
                    className="rounded-[12px] border p-4 space-y-2.5"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate" style={{ color: 'var(--hc-on-surface)' }}>
                          {row.name ?? 'Practitioner'}
                        </p>
                        <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                          {formatRoleLabel(row.role)} · {row.prc_license_number ?? 'No PRC'}
                        </p>
                      </div>
                      <span className="hc-font-mono text-xs font-bold shrink-0" style={{ color: 'var(--hc-primary)' }}>
                        {formatBpsPercent(row.commission_rate_bps)}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-xs pt-2 border-t" style={{ borderColor: 'var(--hc-outline)' }}>
                      <div>
                        <p className="text-[10px]" style={{ color: 'var(--hc-on-muted)' }}>Visits</p>
                        <p className="hc-font-mono font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                          {row.completed_visits}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px]" style={{ color: 'var(--hc-on-muted)' }}>Gross</p>
                        <p className="hc-font-mono font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                          {formatPhpCentavos(row.gross_collections_centavos)}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px]" style={{ color: 'var(--hc-on-muted)' }}>Payout</p>
                        <p className="hc-font-mono font-bold" style={{ color: 'var(--hc-success)' }}>
                          {formatPhpCentavos(row.commission_centavos)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}

                {/* Mobile Totals Card */}
                <div
                  className="rounded-[12px] border p-4 flex items-center justify-between gap-2 text-xs font-bold"
                  style={{
                    backgroundColor: 'var(--hc-primary-container)',
                    borderColor: 'var(--hc-primary)',
                    color: 'var(--hc-on-primary-container)',
                  }}
                >
                  <span>Total Payout ({ownerCommissions.totals.completed_visits} visits)</span>
                  <span className="hc-font-mono text-sm">
                    {formatPhpCentavos(ownerCommissions.totals.commission_centavos)}
                  </span>
                </div>
              </div>

              {ownerCommissions.totals.unassigned_collections_centavos > 0 && (
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Unassigned collections (payments without a linked practitioner appointment):{' '}
                  <strong className="hc-font-mono" style={{ color: 'var(--hc-on-surface)' }}>
                    {formatPhpCentavos(ownerCommissions.totals.unassigned_collections_centavos)}
                  </strong>
                </p>
              )}
            </>
          ) : (
            <div
              className="rounded-[12px] border border-dashed p-6 text-center space-y-3"
              style={{ borderColor: 'var(--hc-outline)' }}
            >
              <p className="text-xs font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                No practitioner commission data recorded for this period.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const r = getYearToDateRange()
                    setFromDate(r.from)
                    setToDate(r.to)
                  }}
                  className="hc-btn-secondary rounded-full px-3.5 py-1.5 text-xs font-bold"
                >
                  View Year to Date
                </button>
                <button
                  type="button"
                  onClick={() => onNavigateTab('billing')}
                  className="hc-btn-primary rounded-full px-3.5 py-1.5 text-xs font-bold"
                >
                  Open Billing Ledger
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {isOwner && isRangeValid && (
        <CommissionPayoutsPanel
          token={token}
          clinicSlug={clinicSlug}
          fromDate={fromDate}
          toDate={toDate}
          practitioners={ownerCommissions?.data ?? []}
        />
      )}

      {isAssociateOrHygienist && (
        <section
          className="rounded-[16px] border p-5 space-y-4"
          style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3
                className="hc-font-display text-xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                My Commission Statement
              </h3>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Personal commission summary and completed patient visits for the selected period
              </p>
            </div>
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--hc-secondary-container)',
                color: 'var(--hc-on-secondary-container)',
              }}
            >
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              Personal Statement
            </span>
          </div>

          {myCommissionsQuery.isError && (
            <div
              role="alert"
              className="rounded-[12px] border p-3 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--hc-error-bg)',
                borderColor: 'var(--hc-error)',
                color: 'var(--hc-on-error-bg)',
              }}
            >
              Unable to load personal commission statement.
            </div>
          )}

          {myCommissionsQuery.isLoading ? (
            <SkeletonBlock variant="cards" count={4} gridClassName="grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4" label="Loading personal commission statement..." />
          ) : myCommissions ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div
                  className="rounded-[12px] border p-4"
                  style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
                >
                  <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    Practitioner
                  </p>
                  <p className="font-bold text-sm mt-1" style={{ color: 'var(--hc-on-surface)' }}>
                    {myCommissions.practitioner.name}
                  </p>
                  <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                    {myCommissions.practitioner.prc_license_number ?? 'PRC not listed'}
                  </p>
                </div>

                <div
                  className="rounded-[12px] border p-4"
                  style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
                >
                  <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    Completed Visits
                  </p>
                  <p className="hc-font-display text-3xl font-bold mt-1" style={{ color: 'var(--hc-on-surface)' }}>
                    {myCommissions.practitioner.completed_visits}
                  </p>
                </div>

                <div
                  className="rounded-[12px] border p-4"
                  style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}
                >
                  <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                    Gross Attributed
                  </p>
                  <p className="hc-font-mono text-xl font-bold mt-1" style={{ color: 'var(--hc-on-surface)' }}>
                    {formatPhpCentavos(myCommissions.practitioner.gross_collections_centavos)}
                  </p>
                  <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-primary)' }}>
                    Rate: {formatBpsPercent(myCommissions.practitioner.commission_rate_bps)}
                  </p>
                </div>

                <div
                  className="rounded-[12px] border p-4"
                  style={{
                    backgroundColor: 'var(--hc-success-bg)',
                    borderColor: 'var(--hc-success)',
                  }}
                >
                  <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-success-bg)' }}>
                    My Commission Payout
                  </p>
                  <p className="hc-font-mono text-2xl font-bold mt-1" style={{ color: 'var(--hc-on-success-bg)' }}>
                    {formatPhpCentavos(myCommissions.practitioner.commission_centavos)}
                  </p>
                </div>
              </div>

              {/* Completed Appointments List */}
              <div className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  Completed Visits in Period ({myCommissions.completed_appointments.length})
                </h4>
                {myCommissions.completed_appointments.length > 0 ? (
                  <ul className="space-y-2">
                    {myCommissions.completed_appointments.map((appt) => (
                      <li
                        key={appt.id}
                        className="rounded-[10px] border px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-surface-low)',
                          borderColor: 'var(--hc-outline)',
                        }}
                      >
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => onOpenPatientChart(appt.patient_id, 'odontogram')}
                            className="font-bold hover:underline"
                            style={{ color: 'var(--hc-on-surface)' }}
                          >
                            {appt.patient_name ?? 'Patient'}
                          </button>
                          <p className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                            {formatVisitDateTime(appt.scheduled_start)}
                            {appt.chair_label ? ` · ${appt.chair_label}` : ''}
                          </p>
                        </div>
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                          style={{
                            backgroundColor: 'var(--hc-success-bg)',
                            color: 'var(--hc-on-success-bg)',
                          }}
                        >
                          {appt.visit_type === 'walk_in' ? 'Walk-in' : 'Scheduled'}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    No completed appointments recorded for you in this period.
                  </p>
                )}
              </div>
            </div>
          ) : null}
        </section>
      )}

      {/* HMO & Insurance Claims Tracker */}
      {activeReportTab === 'hmo' && (
      <section
        className="rounded-[16px] border p-5 space-y-4"
        style={{ backgroundColor: 'var(--hc-card)', borderColor: 'var(--hc-outline)' }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3
                className="hc-font-display text-xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                HMO &amp; Insurance Claims
              </h3>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                style={{
                  backgroundColor: 'var(--hc-warning-bg)',
                  color: 'var(--hc-on-warning-bg)',
                }}
              >
                <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                {hmoClaimsQuery.data?.meta.pending_count ?? 0} Pending
              </span>
            </div>
            <p className="text-xs mt-0.5" style={{ color: 'var(--hc-on-muted)' }}>
              Maxicare, Intellicare, Medicard &amp; corporate LOA claims · Claimed:{' '}
              <strong className="hc-font-mono">
                {formatPhpCentavos(hmoClaimsQuery.data?.meta.total_claimed_centavos ?? 0)}
              </strong>{' '}
              · Approved:{' '}
              <strong className="hc-font-mono" style={{ color: 'var(--hc-success)' }}>
                {formatPhpCentavos(hmoClaimsQuery.data?.meta.total_approved_centavos ?? 0)}
              </strong>
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateHmoModal}
            className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shrink-0"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            New HMO Claim
          </button>
        </div>

        {hmoNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--hc-success-bg)',
              borderColor: 'var(--hc-success)',
              color: 'var(--hc-on-success-bg)',
            }}
          >
            <span>{hmoNotice}</span>
            <button type="button" onClick={() => setHmoNotice(null)} className="underline">
              Dismiss
            </button>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter HMO claims by status">
            {(['all', ...HMO_CLAIM_STATUSES.map((s) => s.value)] as const).map((st) => {
              const active = hmoStatusFilter === st
              const label = st === 'all' ? 'All' : HMO_CLAIM_STATUSES.find((s) => s.value === st)?.label ?? st
              return (
                <button
                  key={st}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setHmoStatusFilter(st)}
                  className="rounded-full border px-3 py-1 text-[11px] font-bold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--hc-primary)' : 'var(--hc-surface-low)',
                    color: active ? 'var(--hc-on-primary)' : 'var(--hc-on-surface)',
                    borderColor: active ? 'var(--hc-primary)' : 'var(--hc-outline)',
                  }}
                >
                  {label}
                </button>
              )
            })}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--hc-on-muted)' }}
              aria-hidden="true"
            />
            <input
              type="search"
              aria-label="Search HMO claims"
              value={hmoSearch}
              onChange={(e) => setHmoSearch(e.target.value)}
              placeholder="Search provider, LOA #, patient..."
              className="w-full rounded-full border pl-8 pr-3 py-1.5 text-xs"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>
        </div>

        {hmoClaimsQuery.isLoading ? (
          <SkeletonBlock variant="table" count={3} label="Loading HMO claims..." />
        ) : (hmoClaimsQuery.data?.data ?? []).length === 0 ? (
          <div
            className="rounded-[12px] border border-dashed p-6 text-center space-y-3"
            style={{ borderColor: 'var(--hc-outline)' }}
          >
            <p className="text-xs font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
              No HMO or insurance claims recorded for this filter.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {(hmoSearch || hmoStatusFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setHmoSearch('')
                    setHmoStatusFilter('all')
                  }}
                  className="hc-btn-secondary rounded-full px-3.5 py-1.5 text-xs font-bold"
                >
                  Clear Filters
                </button>
              )}
              <button
                type="button"
                onClick={openCreateHmoModal}
                className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                New HMO Claim
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr
                  className="border-b text-[11px] uppercase tracking-wider"
                  style={{ borderColor: 'var(--hc-outline)', color: 'var(--hc-on-muted)' }}
                >
                  <th className="py-2.5 pr-3 font-bold">Provider &amp; LOA</th>
                  <th className="py-2.5 px-3 font-bold">Patient</th>
                  <th className="py-2.5 px-3 font-bold text-right">Claimed</th>
                  <th className="py-2.5 px-3 font-bold text-right">Approved</th>
                  <th className="py-2.5 px-3 font-bold">Status</th>
                  <th className="py-2.5 pl-3 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(hmoClaimsQuery.data?.data ?? []).map((claim) => {
                  const badge = getHmoStatusStyle(claim.status)
                  return (
                    <tr
                      key={claim.id}
                      className="border-b"
                      style={{ borderColor: 'var(--hc-outline)' }}
                    >
                      <td className="py-3 pr-3">
                        <p className="font-bold text-sm" style={{ color: 'var(--hc-on-surface)' }}>
                          {claim.hmo_provider}
                        </p>
                        <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                          {claim.loa_number ? `LOA: ${claim.loa_number}` : 'No LOA #'}
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <p className="font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                          {claim.patient_name ?? 'Patient'}
                        </p>
                        {claim.notes && (
                          <p className="text-[11px] truncate max-w-[200px]" style={{ color: 'var(--hc-on-muted)' }}>
                            {claim.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right hc-font-mono font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                        {formatPhpCentavos(claim.claim_amount_centavos)}
                      </td>
                      <td className="py-3 px-3 text-right hc-font-mono font-semibold" style={{ color: 'var(--hc-success)' }}>
                        {formatPhpCentavos(claim.approved_amount_centavos)}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                          style={{ backgroundColor: badge.bg, color: badge.color }}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditHmoModal(claim)}
                            className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            Update
                          </button>
                          <button
                            type="button"
                            disabled={deleteHmoMutation.isPending}
                            onClick={() => deleteHmoMutation.mutate(claim.id)}
                            aria-label={`Delete HMO claim ${claim.hmo_provider}`}
                            className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold"
                            style={{ color: 'var(--hc-error)' }}
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* Create / Update HMO Claim Modal */}
      {showHmoModal && (
        <AccessibleModal
          isOpen={showHmoModal}
          onClose={() => {
            setShowHmoModal(false)
            setEditingClaim(null)
          }}
          titleId="hmo-claim-modal-title"
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-4 shadow-xl"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
                  HMO &amp; Insurance Billing
                </p>
                <h3 id="hmo-claim-modal-title" className="hc-font-display text-2xl font-bold">
                  {editingClaim ? 'Update HMO Claim Status' : 'New HMO Claim'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowHmoModal(false)
                  setEditingClaim(null)
                }}
                aria-label="Close HMO Claim dialog"
                className="hc-btn-secondary inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {hmoFormError && (
              <div
                role="alert"
                className="rounded-[10px] border px-3 py-2 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  borderColor: 'var(--hc-error)',
                  color: 'var(--hc-on-error-bg)',
                }}
              >
                {hmoFormError}
              </div>
            )}

            <form onSubmit={handleHmoSubmit} className="space-y-3.5">
              {!editingClaim && (
                <div>
                  <label htmlFor="hmo-patient" className="block text-xs font-bold mb-1">
                    Patient *
                  </label>
                  <select
                    id="hmo-patient"
                    required
                    value={hmoPatientId || patientsQuery.data?.data?.[0]?.id || ''}
                    onChange={(e) => setHmoPatientId(e.target.value)}
                    className="w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    {(patientsQuery.data?.data ?? []).map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.first_name} {p.last_name} ({p.phone})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="hmo-provider" className="block text-xs font-bold mb-1">
                    HMO Provider *
                  </label>
                  <input
                    id="hmo-provider"
                    type="text"
                    required
                    value={hmoProvider}
                    onChange={(e) => setHmoProvider(e.target.value)}
                    placeholder="e.g. Maxicare, Intellicare"
                    className="w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="hmo-loa" className="block text-xs font-bold mb-1">
                    LOA Number
                  </label>
                  <input
                    id="hmo-loa"
                    type="text"
                    value={hmoLoaNumber}
                    onChange={(e) => setHmoLoaNumber(e.target.value)}
                    placeholder="e.g. MC-2026-4421"
                    className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label htmlFor="hmo-claim-amt" className="block text-xs font-bold mb-1">
                    Claimed (PHP) *
                  </label>
                  <input
                    id="hmo-claim-amt"
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={hmoClaimAmount}
                    onChange={(e) => setHmoClaimAmount(e.target.value)}
                    className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="hmo-approved-amt" className="block text-xs font-bold mb-1">
                    Approved (PHP)
                  </label>
                  <input
                    id="hmo-approved-amt"
                    type="number"
                    step="0.01"
                    min="0"
                    value={hmoApprovedAmount}
                    onChange={(e) => setHmoApprovedAmount(e.target.value)}
                    className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="hmo-status" className="block text-xs font-bold mb-1">
                    Status *
                  </label>
                  <select
                    id="hmo-status"
                    value={hmoStatus}
                    onChange={(e) => setHmoStatus(e.target.value as HmoClaimStatus)}
                    className="w-full rounded-[10px] border px-3 py-2 text-sm"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    {HMO_CLAIM_STATUSES.map((s) => (
                      <option key={s.value} value={s.value}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="hmo-notes" className="block text-xs font-bold mb-1">
                  Notes
                </label>
                <textarea
                  id="hmo-notes"
                  rows={2}
                  value={hmoNotes}
                  onChange={(e) => setHmoNotes(e.target.value)}
                  placeholder="Procedure coverage details or batch reference..."
                  className="w-full rounded-[10px] border px-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowHmoModal(false)
                    setEditingClaim(null)
                  }}
                  className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createHmoMutation.isPending || updateHmoMutation.isPending}
                  className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-60"
                >
                  {createHmoMutation.isPending || updateHmoMutation.isPending
                    ? 'Saving...'
                    : editingClaim
                      ? 'Save Status'
                      : 'Create Claim'}
                </button>
              </div>
            </form>
          </div>
        </AccessibleModal>
      )}

      {/* BIR Official Receipt Summary Modal */}
      {showBirOrModal && (
        <AccessibleModal
          isOpen={showBirOrModal}
          onClose={() => setShowBirOrModal(false)}
          titleId="bir-or-summary-title"
        >
          <div
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-5 shadow-xl"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3 border-b pb-4" style={{ borderColor: 'var(--hc-outline)' }}>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-primary)' }}>
                  Philippine BIR Tax Reporting
                </p>
                <h3 id="bir-or-summary-title" className="hc-font-display text-2xl font-bold mt-0.5">
                  BIR Official Receipt Summary ({fromDate} to {toDate})
                </h3>
                <p className="text-xs mt-0.5" style={{ color: 'var(--hc-on-muted)' }}>
                  {birOrQuery.data?.clinic.name ?? clinicName} ·{' '}
                  {birOrQuery.data?.clinic.tax_status === 'vat_registered'
                    ? 'VAT-Registered (12%)'
                    : 'Non-VAT Practice'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!birOrQuery.data}
                  onClick={handleExportBirOrCsv}
                  className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  Export BIR OR CSV
                </button>
                <button
                  type="button"
                  onClick={() => setShowBirOrModal(false)}
                  aria-label="Close BIR OR Summary"
                  className="hc-btn-secondary inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {birOrQuery.isLoading ? (
              <SkeletonBlock variant="table" count={4} label="Loading BIR Official Receipt summary..." />
            ) : birOrQuery.isError ? (
              <div
                role="alert"
                className="rounded-[12px] border p-4 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  borderColor: 'var(--hc-error)',
                  color: 'var(--hc-on-error-bg)',
                }}
              >
                Unable to load BIR Official Receipt summary.
              </div>
            ) : birOrQuery.data ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-[12px] border p-3.5" style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                      Total ORs Issued
                    </p>
                    <p className="hc-font-mono text-xl font-bold mt-1">
                      {birOrQuery.data.summary.total_or_count}
                    </p>
                  </div>
                  <div className="rounded-[12px] border p-3.5" style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                      Gross Receipts
                    </p>
                    <p className="hc-font-mono text-xl font-bold mt-1" style={{ color: 'var(--hc-primary)' }}>
                      {formatPhpCentavos(birOrQuery.data.summary.gross_receipts_centavos)}
                    </p>
                  </div>
                  <div className="rounded-[12px] border p-3.5" style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                      12% VAT / Exempt
                    </p>
                    <p className="hc-font-mono text-sm font-bold mt-1">
                      VAT: {formatPhpCentavos(birOrQuery.data.summary.vat_centavos)}
                    </p>
                    <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      Exempt: {formatPhpCentavos(birOrQuery.data.summary.vat_exempt_sales_centavos)}
                    </p>
                  </div>
                  <div className="rounded-[12px] border p-3.5" style={{ backgroundColor: 'var(--hc-surface-low)', borderColor: 'var(--hc-outline)' }}>
                    <p className="text-[10px] font-bold uppercase" style={{ color: 'var(--hc-on-muted)' }}>
                      SC/PWD Discounts
                    </p>
                    <p className="hc-font-mono text-xl font-bold mt-1" style={{ color: 'var(--hc-warning)' }}>
                      {formatPhpCentavos(birOrQuery.data.summary.sc_pwd_discount_centavos)}
                    </p>
                  </div>
                </div>

                {birOrQuery.data.receipts.length === 0 ? (
                  <div
                    className="rounded-[12px] border border-dashed p-6 text-center space-y-3"
                    style={{ borderColor: 'var(--hc-outline)', color: 'var(--hc-on-muted)' }}
                  >
                    <p className="text-xs">
                      No Official Receipts were issued during this date range. Issue an OR from
                      Billing Ledger to include it here.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setShowBirOrModal(false)
                        onNavigateTab('billing')
                      }}
                      className="hc-btn-primary rounded-full px-4 py-2 text-xs font-bold"
                    >
                      Open Billing Ledger
                    </button>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-[12px] border" style={{ borderColor: 'var(--hc-outline)' }}>
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr
                          className="border-b text-[11px] uppercase tracking-wider"
                          style={{
                            backgroundColor: 'var(--hc-surface-low)',
                            borderColor: 'var(--hc-outline)',
                            color: 'var(--hc-on-muted)',
                          }}
                        >
                          <th className="px-3 py-2.5 font-bold">OR #</th>
                          <th className="px-3 py-2.5 font-bold">Invoice #</th>
                          <th className="px-3 py-2.5 font-bold">Patient</th>
                          <th className="px-3 py-2.5 font-bold">SC/PWD</th>
                          <th className="px-3 py-2.5 font-bold text-right">Discount</th>
                          <th className="px-3 py-2.5 font-bold text-right">Net Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {birOrQuery.data.receipts.map((r) => (
                          <tr key={r.id} className="border-b" style={{ borderColor: 'var(--hc-outline)' }}>
                            <td className="px-3 py-2.5 hc-font-mono font-bold" style={{ color: 'var(--hc-primary)' }}>
                              {r.official_receipt_number}
                            </td>
                            <td className="px-3 py-2.5 hc-font-mono">{r.invoice_number}</td>
                            <td className="px-3 py-2.5 font-semibold">{r.patient_name ?? 'Patient'}</td>
                            <td className="px-3 py-2.5">
                              {r.is_senior_or_pwd ? (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor: 'var(--hc-primary-container)',
                                    color: 'var(--hc-on-primary-container)',
                                  }}
                                >
                                  SC/PWD {r.senior_pwd_id_number ? `(${r.senior_pwd_id_number})` : ''}
                                </span>
                              ) : (
                                <span style={{ color: 'var(--hc-on-muted)' }}>—</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 text-right hc-font-mono">
                              {formatPhpCentavos(r.discount_centavos)}
                            </td>
                            <td className="px-3 py-2.5 text-right hc-font-mono font-bold">
                              {formatPhpCentavos(r.total_centavos)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </AccessibleModal>
      )}
    </div>
  )
}
