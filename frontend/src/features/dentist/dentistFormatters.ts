import type { AppointmentStatus, TreatmentPlanStatus } from '../../types/api'

const PHP_FORMATTER = new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

/**
 * Formats integer centavos (1 PHP = 100 centavos) into Philippine Peso currency string.
 */
export function formatPhpFromCentavos(centavos: number): string {
  const safe = Number.isFinite(centavos) ? centavos : 0
  return PHP_FORMATTER.format(safe / 100)
}

/**
 * Formats basis points (e.g., 4000 -> "40%", 3550 -> "35.5%").
 */
export function formatBpsPercent(bps: number): string {
  const safe = Number.isFinite(bps) ? bps : 0
  const percent = safe / 100
  return Number.isInteger(percent) ? `${percent}%` : `${percent.toFixed(2).replace(/0$/, '')}%`
}

export function getTodayIsoDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function getCurrentMonthRangeIso(): { from: string; to: string } {
  const now = new Date()
  const year = now.getFullYear()
  const monthIndex = now.getMonth()
  const firstDay = new Date(year, monthIndex, 1)
  const lastDay = new Date(year, monthIndex + 1, 0)

  const formatLocal = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

  return {
    from: formatLocal(firstDay),
    to: formatLocal(lastDay),
  }
}

export function formatTimeRange(startIso: string | null, endIso: string | null): string {
  if (!startIso) return 'Time TBD'
  const start = new Date(startIso)
  if (Number.isNaN(start.getTime())) return startIso

  const timeOpts: Intl.DateTimeFormatOptions = {
    hour: 'numeric',
    minute: '2-digit',
  }
  const startText = start.toLocaleTimeString('en-PH', timeOpts)

  if (!endIso) return startText
  const end = new Date(endIso)
  if (Number.isNaN(end.getTime())) return startText

  return `${startText} – ${end.toLocaleTimeString('en-PH', timeOpts)}`
}

export function formatShortDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

export function formatShortDate(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })
}

export function formatRoleLabel(role: string): string {
  return role
    .split('_')
    .map((part) => (part ? `${part[0].toUpperCase()}${part.slice(1)}` : ''))
    .join(' ')
}

export interface StatusBadgeStyle {
  label: string
  bg: string
  fg: string
}

export function getAppointmentStatusStyle(status: AppointmentStatus): StatusBadgeStyle {
  switch (status) {
    case 'pending_approval':
      return {
        label: 'Pending Approval',
        bg: 'var(--hc-warning-bg)',
        fg: 'var(--hc-on-warning-bg)',
      }
    case 'scheduled':
      return {
        label: 'Scheduled',
        bg: 'var(--hc-secondary-container)',
        fg: 'var(--hc-on-secondary-container)',
      }
    case 'checked_in':
      return {
        label: 'Checked In',
        bg: 'var(--hc-warning-bg)',
        fg: 'var(--hc-on-warning-bg)',
      }
    case 'in_chair':
      return {
        label: 'In Chair',
        bg: 'var(--hc-primary-container)',
        fg: 'var(--hc-on-primary-container)',
      }
    case 'completed':
      return {
        label: 'Completed',
        bg: 'var(--hc-success-bg)',
        fg: 'var(--hc-on-success-bg)',
      }
    case 'cancelled':
      return {
        label: 'Cancelled',
        bg: 'var(--hc-error-bg)',
        fg: 'var(--hc-on-error-bg)',
      }
    case 'no_show':
      return {
        label: 'No Show',
        bg: 'var(--hc-surface-high)',
        fg: 'var(--hc-on-muted)',
      }
  }
}

export function getTreatmentPlanStatusStyle(status: TreatmentPlanStatus): StatusBadgeStyle {
  switch (status) {
    case 'approved':
    case 'completed':
      return {
        label: status.replace('_', ' '),
        bg: 'var(--hc-success-bg)',
        fg: 'var(--hc-on-success-bg)',
      }
    case 'in_progress':
      return {
        label: 'In Progress',
        bg: 'var(--hc-primary-container)',
        fg: 'var(--hc-on-primary-container)',
      }
    case 'proposed':
      return {
        label: 'Proposed',
        bg: 'var(--hc-warning-bg)',
        fg: 'var(--hc-on-warning-bg)',
      }
    case 'cancelled':
      return {
        label: 'Cancelled',
        bg: 'var(--hc-error-bg)',
        fg: 'var(--hc-on-error-bg)',
      }
    case 'draft':
    default:
      return {
        label: 'Draft',
        bg: 'var(--hc-surface-high)',
        fg: 'var(--hc-on-muted)',
      }
  }
}
