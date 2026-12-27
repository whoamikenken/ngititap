import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Lock,
  Plus,
  Wallet,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { ApiRequestError } from '../../lib/api'
import {
  type CommissionPayoutRecord,
  type CommissionPayoutStatus,
  type PractitionerCommissionRow,
  buildCommissionPayoutCsv,
  createCommissionPayout,
  deleteCommissionPayout,
  fetchCommissionPayouts,
  finalizeCommissionPayout,
  formatBpsPercent,
  formatPhpCentavos,
  markCommissionPayoutPaid,
  triggerCsvDownload,
} from './reportsApi'

interface CommissionPayoutsPanelProps {
  token: string
  clinicSlug: string
  fromDate: string
  toDate: string
  practitioners: PractitionerCommissionRow[]
}

function statusBadgeStyle(status: CommissionPayoutStatus): { bg: string; color: string; label: string } {
  switch (status) {
    case 'paid':
      return { bg: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)', label: 'Paid' }
    case 'finalized':
      return { bg: 'var(--hc-primary-container)', color: 'var(--hc-on-primary-container)', label: 'Finalized (Locked)' }
    case 'draft':
    default:
      return { bg: 'var(--hc-surface-mid)', color: 'var(--hc-on-muted)', label: 'Draft' }
  }
}

