import { keepPreviousData, useQuery } from '@tanstack/react-query'
import {
  ChevronLeft,
  ChevronRight,
  Download,
  FilterX,
  Search,
  ShieldCheck,
} from 'lucide-react'
import { useState } from 'react'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import { ApiRequestError } from '../../lib/api'
import { formatAuditActionLabel, formatPhtDateTime } from '../../lib/formatters'
import { clinicQueryKeys } from '../../lib/queryKeys'
import { useDebouncedValue } from '../../lib/useDebouncedValue'
import { downloadAuditLogsCsv, fetchAuditLogs } from './auditLogsApi'

interface AuditLogPanelProps {
  token: string
  clinicSlug: string
}

const RESOURCE_TYPE_OPTIONS = [
  { value: '', label: 'All Resources' },
  { value: 'patient', label: 'Patient' },
  { value: 'appointment', label: 'Appointment' },
  { value: 'invoice', label: 'Invoice' },
  { value: 'payment', label: 'Payment' },
  { value: 'treatment_plan', label: 'Treatment Plan' },
  { value: 'clinical_note', label: 'Clinical Note' },
  { value: 'odontogram_entry', label: 'Odontogram' },
  { value: 'patient_file', label: 'Patient File' },
  { value: 'patient_consent', label: 'Consent' },
  { value: 'clinic_membership', label: 'Staff Membership' },
  { value: 'inventory_item', label: 'Inventory' },
  { value: 'lab_case', label: 'Lab Case' },
  { value: 'hmo_claim', label: 'HMO Claim' },
  { value: 'sterilization_log', label: 'Sterilization Log' },
  { value: 'clinic', label: 'Clinic' },
] as const

/**
 * RA 10173 Compliance Audit Trail Explorer & DPO CSV Exporter.
 * Owner-only panel backed by immutable append-only `audit_logs` under PostgreSQL RLS.
 */
