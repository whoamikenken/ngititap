import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Percent,
  Receipt,
  Stethoscope,
  Wallet,
} from 'lucide-react'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import {
  buildReportsCsv,
  fetchMyCommissions,
  fetchOwnerCommissions,
  fetchReportsSummary,
  formatBpsPercent,
  formatPhpCentavos,
  getCurrentMonthRange,
  getPreviousMonthRange,
  getYearToDateRange,
  PAYMENT_METHOD_LABELS,
  triggerCsvDownload,
} from './reportsApi'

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
  const defaultRange = getCurrentMonthRange()
  const [fromDate, setFromDate] = useState(defaultRange.from)
  const [toDate, setToDate] = useState(defaultRange.to)

  const isRangeValid = Boolean(fromDate && toDate && fromDate <= toDate)
  const isOwner = role === 'owner'
  const isAssociateOrHygienist = role === 'associate_dentist' || role === 'hygienist'

  const summaryQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'reports', 'summary', fromDate, toDate],
    queryFn: () => fetchReportsSummary(token, clinicSlug, fromDate, toDate),
    enabled: Boolean(token && clinicSlug && isRangeValid),
  })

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
              onClick={handleExportCsv}
              disabled={!summary || !isRangeValid}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50"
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
            <div className="space-y-3 animate-pulse">
              {[1, 2, 3, 4].map((n) => (
                <div
                  key={n}
                  className="h-9 rounded-[8px]"
                  style={{ backgroundColor: 'var(--hc-surface-low)' }}
                />
              ))}
            </div>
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
            <div className="h-36 rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--hc-surface-low)' }} />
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
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              No practitioner commission data recorded for this period.
            </p>
          )}
        </section>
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
            <div className="h-32 rounded-[12px] animate-pulse" style={{ backgroundColor: 'var(--hc-surface-low)' }} />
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
    </div>
  )
}
