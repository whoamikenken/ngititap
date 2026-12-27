import { useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  CheckCircle2,
  CloudUpload,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import type { OutboxMutation } from '../../lib/dexie'
import { formatPhtDateTime } from '../../lib/formatters'
import {
  discardOutboxItem,
  flushOutbox,
  getOutboxItems,
  retryOutboxItem,
  subscribeOutboxChanges,
} from '../../lib/sync'

interface OfflineConflictDrawerProps {
  isOpen: boolean
  onClose: () => void
  clinicId: string
  clinicSlug: string
  token: string
  isOnline: boolean
}

function formatOutboxTypeLabel(type: string): string {
  switch (type) {
    case 'patient.create_walkin':
      return 'Walk-In Patient Creation'
    case 'appointment.create':
      return 'Appointment Booking'
    case 'appointment.transition_status':
      return 'Queue Status Update'
    case 'odontogram.create':
      return 'Odontogram Entry'
    default:
      return type
  }
}

/**
 * Offline Sync & Conflict Resolution Drawer.
 * Allows staff to inspect queued/failed tenant Dexie outbox mutations, retry individual items,
 * or discard & roll back conflicting local optimistic cache rows.
 */
export function OfflineConflictDrawer({
  isOpen,
  onClose,
  clinicId,
  clinicSlug,
  token,
  isOnline,
}: OfflineConflictDrawerProps) {
  const queryClient = useQueryClient()
  const [items, setItems] = useState<OutboxMutation[]>([])
  const [busyId, setBusyId] = useState<number | null>(null)
  const [syncingAll, setSyncingAll] = useState(false)
  const [feedback, setFeedback] = useState<string | null>(null)

  const refreshItems = useCallback(async () => {
    try {
      const next = await getOutboxItems(clinicId)
      setItems(next)
    } catch {
      setItems([])
    }
  }, [clinicId])

  useEffect(() => {
    if (!isOpen) return
    let cancelled = false
    const loadItems = () => {
      getOutboxItems(clinicId)
        .then((next) => {
          if (!cancelled) setItems(next)
        })
        .catch(() => {
          if (!cancelled) setItems([])
        })
    }
    loadItems()
    const unsubscribe = subscribeOutboxChanges(clinicId, loadItems)
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [clinicId, isOpen])

  async function handleRetryItem(id: number) {
    setBusyId(id)
    setFeedback(null)
    try {
      const result = await retryOutboxItem(
        clinicId,
        id,
        isOnline ? { clinicSlug, token, queryClient } : undefined,
      )
      await refreshItems()
      if (result && result.syncedCount > 0) {
        setFeedback(`Synced ${result.syncedCount} queued change(s) to the server.`)
      } else if (!isOnline) {
        setFeedback('Item marked pending. It will sync automatically once back online.')
      }
    } finally {
      setBusyId(null)
    }
  }

  async function handleDiscardItem(id: number) {
    setBusyId(id)
    setFeedback(null)
    try {
      await discardOutboxItem(clinicId, id)
      await refreshItems()
      setFeedback('Discarded queued mutation and rolled back local optimistic cache.')
    } finally {
      setBusyId(null)
    }
  }

  async function handleSyncAll() {
    if (!isOnline) return
    setSyncingAll(true)
    setFeedback(null)
    try {
      const res = await flushOutbox({
        clinicId,
        clinicSlug,
        token,
        queryClient,
        ignoreBackoff: true,
        retryFailed: true,
      })
      await refreshItems()
      setFeedback(
        res.syncedCount > 0
          ? `Synced ${res.syncedCount} change(s).${res.failedCount > 0 ? ` ${res.failedCount} item(s) still require attention.` : ''}`
          : res.lastError ?? 'No pending items were synced.',
      )
    } finally {
      setSyncingAll(false)
    }
  }

  const failedCount = items.filter((item) => item.status === 'failed').length

  return (
    <AccessibleModal
      isOpen={isOpen}
      onClose={onClose}
      titleId="offline-conflict-drawer-title"
      overlayClassName="fixed inset-0 z-50 flex justify-end"
      overlayStyle={{ backgroundColor: 'rgba(23, 19, 15, 0.56)' }}
    >
      <div
        className="flex h-full w-full max-w-lg flex-col border-l shadow-2xl"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-on-surface)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--hc-outline)' }}
        >
          <div>
            <h2
              id="offline-conflict-drawer-title"
              className="text-base font-bold flex items-center gap-2"
            >
              <CloudUpload className="h-4 w-4" style={{ color: 'var(--hc-primary)' }} aria-hidden="true" />
              Offline Sync Queue &amp; Conflicts
            </h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--hc-on-muted)' }}>
              Tenant outbox (<span className="hc-font-mono">ngititap_{clinicId.slice(0, 8)}</span>) ·{' '}
              {items.length} queued{failedCount > 0 ? ` · ${failedCount} failed` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offline sync drawer"
            className="rounded-lg p-1.5 hover:opacity-80"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Actions Bar */}
        <div
          className="flex items-center justify-between gap-2 border-b px-5 py-3"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <span className="text-xs font-medium" style={{ color: 'var(--hc-on-muted)' }}>
            {isOnline ? 'Connected — ready to flush' : 'Offline — mutations remain safely queued'}
          </span>
          <button
            type="button"
            disabled={!isOnline || syncingAll || items.length === 0}
            onClick={() => void handleSyncAll()}
            className="hc-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncingAll ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {syncingAll ? 'Syncing…' : 'Sync All Now'}
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className="mx-5 mt-3 rounded-lg border px-3 py-2 text-xs"
            style={{
              backgroundColor: 'var(--hc-surface-low)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            {feedback}
          </div>
        )}

        {/* Item List */}
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {items.length === 0 ? (
            <div
              className="rounded-xl border border-dashed p-8 text-center space-y-2"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
              }}
            >
              <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600" aria-hidden="true" />
              <p className="text-sm font-semibold">All caught up</p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                No pending or failed offline mutations in this clinic&apos;s local Dexie outbox.
              </p>
            </div>
          ) : (
            items.map((item) => {
              const itemId = item.id ?? 0
              const isFailed = item.status === 'failed'
              const isBusy = busyId === itemId
              return (
                <article
                  key={itemId}
                  className="rounded-xl border p-3.5 space-y-2.5"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: isFailed ? 'var(--hc-error)' : 'var(--hc-outline)',
                  }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold">{formatOutboxTypeLabel(item.type)}</p>
                      <p
                        className="hc-font-mono text-[11px]"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        {item.method ?? 'POST'} {item.path ?? ''}
                      </p>
                    </div>
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase"
                      style={
                        isFailed
                          ? {
                              backgroundColor: 'var(--hc-error-bg)',
                              color: 'var(--hc-on-error-bg)',
                            }
                          : {
                              backgroundColor: 'var(--hc-warning-bg)',
                              color: 'var(--hc-on-warning-bg)',
                            }
                      }
                    >
                      {item.status}
                    </span>
                  </div>

                  <div
                    className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] hc-font-mono"
                    style={{ color: 'var(--hc-on-muted)' }}
                  >
                    <span>Queued {formatPhtDateTime(item.createdAt)}</span>
                    <span>Attempts: {item.attempts ?? 0}</span>
                  </div>

                  {item.lastError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border px-2.5 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-error-bg)',
                        borderColor: 'var(--hc-error)',
                        color: 'var(--hc-on-error-bg)',
                      }}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{item.lastError}</span>
                    </div>
                  )}

                  {item.body && (
                    <details className="text-[11px]">
                      <summary
                        className="cursor-pointer font-semibold select-none"
                        style={{ color: 'var(--hc-on-muted)' }}
                      >
                        Inspect payload
                      </summary>
                      <pre
                        className="mt-1.5 overflow-x-auto rounded-lg border p-2 text-[10px] hc-font-mono"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                        }}
                      >
                        {JSON.stringify(item.body, null, 2)}
                      </pre>
                    </details>
                  )}

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRetryItem(itemId)}
                      className="hc-btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-semibold disabled:opacity-50"
                    >
                      <RefreshCw className="h-3 w-3" aria-hidden="true" />
                      Retry
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleDiscardItem(itemId)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-300 bg-red-50 px-2.5 py-1.5 text-xs font-semibold text-red-800 hover:bg-red-100 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      Discard
                    </button>
                  </div>
                </article>
              )
            })
          )}
        </div>
      </div>
    </AccessibleModal>
  )
}