export function CommissionPayoutsPanel({
  token,
  clinicSlug,
  fromDate,
  toDate,
  practitioners,
}: CommissionPayoutsPanelProps) {
  const queryClient = useQueryClient()

  const [selectedDentistId, setSelectedDentistId] = useState('')
  const [deductLabFees, setDeductLabFees] = useState(false)
  const [draftNotes, setDraftNotes] = useState('')
  const [statusFilter, setStatusFilter] = useState<CommissionPayoutStatus | 'all'>('all')
  const [expandedPayoutId, setExpandedPayoutId] = useState<string | null>(null)
  const [payingPayoutId, setPayingPayoutId] = useState<string | null>(null)
  const [paymentRef, setPaymentRef] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const effectiveDentistId = selectedDentistId || practitioners[0]?.user_id || ''

  const payoutsQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'reports', 'commission-payouts', statusFilter],
    queryFn: () => fetchCommissionPayouts(token, clinicSlug, { status: statusFilter }),
    enabled: Boolean(token && clinicSlug),
  })

  const createDraftMutation = useMutation({
    mutationFn: () => {
      if (!effectiveDentistId) {
        throw new Error('Select a practitioner to generate a payout settlement.')
      }
      return createCommissionPayout(token, clinicSlug, {
        dentist_user_id: effectiveDentistId,
        period_start: fromDate,
        period_end: toDate,
        deduct_lab_fees: deductLabFees,
        notes: draftNotes.trim() || null,
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      setDraftNotes('')
      setExpandedPayoutId(res.payout.id)
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'reports', 'commission-payouts'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Unable to create commission payout settlement.',
      )
    },
  })

  const finalizeMutation = useMutation({
    mutationFn: (payoutId: string) => finalizeCommissionPayout(token, clinicSlug, payoutId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'reports', 'commission-payouts'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Unable to finalize payout statement.',
      )
    },
  })

  const markPaidMutation = useMutation({
    mutationFn: ({ payoutId, ref }: { payoutId: string; ref: string }) =>
      markCommissionPayoutPaid(token, clinicSlug, payoutId, {
        payment_reference: ref.trim() || null,
      }),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      setPayingPayoutId(null)
      setPaymentRef('')
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'reports', 'commission-payouts'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Unable to mark payout as paid.',
      )
    },
  })

  const archiveMutation = useMutation({
    mutationFn: (payoutId: string) => deleteCommissionPayout(token, clinicSlug, payoutId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'reports', 'commission-payouts'],
      })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Unable to archive draft payout.',
      )
    },
  })

  function handleCreateSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setErrorMsg(null)
    createDraftMutation.mutate()
  }

  function handleDownloadCsv(payout: CommissionPayoutRecord) {
    const csv = buildCommissionPayoutCsv(payout)
    const slug = (payout.dentist_name ?? 'practitioner')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
    triggerCsvDownload(`commission-payout-${slug}-${payout.period_start}-to-${payout.period_end}.csv`, csv)
  }

  const payouts = payoutsQuery.data?.data ?? []

  return (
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
            Immutable Commission Payout Settlements
          </h3>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Snapshot practitioner rates, attributed payment lines, and optional lab fee deductions
            for period <span className="hc-font-mono">{fromDate}</span> to{' '}
            <span className="hc-font-mono">{toDate}</span>. Finalized statements never shift when
            future commission rates change.
          </p>
        </div>

        <select
          aria-label="Filter payout settlements by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as CommissionPayoutStatus | 'all')}
          className="rounded-[10px] border px-3 py-1.5 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        >
          <option value="all">All Statuses</option>
          <option value="draft">Draft</option>
          <option value="finalized">Finalized</option>
          <option value="paid">Paid</option>
        </select>
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-[10px] border px-3.5 py-2 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            borderColor: 'var(--hc-success)',
            color: 'var(--hc-on-success-bg)',
          }}
        >
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-[10px] border px-3.5 py-2 text-xs font-semibold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          {errorMsg}
        </div>
      )}

      {/* Generate Draft Settlement Form */}
      <form
        onSubmit={handleCreateSubmit}
        className="rounded-[12px] border p-4 space-y-3"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="grid gap-3 sm:grid-cols-12 items-end">
          <div className="sm:col-span-4">
            <label
              htmlFor="payout_practitioner"
              className="block text-xs font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Practitioner
            </label>
            <select
              id="payout_practitioner"
              value={effectiveDentistId}
              onChange={(e) => setSelectedDentistId(e.target.value)}
              className="mt-1 w-full rounded-[10px] border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              {practitioners.length === 0 ? (
                <option value="">No practitioners available</option>
              ) : (
                practitioners.map((p) => (
                  <option key={p.user_id} value={p.user_id}>
                    {p.name ?? 'Practitioner'} ({formatBpsPercent(p.commission_rate_bps)})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="sm:col-span-4">
            <label
              htmlFor="payout_notes"
              className="block text-xs font-bold"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Payroll Notes (Optional)
            </label>
            <input
              id="payout_notes"
              type="text"
              placeholder="e.g. Dec 2026 semi-monthly settlement"
              value={draftNotes}
              onChange={(e) => setDraftNotes(e.target.value)}
              className="mt-1 w-full rounded-[10px] border px-3 py-2 text-xs"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>

          <div className="sm:col-span-4 flex flex-wrap items-center justify-between gap-2">
            <label
              className="inline-flex items-center gap-2 text-xs font-semibold cursor-pointer"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              <input
                type="checkbox"
                checked={deductLabFees}
                onChange={(e) => setDeductLabFees(e.target.checked)}
              />
              <span>Deduct Lab Fees</span>
            </label>

            <button
              type="submit"
              disabled={createDraftMutation.isPending || !effectiveDentistId}
              className="hc-btn-primary inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              {createDraftMutation.isPending ? 'Generating…' : 'Create Draft Payout'}
            </button>
          </div>
        </div>
      </form>

      {/* Payouts List */}
      {payoutsQuery.isLoading ? (
        <SkeletonBlock variant="rows" count={3} label="Loading commission payout settlements..." />
      ) : payouts.length === 0 ? (
        <p className="text-xs py-3 text-center" style={{ color: 'var(--hc-on-muted)' }}>
          No commission payout settlements created yet. Use the form above to snapshot a pay period.
        </p>
      ) : (
        <div className="space-y-3">
          {payouts.map((payout) => {
            const badge = statusBadgeStyle(payout.status)
            const isExpanded = expandedPayoutId === payout.id
            const isPaying = payingPayoutId === payout.id

            return (
              <div
                key={payout.id}
                className="rounded-[12px] border p-4 space-y-3"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                        {payout.dentist_name ?? 'Practitioner'}
                      </span>
                      <span
                        className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase"
                        style={{ backgroundColor: badge.bg, color: badge.color }}
                      >
                        {badge.label}
                      </span>
                      <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                        {payout.period_start} → {payout.period_end}
                      </span>
                    </div>
                    <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      Gross: <strong className="hc-font-mono">{formatPhpCentavos(payout.gross_collections_centavos)}</strong>
                      {payout.lab_fee_deduction_centavos > 0 && (
                        <>
                          {' '}− Lab: <strong className="hc-font-mono">{formatPhpCentavos(payout.lab_fee_deduction_centavos)}</strong>
                        </>
                      )}
                      {' '}× Locked Rate:{' '}
                      <strong className="hc-font-mono" style={{ color: 'var(--hc-primary)' }}>
                        {formatBpsPercent(payout.commission_rate_bps_snapshot)}
                      </strong>
                      {payout.payment_reference && (
                        <>
                          {' '}· Ref: <span className="hc-font-mono">{payout.payment_reference}</span>
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="hc-font-mono text-base font-bold tabular-nums"
                      style={{ color: 'var(--hc-success)' }}
                    >
                      {formatPhpCentavos(payout.commission_centavos)}
                    </span>

                    {payout.status === 'draft' && (
                      <>
                        <button
                          type="button"
                          disabled={finalizeMutation.isPending}
                          onClick={() => finalizeMutation.mutate(payout.id)}
                          className="hc-btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold"
                        >
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Finalize &amp; Lock
                        </button>
                        <button
                          type="button"
                          aria-label="Archive draft payout"
                          disabled={archiveMutation.isPending}
                          onClick={() => archiveMutation.mutate(payout.id)}
                          className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold"
                        >
                          <Archive className="h-3 w-3" aria-hidden="true" />
                        </button>
                      </>
                    )}

                    {payout.status === 'finalized' && (
                      <button
                        type="button"
                        onClick={() => {
                          setPayingPayoutId(isPaying ? null : payout.id)
                          setPaymentRef('')
                        }}
                        className="hc-btn-primary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold"
                      >
                        <Wallet className="h-3 w-3" aria-hidden="true" />
                        Mark Paid
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleDownloadCsv(payout)}
                      className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-bold"
                    >
                      <Download className="h-3 w-3" aria-hidden="true" />
                      CSV
                    </button>

                    <button
                      type="button"
                      onClick={() => setExpandedPayoutId(isExpanded ? null : payout.id)}
                      className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-bold"
                    >
                      {payout.line_count} line{payout.line_count === 1 ? '' : 's'}
                      {isExpanded ? (
                        <ChevronUp className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3 w-3" aria-hidden="true" />
                      )}
                    </button>
                  </div>
                </div>

                {isPaying && payout.status === 'finalized' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      markPaidMutation.mutate({ payoutId: payout.id, ref: paymentRef })
                    }}
                    className="flex flex-wrap items-center gap-2 pt-2 border-t"
                    style={{ borderColor: 'var(--hc-outline)' }}
                  >
                    <input
                      type="text"
                      placeholder="Payment reference (e.g. InstaPay / BPI ref #)"
                      value={paymentRef}
                      onChange={(e) => setPaymentRef(e.target.value)}
                      className="flex-1 min-w-[200px] rounded-[10px] border px-3 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={markPaidMutation.isPending}
                      className="hc-btn-primary inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs font-bold"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {markPaidMutation.isPending ? 'Recording…' : 'Confirm Disbursement'}
                    </button>
                  </form>
                )}

                {isExpanded && (
                  <div
                    className="pt-2 border-t space-y-1.5"
                    style={{ borderColor: 'var(--hc-outline)' }}
                  >
                    {payout.lines.length === 0 ? (
                      <p className="text-xs italic" style={{ color: 'var(--hc-on-muted)' }}>
                        No attributed payment lines in this period.
                      </p>
                    ) : (
                      payout.lines.map((line) => (
                        <div
                          key={line.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-xs py-1"
                        >
                          <div className="min-w-0">
                            <span className="font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                              {line.description}
                            </span>
                            <span
                              className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-mono"
                              style={{
                                backgroundColor: 'var(--hc-surface-mid)',
                                color: 'var(--hc-on-muted)',
                              }}
                            >
                              {line.attribution_source}
                            </span>
                          </div>
                          <span
                            className="hc-font-mono font-bold tabular-nums"
                            style={{ color: 'var(--hc-on-surface)' }}
                          >
                            {formatPhpCentavos(line.attributed_amount_centavos)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
