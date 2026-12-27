import { apiRequest } from '../../lib/api'

export type PaymentMethodKey =
  | 'cash'
  | 'gcash'
  | 'maya'
  | 'bank_transfer'
  | 'card'
  | 'hmo'

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  cash: 'Cash',
  gcash: 'GCash',
  maya: 'Maya',
  bank_transfer: 'Bank Transfer',
  card: 'Credit / Debit Card',
  hmo: 'HMO / Insurance',
}

export interface PaymentMethodBucket {
  amount_centavos: number
  count: number
}

export interface DailyCollectionPoint {
  date: string
  amount_centavos: number
  payment_count: number
}

export interface ReportsSummaryResponse {
  period: {
    from: string
    to: string
  }
  revenue: {
    billed_centavos: number
    collected_centavos: number
    outstanding_centavos: number
    vat_centavos: number
    sc_pwd_discount_centavos: number
    invoice_count: number
    paid_invoice_count: number
    sc_pwd_invoice_count: number
  }
  collections_by_method: Record<string, PaymentMethodBucket>
  appointments: {
    total: number
    completed: number
    cancelled: number
    no_show: number
    walk_in: number
  }
  daily_collections: DailyCollectionPoint[]
}

export interface PractitionerCommissionRow {
  user_id: string
  name: string | null
  role: string
  specialty: string | null
  prc_license_number: string | null
  commission_rate_bps: number
  completed_visits: number
  gross_collections_centavos: number
  commission_centavos: number
}

export interface CommissionsReportResponse {
  period: {
    from: string
    to: string
  }
  data: PractitionerCommissionRow[]
  totals: {
    completed_visits: number
    gross_collections_centavos: number
    commission_centavos: number
    unassigned_collections_centavos: number
  }
}

export interface MyCompletedAppointment {
  id: string
  patient_id: string
  patient_name: string | null
  chair_label: string | null
  scheduled_start: string | null
  scheduled_end: string | null
  visit_type: 'appointment' | 'walk_in'
  notes: string | null
}

export interface MyCommissionsResponse {
  period: {
    from: string
    to: string
  }
  practitioner: PractitionerCommissionRow & {
    chair_assignment: string | null
  }
  completed_appointments: MyCompletedAppointment[]
}

function buildPeriodQuery(from: string, to: string): string {
  const qs = new URLSearchParams()
  if (from) qs.set('from', from)
  if (to) qs.set('to', to)
  const str = qs.toString()
  return str ? `?${str}` : ''
}

export function fetchReportsSummary(
  token: string,
  clinicSlug: string,
  from: string,
  to: string,
): Promise<ReportsSummaryResponse> {
  return apiRequest<ReportsSummaryResponse>(
    `/api/v1/reports/summary${buildPeriodQuery(from, to)}`,
    { token, clinicSlug },
  )
}

export function fetchOwnerCommissions(
  token: string,
  clinicSlug: string,
  from: string,
  to: string,
): Promise<CommissionsReportResponse> {
  return apiRequest<CommissionsReportResponse>(
    `/api/v1/reports/commissions${buildPeriodQuery(from, to)}`,
    { token, clinicSlug },
  )
}

export function fetchMyCommissions(
  token: string,
  clinicSlug: string,
  from: string,
  to: string,
): Promise<MyCommissionsResponse> {
  return apiRequest<MyCommissionsResponse>(
    `/api/v1/reports/my-commissions${buildPeriodQuery(from, to)}`,
    { token, clinicSlug },
  )
}

export function getCurrentMonthRange(referenceDate: Date = new Date()): {
  from: string
  to: string
} {
  const year = referenceDate.getUTCFullYear()
  const month = referenceDate.getUTCMonth()
  const first = new Date(Date.UTC(year, month, 1))
  const last = new Date(Date.UTC(year, month + 1, 0))
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  }
}

export function getPreviousMonthRange(referenceDate: Date = new Date()): {
  from: string
  to: string
} {
  const year = referenceDate.getUTCFullYear()
  const month = referenceDate.getUTCMonth() - 1
  const first = new Date(Date.UTC(year, month, 1))
  const last = new Date(Date.UTC(year, month + 1, 0))
  return {
    from: first.toISOString().slice(0, 10),
    to: last.toISOString().slice(0, 10),
  }
}

export function getYearToDateRange(referenceDate: Date = new Date()): {
  from: string
  to: string
} {
  const year = referenceDate.getUTCFullYear()
  return {
    from: `${year}-01-01`,
    to: referenceDate.toISOString().slice(0, 10),
  }
}

export function formatPhpCentavos(centavos: number): string {
  const isNegative = centavos < 0
  const abs = Math.abs(Math.round(centavos))
  const pesos = Math.floor(abs / 100)
  const remainder = abs % 100
  return `${isNegative ? '-' : ''}₱${pesos.toLocaleString('en-PH')}.${String(remainder).padStart(2, '0')}`
}