export function AuditLogPanel({ token, clinicSlug }: AuditLogPanelProps) {
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 250)
  const [actionFilter, setActionFilter] = useState('')
  const [auditableType, setAuditableType] = useState('')
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [page, setPage] = useState(1)
  const [expandedRowId, setExpandedRowId] = useState<string | null>(null)
  const [isExporting, setIsExporting] = useState(false)
  const [exportNotice, setExportNotice] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)

  const filters = {
    action: actionFilter || undefined,
    auditable_type: auditableType || undefined,
    from: fromDate || undefined,
    to: toDate || undefined,
    q: debouncedSearch.trim() || undefined,
    page,
    per_page: 25,
  }

  const { data, isLoading, isError, error } = useQuery({
    queryKey: clinicQueryKeys(clinicSlug).auditLogsList(filters),
    queryFn: () => fetchAuditLogs(token, clinicSlug, filters),
    placeholderData: keepPreviousData,
  })

  const logs = data?.data ?? []
  const pagination = data?.meta.pagination
  const distinctActions = data?.meta.distinct_actions ?? []
  const hasFilters = Boolean(search || actionFilter || auditableType || fromDate || toDate)

  function handleResetFilters() {
    setSearch('')
    setActionFilter('')
    setAuditableType('')
    setFromDate('')
    setToDate('')
    setPage(1)
  }

  async function handleExportCsv() {
    setIsExporting(true)
    setExportError(null)
    setExportNotice(null)
    try {
      const result = await downloadAuditLogsCsv(token, clinicSlug, {
        action: actionFilter || undefined,
        auditable_type: auditableType || undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
        q: debouncedSearch.trim() || undefined,
      })
      setExportNotice(`Downloaded ${result.filename} (export event recorded in audit trail).`)
    } catch (err) {
      setExportError(
        err instanceof ApiRequestError ? err.message : 'Unable to export audit logs CSV.',
      )
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <section className="space-y-5" aria-label="RA 10173 Compliance Audit Trail">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            <h2 className="text-lg font-bold" style={{ color: 'var(--hc-on-surface)' }}>
              RA 10173 Compliance Audit Trail
            </h2>
          </div>
          <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
            Immutable append-only activity log enforced at the PostgreSQL trigger layer. Every DPO
            CSV export is self-audited.
          </p>
        </div>

        <button
          type="button"
          disabled={isExporting}
          onClick={() => void handleExportCsv()}
          className="hc-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {isExporting ? 'Exporting CSV…' : 'Export CSV (DPO)'}
        </button>
      </div>

      {exportNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900"
        >
          {exportNotice}
        </div>
      )}
      {exportError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800"
        >
          {exportError}
        </div>
      )}

      {/* Filter Toolbar */}
      <div
        className="grid gap-3 rounded-xl border p-4 sm:grid-cols-2 lg:grid-cols-6"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="sm:col-span-2">
          <label
            htmlFor="audit_search"
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Search Actor, Action, ID, IP
          </label>
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2"
              style={{ color: 'var(--hc-on-muted)' }}
              aria-hidden="true"
            />
            <input
              id="audit_search"
              type="search"
              placeholder="e.g. voided, Maria, UUID…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setPage(1)
              }}
              className="w-full rounded-lg border py-1.5 pl-8 pr-3 text-xs"
              style={{
                backgroundColor: 'var(--hc-card)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="audit_action_filter"
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Action
          </label>
          <select
            id="audit_action_filter"
            value={actionFilter}
            onChange={(e) => {
              setActionFilter(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <option value="">All Actions</option>
            {distinctActions.map((act) => (
              <option key={act} value={act}>
                {act}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="audit_resource_filter"
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Resource
          </label>
          <select
            id="audit_resource_filter"
            value={auditableType}
            onChange={(e) => {
              setAuditableType(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            {RESOURCE_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value || 'all'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="audit_from_date"
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            From (PHT)
          </label>
          <input
            id="audit_from_date"
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-lg border px-2.5 py-1.5 text-xs hc-font-mono"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        <div>
          <label
            htmlFor="audit_to_date"
            className="mb-1 block text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            To (PHT)
          </label>
          <input
            id="audit_to_date"
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value)
              setPage(1)
            }}
            className="w-full rounded-lg border px-2.5 py-1.5 text-xs hc-font-mono"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          />
        </div>

        {hasFilters && (
          <div className="sm:col-span-2 lg:col-span-6 flex justify-end">
            <button
              type="button"
              onClick={handleResetFilters}
              className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold"
            >
              <FilterX className="h-3.5 w-3.5" aria-hidden="true" />
              Reset Filters
            </button>
          </div>
        )}
      </div>

      {/* Results Table */}
      {isLoading ? (
        <SkeletonBlock variant="rows" count={6} label="Loading compliance audit trail…" />
      ) : isError ? (
        <div
          role="alert"
          className="rounded-xl border p-4 text-sm"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          {error instanceof Error ? error.message : 'Unable to load audit logs.'}
        </div>
      ) : logs.length === 0 ? (
        <div
          className="rounded-xl border border-dashed p-8 text-center text-sm"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-muted)',
          }}
        >
          No audit log entries match the active filters.
        </div>
      ) : (
        <div
          className="overflow-x-auto rounded-xl border"
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr
                className="border-b text-[11px] uppercase tracking-wide"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-muted)',
                }}
              >
                <th className="px-3.5 py-2.5 font-semibold">Timestamp (PHT)</th>
                <th className="px-3.5 py-2.5 font-semibold">Action</th>
                <th className="px-3.5 py-2.5 font-semibold">Actor</th>
                <th className="px-3.5 py-2.5 font-semibold">Resource</th>
                <th className="px-3.5 py-2.5 font-semibold">IP Address</th>
                <th className="px-3.5 py-2.5 font-semibold">Metadata</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--hc-outline)' }}>
              {logs.map((log) => {
                const isExpanded = expandedRowId === log.id
                const metaKeys = Object.keys(log.metadata_json ?? {})
                return (
                  <tr key={log.id} className="align-top">
                    <td
                      className="whitespace-nowrap px-3.5 py-2.5 hc-font-mono tabular-nums"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      {formatPhtDateTime(log.created_at)}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span
                        className="inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold"
                        style={{
                          backgroundColor: 'var(--hc-surface-low)',
                          color: 'var(--hc-on-surface)',
                          border: '1px solid var(--hc-outline)',
                        }}
                      >
                        {formatAuditActionLabel(log.action)}
                      </span>
                      <div
                        className="mt-0.5 hc-font-mono text-[10px]"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        {log.action}
                      </div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                        {log.actor_name}
                      </div>
                      {log.actor_email && (
                        <div className="text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                          {log.actor_email}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="font-medium" style={{ color: 'var(--hc-on-surface)' }}>
                        {log.auditable_type_short}
                      </div>
                      {log.auditable_id && (
                        <div
                          className="hc-font-mono text-[10px]"
                          style={{ color: 'var(--hc-on-muted)' }}
                          title={log.auditable_id}
                        >
                          {log.auditable_id.slice(0, 8)}…
                        </div>
                      )}
                    </td>
                    <td
                      className="whitespace-nowrap px-3.5 py-2.5 hc-font-mono"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      {log.ip_address ?? '—'}
                    </td>
                    <td className="px-3.5 py-2.5">
                      {metaKeys.length === 0 ? (
                        <span style={{ color: 'var(--hc-on-muted)' }}>—</span>
                      ) : (
                        <div className="space-y-1">
                          <button
                            type="button"
                            onClick={() => setExpandedRowId(isExpanded ? null : log.id)}
                            className="text-[11px] font-semibold underline cursor-pointer"
                            style={{ color: 'var(--hc-primary)' }}
                          >
                            {isExpanded ? 'Hide JSON' : `${metaKeys.length} field(s)`}
                          </button>
                          {isExpanded && (
                            <pre
                              className="max-w-xs overflow-x-auto rounded-lg border p-2 text-[10px] hc-font-mono"
                              style={{
                                backgroundColor: 'var(--hc-surface-low)',
                                borderColor: 'var(--hc-outline)',
                                color: 'var(--hc-on-surface)',
                              }}
                            >
                              {JSON.stringify(log.metadata_json, null, 2)}
                            </pre>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination Footer */}
      {pagination && pagination.last_page > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="hc-font-mono tabular-nums" style={{ color: 'var(--hc-on-muted)' }}>
            Page {pagination.current_page} of {pagination.last_page} ({pagination.total} events)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={pagination.current_page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" />
              Previous
            </button>
            <button
              type="button"
              disabled={pagination.current_page >= pagination.last_page}
              onClick={() => setPage((p) => p + 1)}
              className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
            >
              Next
              <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
