import { useQuery } from '@tanstack/react-query'
import {
  ExternalLink,
  FileCheck2,
  FileImage,
  FileText,
  Lock,
  RefreshCw,
  ScanLine,
} from 'lucide-react'
import { useState } from 'react'
import { SkeletonBlock } from '../../../components/SkeletonBlock'
import {
  type PatientSelfFileCategory,
  fetchPatientPortalFiles,
  formatBytes,
  formatDateTimeShort,
} from './types'

interface XraysFilesTabProps {
  token: string
  clinicSlug: string
}

const CATEGORY_OPTIONS: Array<{
  value: PatientSelfFileCategory | 'all'
  label: string
}> = [
  { value: 'all', label: 'All Files' },
  { value: 'xray', label: 'X-Rays' },
  { value: 'intraoral_photo', label: 'Intraoral Photos' },
  { value: 'scanned_chart', label: 'Scanned Charts' },
  { value: 'sealed_consent_pdf', label: 'Sealed Consent PDFs' },
]

function categoryMeta(category: PatientSelfFileCategory) {
  switch (category) {
    case 'xray':
      return {
        label: 'X-Ray',
        icon: ScanLine,
        bg: 'var(--hc-primary-container)',
        color: 'var(--hc-on-primary-container)',
      }
    case 'intraoral_photo':
      return {
        label: 'Intraoral Photo',
        icon: FileImage,
        bg: 'var(--hc-secondary-container)',
        color: 'var(--hc-on-secondary-container)',
      }
    case 'scanned_chart':
      return {
        label: 'Scanned Chart',
        icon: FileText,
        bg: 'var(--hc-tertiary-container)',
        color: 'var(--hc-tertiary)',
      }
    case 'sealed_consent_pdf':
      return {
        label: 'Sealed Consent PDF',
        icon: FileCheck2,
        bg: 'var(--hc-success-bg)',
        color: 'var(--hc-on-success-bg)',
      }
  }
}

export function XraysFilesTab({ token, clinicSlug }: XraysFilesTabProps) {
  const [category, setCategory] = useState<PatientSelfFileCategory | 'all'>('all')

  const filesQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'patient', 'me', 'files', category],
    queryFn: () => fetchPatientPortalFiles(token, clinicSlug, category),
    // Short-lived signed URLs should not stay stale for long
    staleTime: 60_000,
  })

  const files = filesQuery.data?.data ?? []

  return (
    <div className="space-y-5">
      {/* 5-Minute Signed URL Security Notice */}
      <section
        className="flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          border: '1px solid var(--hc-outline)',
        }}
      >
        <div className="flex items-start gap-3 min-w-0">
          <Lock
            className="mt-0.5 h-5 w-5 shrink-0"
            style={{ color: 'var(--hc-primary)' }}
            aria-hidden="true"
          />
          <div className="text-xs sm:text-sm" style={{ color: 'var(--hc-on-muted)' }}>
            <p className="font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
              Private Clinical Media · 5-Minute Signed Links
            </p>
            <p className="mt-0.5">
              For RA 10173 data privacy, secure file links expire in 5 minutes and are never cached
              offline. Refresh links anytime if one expires.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void filesQuery.refetch()}
          disabled={filesQuery.isFetching}
          className="hc-btn-secondary inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold disabled:opacity-60"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${filesQuery.isFetching ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          Refresh Links
        </button>
      </section>

      {/* Category Filter Pills */}
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter files by category">
        {CATEGORY_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            data-active={category === opt.value ? 'true' : 'false'}
            onClick={() => setCategory(opt.value)}
            className="hc-pill-tab rounded-full border px-3.5 py-1.5 text-xs font-semibold"
          >
            {opt.label}
          </button>
        ))}
      </div>

      {filesQuery.isLoading ? (
        <SkeletonBlock
          variant="cards"
          count={2}
          gridClassName="grid-cols-1 gap-4 md:grid-cols-2"
          label="Loading your clinical attachments…"
        />
      ) : filesQuery.isError ? (
        <div
          role="alert"
          className="rounded-2xl p-4 text-sm"
          style={{ backgroundColor: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }}
        >
          {filesQuery.error instanceof Error
            ? filesQuery.error.message
            : 'Unable to load your clinical files.'}
        </div>
      ) : files.length === 0 ? (
        <div className="hc-card p-6 text-sm" style={{ color: 'var(--hc-on-muted)' }}>
          No clinical attachments found in this category yet.
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {files.map((file) => {
            const meta = categoryMeta(file.category)
            const Icon = meta.icon
            const shortDigest = file.sha256_hash ? file.sha256_hash.slice(0, 12) : '—'

            return (
              <article key={file.id} className="hc-card flex flex-col justify-between gap-4 p-5">
                <div className="space-y-3 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                      style={{ backgroundColor: meta.bg, color: meta.color }}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {meta.label}
                    </span>
                    <span className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                      {formatBytes(file.size_bytes)}
                    </span>
                  </div>

                  <div className="min-w-0">
                    <h3
                      className="truncate text-sm font-semibold"
                      title={file.original_filename}
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      {file.original_filename}
                    </h3>
                    <p className="mt-1 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      Uploaded{' '}
                      <span className="hc-font-mono">{formatDateTimeShort(file.created_at)}</span>
                      {file.uploaded_by_name ? ` · ${file.uploaded_by_name}` : ''}
                    </p>
                  </div>

                  {file.notes && (
                    <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                      {file.notes}
                    </p>
                  )}

                  <div
                    className="rounded-lg px-2.5 py-1.5 text-[11px]"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      color: 'var(--hc-on-muted)',
                    }}
                  >
                    SHA-256:{' '}
                    <span className="hc-font-mono font-semibold" style={{ color: 'var(--hc-on-surface)' }}>
                      {shortDigest}
                    </span>
                  </div>
                </div>

                <div>
                  {file.signed_url ? (
                    <a
                      href={file.signed_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="hc-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      Open Secure File (5-min link)
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="hc-btn-secondary inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2 text-xs font-semibold opacity-60"
                    >
                      Secure link unavailable
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