export function formatPlainPesos(centavos: number): string {
  const isNegative = centavos < 0
  const abs = Math.abs(Math.round(centavos))
  const pesos = Math.floor(abs / 100)
  const remainder = abs % 100
  return `${isNegative ? '-' : ''}${pesos}.${String(remainder).padStart(2, '0')}`
}

export function formatBpsPercent(bps: number): string {
  const pct = bps / 100
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(2).replace(/0$/, '')}%`
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? '' : String(value)
  if (/[",\n\r]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`
  }
  return raw
}

export function buildReportsCsv(params: {
  clinicName: string
  from: string
  to: string
  summary?: ReportsSummaryResponse
  ownerCommissions?: CommissionsReportResponse
  myCommissions?: MyCommissionsResponse
}): string {
  const lines: string[] = []
  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map(escapeCsvCell).join(','))
  }

  pushRow(['NgitiTap Clinic Financial & Commissions Report'])
  pushRow(['Clinic', params.clinicName])
  pushRow(['Period From', params.from, 'Period To', params.to])
  lines.push('')

  if (params.summary) {
    const { revenue, appointments, collections_by_method } = params.summary
    pushRow(['SECTION: FINANCIAL SUMMARY (PHP)'])
    pushRow(['Metric', 'Amount (PHP)', 'Count'])
    pushRow(['Gross Billed', formatPlainPesos(revenue.billed_centavos), revenue.invoice_count])
    pushRow([
      'Total Collected',
      formatPlainPesos(revenue.collected_centavos),
      revenue.paid_invoice_count,
    ])
    pushRow(['Outstanding AR', formatPlainPesos(revenue.outstanding_centavos), ''])
    pushRow(['BIR 12% VAT', formatPlainPesos(revenue.vat_centavos), ''])
    pushRow([
      'SC/PWD 20% Discounts',
      formatPlainPesos(revenue.sc_pwd_discount_centavos),
      revenue.sc_pwd_invoice_count,
    ])
    lines.push('')

    pushRow(['SECTION: COLLECTIONS BY PAYMENT METHOD'])
    pushRow(['Method', 'Amount (PHP)', 'Payments'])
    for (const [method, bucket] of Object.entries(collections_by_method)) {
      pushRow([
        PAYMENT_METHOD_LABELS[method] ?? method,
        formatPlainPesos(bucket.amount_centavos),
        bucket.count,
      ])
    }
    lines.push('')

    pushRow(['SECTION: APPOINTMENT METRICS'])
    pushRow(['Total', 'Completed', 'Walk-In', 'Cancelled', 'No-Show'])
    pushRow([
      appointments.total,
      appointments.completed,
      appointments.walk_in,
      appointments.cancelled,
      appointments.no_show,
    ])
    lines.push('')
  }

  if (params.ownerCommissions) {
    pushRow(['SECTION: PRACTITIONER COMMISSIONS'])
    pushRow([
      'Practitioner',
      'Role',
      'PRC License #',
      'Completed Visits',
      'Gross Collections (PHP)',
      'Commission Rate',
      'Commission Payout (PHP)',
    ])
    for (const row of params.ownerCommissions.data) {
      pushRow([
        row.name ?? 'Practitioner',
        row.role,
        row.prc_license_number ?? '',
        row.completed_visits,
        formatPlainPesos(row.gross_collections_centavos),
        formatBpsPercent(row.commission_rate_bps),
        formatPlainPesos(row.commission_centavos),
      ])
    }
    pushRow([
      'TOTALS',
      '',
      '',
      params.ownerCommissions.totals.completed_visits,
      formatPlainPesos(params.ownerCommissions.totals.gross_collections_centavos),
      '',
      formatPlainPesos(params.ownerCommissions.totals.commission_centavos),
    ])
    if (params.ownerCommissions.totals.unassigned_collections_centavos > 0) {
      pushRow([
        'Unassigned Collections',
        '',
        '',
        '',
        formatPlainPesos(params.ownerCommissions.totals.unassigned_collections_centavos),
        '',
        '0.00',
      ])
    }
  } else if (params.myCommissions) {
    const p = params.myCommissions.practitioner
    pushRow(['SECTION: PERSONAL COMMISSION STATEMENT'])
    pushRow([
      'Practitioner',
      'PRC License #',
      'Completed Visits',
      'Gross Collections (PHP)',
      'Commission Rate',
      'Commission Payout (PHP)',
    ])
    pushRow([
      p.name ?? 'Practitioner',
      p.prc_license_number ?? '',
      p.completed_visits,
      formatPlainPesos(p.gross_collections_centavos),
      formatBpsPercent(p.commission_rate_bps),
      formatPlainPesos(p.commission_centavos),
    ])
  }

  return lines.join('\n')
}

export function triggerCsvDownload(filename: string, csvContent: string): void {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', filename)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
