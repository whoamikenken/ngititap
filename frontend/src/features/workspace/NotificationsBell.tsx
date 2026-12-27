import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Bell, CheckCheck, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useInRouterContext, useNavigate } from 'react-router-dom'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  type InAppNotificationRecord,
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  notificationsQueryKey,
} from './notificationsApi'

export interface NotificationsBellProps {
  token: string
  clinicSlug: string
  className?: string
  align?: 'left' | 'right'
  onNavigate?: (actionUrl: string) => void
}

function RouterNavigateBridge({ onReady }: { onReady: (fn: (to: string) => void) => void }) {
  const navigate = useNavigate()
  useEffect(() => {
    onReady((to: string) => {
      navigate(to)
    })
  }, [navigate, onReady])
  return null
}

function isSafeRelativeActionUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')
}

const CATEGORY_LABELS: Record<string, string> = {
  care_rx: 'RX & CARE',
  appointment: 'APPOINTMENT',
  consent: 'CONSENT',
  queue: 'QUEUE',
  system: 'CLINIC',
}

function formatShortNotificationDate(iso: string | null): string {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return parsed.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
  })
}

export function NotificationsBell({
  token,
  clinicSlug,
  className = '',
  align = 'right',
  onNavigate,
}: NotificationsBellProps) {
  const queryClient = useQueryClient()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const inRouter = useInRouterContext()
  const routerNavigateRef = useRef<((to: string) => void) | null>(null)
  const handleRouterReady = useCallback((fn: (to: string) => void) => {
    routerNavigateRef.current = fn
  }, [])
  const queryKey = notificationsQueryKey(clinicSlug)

  const { data, isLoading, isError } = useQuery({
    queryKey,
    queryFn: () => fetchNotifications(token, clinicSlug),
    enabled: Boolean(token && clinicSlug),
    staleTime: 30_000,
    refetchInterval: () =>
      typeof document !== 'undefined' && document.visibilityState === 'hidden' ? false : 30_000,
    refetchIntervalInBackground: false,
    retry: false,
  })

  const items: InAppNotificationRecord[] = data?.data ?? []
  const unreadCount =
    data?.unread_count ??
    data?.meta?.unread_count ??
    items.filter((item) => item.read_at === null).length

  const markReadMutation = useMutation({
    mutationFn: (notificationId: string) => markNotificationRead(token, clinicSlug, notificationId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })

  const markAllMutation = useMutation({
    mutationFn: () => markAllNotificationsRead(token, clinicSlug),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey })
    },
  })

  useEffect(() => {
    if (!open) return

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    document.addEventListener('mousedown', handleClickOutside)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.removeEventListener('mousedown', handleClickOutside)
    }
  }, [open])

  function handleSelectNotification(item: InAppNotificationRecord) {
    if (item.read_at === null && !markReadMutation.isPending) {
      markReadMutation.mutate(item.id)
    }

    if (isSafeRelativeActionUrl(item.action_url)) {
      setOpen(false)
      if (onNavigate) {
        onNavigate(item.action_url)
      } else if (routerNavigateRef.current) {
        routerNavigateRef.current(item.action_url)
      }
    }
  }

  return (
    <div ref={containerRef} className={`relative shrink-0 ${className}`}>
      {inRouter && <RouterNavigateBridge onReady={handleRouterReady} />}
      <button
        type="button"
        aria-label="Notifications"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-primary)',
        }}
      >
        <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
        {unreadCount > 0 && (
          <span
            data-testid="notifications-unread-badge"
            className="hc-font-mono absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none tabular-nums"
            style={{
              backgroundColor: 'var(--hc-primary)',
              color: 'var(--hc-on-primary)',
            }}
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          role="dialog"
          aria-label="Notifications"
          className={`absolute z-50 mt-2 w-[min(22rem,calc(100vw-2rem))] rounded-2xl border shadow-lg ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
          style={{
            backgroundColor: 'var(--hc-card)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div
            className="flex items-center justify-between gap-2 border-b px-4 py-3"
            style={{ borderColor: 'var(--hc-outline)' }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <h2
                className="text-sm font-bold truncate"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                Your Notifications
              </h2>
              {unreadCount > 0 && (
                <span
                  className="hc-font-mono rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                  style={{
                    backgroundColor: 'var(--hc-primary-container)',
                    color: 'var(--hc-on-primary-container)',
                  }}
                >
                  {unreadCount} unread
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={unreadCount === 0 || markAllMutation.isPending}
                onClick={() => markAllMutation.mutate()}
                className="inline-flex items-center gap-1 text-xs font-bold transition-opacity hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-45"
                style={{ color: 'var(--hc-primary)' }}
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{markAllMutation.isPending ? 'Updating…' : 'Mark all read'}</span>
              </button>
              <button
                type="button"
                aria-label="Close notifications"
                onClick={() => setOpen(false)}
                className="rounded-full p-1 transition-colors hover:opacity-80"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="max-h-80 space-y-2 overflow-y-auto p-3">
            {isLoading ? (
              <SkeletonBlock
                variant="rows"
                count={3}
                itemHeightClassName="min-h-[56px]"
                label="Loading notifications…"
              />
            ) : isError ? (
              <p className="py-4 text-center text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Unable to load notifications right now.
              </p>
            ) : items.length === 0 ? (
              <p className="py-6 text-center text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                You are all caught up. No notifications yet.
              </p>
            ) : (
              items.map((item) => {
                const isUnread = item.read_at === null
                const categoryLabel =
                  CATEGORY_LABELS[item.category] ?? item.category.replaceAll('_', ' ').toUpperCase()
                const dateLabel = formatShortNotificationDate(item.created_at)

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNotification(item)}
                    className="flex w-full flex-col gap-1 rounded-xl border p-3 text-left transition-colors hover:opacity-95"
                    style={{
                      backgroundColor: isUnread ? 'var(--hc-surface-low)' : 'var(--hc-card)',
                      borderColor: isUnread ? 'var(--hc-primary)' : 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span
                        className="hc-font-mono text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: isUnread ? 'var(--hc-primary)' : 'var(--hc-on-muted)' }}
                      >
                        {categoryLabel}
                        {dateLabel ? ` · ${dateLabel}` : ''}
                      </span>
                      {isUnread && (
                        <span
                          aria-label="Unread notification"
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: 'var(--hc-primary)' }}
                        />
                      )}
                    </div>
                    <p
                      className="text-sm font-bold leading-snug"
                      style={{ color: 'var(--hc-on-surface)' }}
                    >
                      {item.title}
                    </p>
                    <p
                      className="text-xs leading-relaxed"
                      style={{ color: 'var(--hc-on-muted)' }}
                    >
                      {item.body}
                    </p>
                    {isSafeRelativeActionUrl(item.action_url) && (
                      <span
                        className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold"
                        style={{ color: 'var(--hc-primary)' }}
                      >
                        Open
                        <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </section>
      )}
    </div>
  )
}
