import { useQuery } from '@tanstack/react-query'
import { Award, BadgeCheck, CalendarRange, CheckCircle2, Download, FileCheck2, Smile, Wallet } from 'lucide-react'
import { useState } from 'react'
import {
  buildCommissionPayoutCsv,
  fetchCommissionPayouts,
  triggerCsvDownload,
} from '../reports/reportsApi'
import { fetchMyCommissions } from './dentistApi'
import {
  formatBpsPercent,
  formatPhpFromCentavos,
  formatRoleLabel,
  formatShortDateTime,
  getCurrentMonthRangeIso,
} from './dentistFormatters'

interface DentistCommissionsSubViewProps {
  token: string
  clinicSlug: string
  onOpenOdontogram: (patientId: string) => void
}

export function DentistCommissionsSubView({
  token,
  clinicSlug,
  onOpenOdontogram,
}: DentistCommissionsSubViewProps) {
  const defaultRange = getCurrentMonthRangeIso()
  const [fromDate, setFromDate] = useState<string>(defaultRange.from)
  const [toDate, setToDate] = useState<string>(defaultRange.to)

  const invalidRange = Boolean(fromDate && toDate && fromDate > toDate)

  const commissionsQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'my-commissions', fromDate, toDate],
    queryFn: () => fetchMyCommissions(token, clinicSlug, { from: fromDate, to: toDate }),
    enabled: Boolean(token && clinicSlug && !invalidRange),
  })

  const payoutsQuery = useQuery({
    queryKey: ['dentist', clinicSlug, 'my-commission-payouts'],
    queryFn: () => fetchCommissionPayouts(token, clinicSlug, { mine: true }),
    enabled: Boolean(token && clinicSlug),
  })

  const practitioner = commissionsQuery.data?.practitioner ?? null
  const completedAppointments = commissionsQuery.data?.completed_appointments ?? []
  const settledPayouts = payoutsQuery.data?.data ?? []

  return (
    <div className="space-y-5">
      {/* Header & Date Range Picker */}
      <section
        className="rounded-[16px] border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2
              className="hc-font-display text-2xl sm:text-3xl font-bold leading-tight"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              My Reports &amp; Commission
            </h2>
            <p className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Exact centavo practitioner payout statement computed from attributed paid collections.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label className="space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
              <span className="block">From</span>
              <input
                type="date"
                aria-label="Commission start date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="hc-font-mono rounded-[10px] border px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>
            <label className="space-y-1 text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
              <span className="block">To</span>
              <input
                type="date"
                aria-label="Commission end date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="hc-font-mono rounded-[10px] border px-3 py-1.5 text-xs font-semibold"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </label>
            <button
              type="button"
              onClick={() => {
                const range = getCurrentMonthRangeIso()
                setFromDate(range.from)
                setToDate(range.to)
              }}
              className="hc-btn-secondary rounded-full px-3 py-1.5 text-xs font-bold"
            >
              This Month
            </button>
          </div>
        </div>

        {invalidRange && (
          <div
            role="alert"
            className="rounded-[10px] border px-3.5 py-2 text-xs font-bold"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              color: 'var(--hc-on-error-bg)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            Start date must be on or before end date.
          </div>
        )}

        {commissionsQuery.isError && (
          <div
            role="alert"
            className="rounded-[10px] border px-3.5 py-2 text-xs font-bold"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              color: 'var(--hc-on-error-bg)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            {commissionsQuery.error instanceof Error
              ? commissionsQuery.error.message
              : 'Unable to load personal commission statement.'}
          </div>
        )}

        {/* Practitioner Credential Strip */}
        {practitioner && (
          <div
            className="rounded-[12px] border p-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <span className="inline-flex items-center gap-1.5 font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              <BadgeCheck className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
              PRC License:{' '}
              <span className="hc-font-mono">
                {practitioner.prc_license_number || 'Not on file'}
              </span>
            </span>
            <span style={{ color: 'var(--hc-on-muted)' }}>
              Specialty:{' '}
              <strong style={{ color: 'var(--hc-on-surface)' }}>
                {practitioner.specialty || 'General Dentistry'}
              </strong>
            </span>
            <span style={{ color: 'var(--hc-on-muted)' }}>
              Role:{' '}
              <strong style={{ color: 'var(--hc-on-surface)' }}>
                {formatRoleLabel(practitioner.role)}
              </strong>
            </span>
            <span style={{ color: 'var(--hc-on-muted)' }}>
              Commission Rate:{' '}
              <strong className="hc-font-mono tabular-nums" style={{ color: 'var(--hc-primary)' }}>
                {formatBpsPercent(practitioner.commission_rate_bps)}
              </strong>
            </span>
          </div>
        )}

        {/* Commission KPI Cards */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div
            className="rounded-[14px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className="text-xs font-bold uppercase tracking-wide"
                style={{ color: 'var(--hc-on-primary-container)' }}
              >
                Commission Payout
              </span>
              <Wallet
                className="h-4 w-4 shrink-0"
                style={{ color: 'var(--hc-on-primary-container)' }}
                aria-hidden="true"
              />
            </div>
            <p
              className="hc-font-mono text-2xl font-bold tabular-nums"
              style={{ color: 'var(--hc-on-primary-container)' }}
            >
              {commissionsQuery.isLoading
                ? '—'
                : formatPhpFromCentavos(practitioner?.commission_centavos ?? 0)}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-primary-container)' }}>
              Exact half-up centavo payout
            </p>
          </div>

          <div
            className="rounded-[14px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--hc-on-muted)' }}>
                Gross Collections
              </span>
              <Award className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
            </div>
            <p
              className="hc-font-mono text-2xl font-bold tabular-nums"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {commissionsQuery.isLoading
                ? '—'
                : formatPhpFromCentavos(practitioner?.gross_collections_centavos ?? 0)}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Attributed paid invoices in period
            </p>
          </div>

          <div
            className="rounded-[14px] border p-4 space-y-1.5"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--hc-on-muted)' }}>
                Completed Visits
              </span>
              <CheckCircle2 className="h-4 w-4 shrink-0" style={{ color: 'var(--hc-success)' }} aria-hidden="true" />
            </div>
            <p
              className="hc-font-mono text-2xl font-bold tabular-nums"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {commissionsQuery.isLoading ? '—' : (practitioner?.completed_visits ?? 0)}
            </p>
            <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Rate:{' '}
              <span className="hc-font-mono tabular-nums font-bold">
                {practitioner ? formatBpsPercent(practitioner.commission_rate_bps) : '—'}
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* Finalized & Paid Payout Statements */}
      <section
        aria-label="Finalized commission payout statements"
        className="rounded-[16px] border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-center gap-2">
          <FileCheck2 className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
          <h3
            className="hc-font-display text-xl font-bold"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            Finalized Payout Statements
          </h3>
        </div>

        {payoutsQuery.isLoading ? (
          <p className="text-xs py-2" style={{ color: 'var(--hc-on-muted)' }}>
            Loading payout statements…
          </p>
        ) : settledPayouts.length === 0 ? (
          <p className="text-xs py-2" style={{ color: 'var(--hc-on-muted)' }}>
            No finalized commission payout statements have been published yet.
          </p>
        ) : (
          <div className="space-y-2.5">
            {settledPayouts.map((payout) => (
              <div
                key={payout.id}
                className="rounded-[12px] border p-3.5 flex flex-wrap items-center justify-between gap-3"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="hc-font-mono text-xs font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                      {payout.period_start} → {payout.period_end}
                    </span>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                      style={{
                        backgroundColor:
                          payout.status === 'paid'
                            ? 'var(--hc-success-bg)'
                            : 'var(--hc-primary-container)',
                        color:
                          payout.status === 'paid'
                            ? 'var(--hc-on-success-bg)'
                            : 'var(--hc-on-primary-container)',
                      }}
                    >
                      {payout.status === 'paid' ? 'Paid' : 'Finalized'}
                    </span>
                  </div>
                  <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                    Gross: <span className="hc-font-mono">{formatPhpFromCentavos(payout.gross_collections_centavos)}</span>
                    {payout.lab_fee_deduction_centavos > 0 && (
                      <>
                        {' '}− Lab: <span className="hc-font-mono">{formatPhpFromCentavos(payout.lab_fee_deduction_centavos)}</span>
                      </>
                    )}
                    {' '}· Locked Rate:{' '}
                    <strong className="hc-font-mono">{formatBpsPercent(payout.commission_rate_bps_snapshot)}</strong>
                    {payout.payment_reference ? ` · Ref: ${payout.payment_reference}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <span
                    className="hc-font-mono text-base font-bold tabular-nums"
                    style={{ color: 'var(--hc-success)' }}
                  >
                    {formatPhpFromCentavos(payout.commission_centavos)}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      triggerCsvDownload(
                        `my-commission-${payout.period_start}-to-${payout.period_end}.csv`,
                        buildCommissionPayoutCsv(payout),
                      )
                    }
                    className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    CSV
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Completed Visits Table (Desktop) & Cards (Mobile) */}
      <section
        aria-label="Completed visits in period"
        className="rounded-[16px] border p-5 space-y-4"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarRange className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
            <h3
              className="hc-font-display text-xl font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Completed Visits in Period
            </h3>
          </div>
          <span className="hc-font-mono text-xs tabular-nums" style={{ color: 'var(--hc-on-muted)' }}>
            {fromDate} to {toDate}
          </span>
        </div>

        {commissionsQuery.isLoading ? (
          <p className="text-xs py-3" style={{ color: 'var(--hc-on-muted)' }}>
            Calculating commission statement…
          </p>
        ) : completedAppointments.length === 0 ? (
          <p className="text-xs py-3" style={{ color: 'var(--hc-on-muted)' }}>
            No completed visits recorded in this date range.
          </p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr
                    className="border-b text-[11px] uppercase tracking-wide"
                    style={{
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-muted)',
                    }}
                  >
                    <th className="py-2.5 pr-4 font-bold">Date &amp; Time</th>
                    <th className="py-2.5 pr-4 font-bold">Patient</th>
                    <th className="py-2.5 pr-4 font-bold">Chair</th>
                    <th className="py-2.5 pr-4 font-bold">Notes</th>
                    <th className="py-2.5 text-right font-bold">Chart</th>
                  </tr>
                </thead>
                <tbody>
                  {completedAppointments.map((visit) => (
                    <tr
                      key={visit.id}
                      className="border-b last:border-b-0"
                      style={{ borderColor: 'var(--hc-outline)' }}
                    >
                      <td
                        className="py-3 pr-4 hc-font-mono tabular-nums whitespace-nowrap"
                        style={{ color: 'var(--hc-on-surface)' }}
                      >
                        {formatShortDateTime(visit.scheduled_start)}
                      </td>
                      <td className="py-3 pr-4 font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        {visit.patient_name || 'Patient'}
                      </td>
                      <td className="py-3 pr-4" style={{ color: 'var(--hc-on-muted)' }}>
                        {visit.chair_label || '—'}
                      </td>
                      <td className="py-3 pr-4 max-w-xs truncate" style={{ color: 'var(--hc-on-muted)' }}>
                        {visit.notes || '—'}
                      </td>
                      <td className="py-3 text-right">
                        <button
                          type="button"
                          onClick={() => onOpenOdontogram(visit.patient_id)}
                          className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold"
                        >
                          <Smile className="h-3 w-3" aria-hidden="true" />
                          Odontogram
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards (< md, zero horizontal overflow) */}
            <div className="space-y-2.5 md:hidden">
              {completedAppointments.map((visit) => (
                <div
                  key={visit.id}
                  className="rounded-[12px] border p-3.5 space-y-2"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold truncate" style={{ color: 'var(--hc-on-surface)' }}>
                      {visit.patient_name || 'Patient'}
                    </p>
                    {visit.chair_label && (
                      <span className="text-[11px] font-semibold shrink-0" style={{ color: 'var(--hc-on-muted)' }}>
                        {visit.chair_label}
                      </span>
                    )}
                  </div>
                  <p className="hc-font-mono text-xs tabular-nums" style={{ color: 'var(--hc-primary)' }}>
                    {formatShortDateTime(visit.scheduled_start)}
                  </p>
                  {visit.notes && (
                    <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      {visit.notes}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenOdontogram(visit.patient_id)}
                    className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                  >
                    <Smile className="h-3.5 w-3.5" aria-hidden="true" />
                    Open Odontogram
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </section>
    </div>
  )
}
