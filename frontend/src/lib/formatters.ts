/**
 * Shared Philippine currency, Asia/Manila (PHT) date/time, and privacy masking formatters.
 */

const PHT_TIMEZONE = 'Asia/Manila'

export function formatPhpCentavos(centavos: number): string {
  const safe = Number.isFinite(centavos) ? centavos : 0
  const isNegative = safe < 0
  const abs = Math.abs(Math.round(safe))
  const pesos = Math.floor(abs / 100)
  const remainder = abs % 100
  const formattedPesos = pesos.toLocaleString('en-PH')
  const formattedCents = String(remainder).padStart(2, '0')
  return `${isNegative ? '-' : ''}₱${formattedPesos}.${formattedCents}`
}

function toValidDate(input: string | Date | null | undefined): Date | null {
  if (!input) return null
  const date = input instanceof Date ? input : new Date(input)
  return Number.isNaN(date.getTime()) ? null : date
}

export function formatPhtDate(input: string | Date | null | undefined): string {
  const date = toValidDate(input)
  if (!date) return '—'
  return date.toLocaleDateString('en-PH', {
    timeZone: PHT_TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  })
}

export function formatPhtTime(input: string | Date | null | undefined): string {
  const date = toValidDate(input)
  if (!date) return '—'
  return date.toLocaleTimeString('en-PH', {
    timeZone: PHT_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })
}

export function formatPhtDateTime(input: string | Date | null | undefined): string {
  const date = toValidDate(input)
  if (!date) return '—'
  return `${date.toLocaleString('en-PH', {
    timeZone: PHT_TIMEZONE,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  })} PHT`
}

export function formatPhtTimeRange(
  startIso: string | null | undefined,
  endIso?: string | null,
): string {
  const start = toValidDate(startIso)
  if (!start) return 'TBD'
  const startText = formatPhtTime(start)
  const end = toValidDate(endIso)
  if (!end) return startText
  return `${startText} – ${formatPhtTime(end)}`
}

/**
 * Mask a Philippine mobile number for privacy-conscious display (e.g. `+639171234567` -> `+63 917 ••• 4567`).
 */
export function maskPhoneNumber(phone: string | null | undefined): string {
  if (!phone) return '—'
  const trimmed = phone.trim()
  if (!trimmed) return '—'

  const phE164 = trimmed.match(/^\+63(9\d{2})\d{3}(\d{4})$/)
  if (phE164) {
    return `+63 ${phE164[1]} ••• ${phE164[2]}`
  }

  const phLocal = trimmed.match(/^0(9\d{2})\d{3}(\d{4})$/)
  if (phLocal) {
    return `0${phLocal[1]} ••• ${phLocal[2]}`
  }

  if (trimmed.length <= 4) {
    return '••••'
  }
  return `${trimmed.slice(0, 3)}•••${trimmed.slice(-4)}`
}

export function formatAuditActionLabel(action: string): string {
  return action
    .replace(/\./g, ' · ')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase())
}
