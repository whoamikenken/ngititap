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

export type HmoClaimStatus = 'draft' | 'submitted' | 'approved' | 'paid' | 'denied'

export const HMO_CLAIM_STATUSES: { value: HmoClaimStatus; label: string }[] = [
  { value: 'draft', label: 'Draft' },
  { value: 'submitted', label: 'Submitted' },
  { value: 'approved', label: 'Approved' },
  { value: 'paid', label: 'Paid' },
  { value: 'denied', label: 'Denied' },
]

export interface HmoClaimRecord {
  id: string
  clinic_id: string
  patient_id: string
  patient_name: string | null
  invoice_id: string | null
  invoice_number: string | null
  hmo_provider: string
  loa_number: string | null
  claim_amount_centavos: number
  approved_amount_centavos: number
  status: HmoClaimStatus
  submitted_at: string | null
  settled_at: string | null
  notes: string | null
  created_at: string | null
  updated_at: string | null
}

export interface HmoClaimsListResponse {
  data: HmoClaimRecord[]
  meta: {
    total: number
    total_claimed_centavos: number
    total_approved_centavos: number
    pending_count: number
    approved_count: number
    paid_count: number
    denied_count: number
  }
}

export interface CreateHmoClaimPayload {
  patient_id: string
  invoice_id?: string | null
  hmo_provider: string
  loa_number?: string | null
  claim_amount_centavos: number
  approved_amount_centavos?: number
  status?: HmoClaimStatus
  submitted_at?: string | null
  settled_at?: string | null
  notes?: string | null
}

export interface UpdateHmoClaimPayload {
  hmo_provider?: string
  loa_number?: string | null
  claim_amount_centavos?: number
  approved_amount_centavos?: number
  status?: HmoClaimStatus
  submitted_at?: string | null
  settled_at?: string | null
  notes?: string | null
}

export function fetchHmoClaims(
  token: string,
  clinicSlug: string,
  params: { status?: HmoClaimStatus | 'all'; q?: string } = {},
): Promise<HmoClaimsListResponse> {
  const qs = new URLSearchParams()
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.q && params.q.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<HmoClaimsListResponse>(`/api/v1/hmo-claims${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createHmoClaim(
  token: string,
  clinicSlug: string,
  payload: CreateHmoClaimPayload,
): Promise<{ message: string; claim: HmoClaimRecord }> {
  return apiRequest<{ message: string; claim: HmoClaimRecord }>('/api/v1/hmo-claims', {
    method: 'POST',
    body: payload,
    token,
    clinicSlug,
  })
}

export function updateHmoClaim(
  token: string,
  clinicSlug: string,
  claimId: string,
  payload: UpdateHmoClaimPayload,
): Promise<{ message: string; claim: HmoClaimRecord }> {
  return apiRequest<{ message: string; claim: HmoClaimRecord }>(
    `/api/v1/hmo-claims/${encodeURIComponent(claimId)}`,
    {
      method: 'PATCH',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function deleteHmoClaim(
  token: string,
  clinicSlug: string,
  claimId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(`/api/v1/hmo-claims/${encodeURIComponent(claimId)}`, {
    method: 'DELETE',
    token,
    clinicSlug,
  })
}

export interface BirOrSummaryReceipt {
  id: string
  invoice_number: string
  official_receipt_number: string
  official_receipt_issued_at: string | null
  patient_id: string
  patient_name: string | null
  tax_status_snapshot: 'non_vat' | 'vat_registered'
  is_senior_or_pwd: boolean
  senior_pwd_id_number: string | null
  vatable_sales_centavos: number
  vat_exempt_sales_centavos: number
  vat_centavos: number
  discount_centavos: number
  total_centavos: number
  status: string
}

export interface BirOrSummaryResponse {
  period: {
    from: string
    to: string
  }
  clinic: {
    id: string
    name: string
    tax_status: 'non_vat' | 'vat_registered'
  }
  summary: {
    total_or_count: number
    vatable_sales_centavos: number
    vat_exempt_sales_centavos: number
    vat_centavos: number
    non_vat_sales_centavos: number
    sc_pwd_discount_centavos: number
    gross_receipts_centavos: number
  }
  receipts: BirOrSummaryReceipt[]
}

export function fetchBirOrSummary(
  token: string,
  clinicSlug: string,
  from: string,
  to: string,
): Promise<BirOrSummaryResponse> {
  return apiRequest<BirOrSummaryResponse>(
    `/api/v1/reports/bir-or-summary${buildPeriodQuery(from, to)}`,
    { token, clinicSlug },
  )
}

export function buildBirOrSummaryCsv(data: BirOrSummaryResponse): string {
  const lines: string[] = []
  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map(escapeCsvCell).join(','))
  }

  pushRow(['BIR Official Receipt Summary Log'])
  pushRow(['Clinic', data.clinic.name, 'Tax Status', data.clinic.tax_status])
  pushRow(['Period From', data.period.from, 'Period To', data.period.to])
  lines.push('')
  pushRow(['SUMMARY TOTALS'])
  pushRow(['Total ORs', data.summary.total_or_count])
  pushRow(['VATable Sales (PHP)', formatPlainPesos(data.summary.vatable_sales_centavos)])
  pushRow(['12% VAT (PHP)', formatPlainPesos(data.summary.vat_centavos)])
  pushRow(['VAT-Exempt Sales (PHP)', formatPlainPesos(data.summary.vat_exempt_sales_centavos)])
  pushRow(['Non-VAT Sales (PHP)', formatPlainPesos(data.summary.non_vat_sales_centavos)])
  pushRow(['SC/PWD Discounts (PHP)', formatPlainPesos(data.summary.sc_pwd_discount_centavos)])
  pushRow(['Gross Receipts (PHP)', formatPlainPesos(data.summary.gross_receipts_centavos)])
  lines.push('')
  pushRow([
    'OR Number',
    'Invoice Number',
    'Issued At',
    'Patient',
    'Tax Regime',
    'SC/PWD',
    'SC/PWD ID',
    'VATable Sales (PHP)',
    'VAT-Exempt Sales (PHP)',
    '12% VAT (PHP)',
    'Discount (PHP)',
    'Total (PHP)',
    'Status',
  ])
  for (const r of data.receipts) {
    pushRow([
      r.official_receipt_number,
      r.invoice_number,
      r.official_receipt_issued_at ?? '',
      r.patient_name ?? '',
      r.tax_status_snapshot,
      r.is_senior_or_pwd ? 'Yes' : 'No',
      r.senior_pwd_id_number ?? '',
      formatPlainPesos(r.vatable_sales_centavos),
      formatPlainPesos(r.vat_exempt_sales_centavos),
      formatPlainPesos(r.vat_centavos),
      formatPlainPesos(r.discount_centavos),
      formatPlainPesos(r.total_centavos),
      r.status,
    ])
  }

  return lines.join('\n')
}

export type CommissionPayoutStatus = 'draft' | 'finalized' | 'paid'

export interface CommissionPayoutLineRecord {
  id: string
  payment_id: string | null
  invoice_id: string | null
  invoice_item_id: string | null
  description: string
  attributed_amount_centavos: number
  attribution_source: 'explicit_item' | 'explicit_invoice' | 'legacy_appointment'
  paid_at: string | null
}

export interface CommissionPayoutRecord {
  id: string
  clinic_id: string
  dentist_user_id: string
  dentist_name: string | null
  period_start: string
  period_end: string
  commission_rate_bps_snapshot: number
  gross_collections_centavos: number
  lab_fee_deduction_centavos: number
  net_commissionable_centavos: number
  commission_centavos: number
  status: CommissionPayoutStatus
  finalized_at: string | null
  finalized_by_user_id: string | null
  finalized_by_name: string | null
  paid_at: string | null
  payment_reference: string | null
  notes: string | null
  line_count: number
  lines: CommissionPayoutLineRecord[]
  created_at: string | null
  updated_at: string | null
}

export interface CommissionPayoutListResponse {
  data: CommissionPayoutRecord[]
  meta: {
    total: number
    draft_count: number
    finalized_count: number
    paid_count: number
    total_commission_centavos: number
    total_paid_centavos: number
  }
}

export interface CreateCommissionPayoutPayload {
  dentist_user_id: string
  period_start: string
  period_end: string
  deduct_lab_fees?: boolean
  lab_fee_deduction_centavos?: number | null
  notes?: string | null
}

export interface MarkCommissionPayoutPaidPayload {
  paid_at?: string | null
  payment_reference?: string | null
  notes?: string | null
}

export function fetchCommissionPayouts(
  token: string,
  clinicSlug: string,
  params: { dentistUserId?: string; status?: CommissionPayoutStatus | 'all'; mine?: boolean } = {},
): Promise<CommissionPayoutListResponse> {
  const qs = new URLSearchParams()
  if (params.dentistUserId) qs.set('dentist_user_id', params.dentistUserId)
  if (params.status && params.status !== 'all') qs.set('status', params.status)
  if (params.mine) qs.set('mine', '1')
  const suffix = qs.toString() ? `?${qs.toString()}` : ''

  return apiRequest<CommissionPayoutListResponse>(`/api/v1/reports/commission-payouts${suffix}`, {
    token,
    clinicSlug,
  })
}

export function createCommissionPayout(
  token: string,
  clinicSlug: string,
  payload: CreateCommissionPayoutPayload,
): Promise<{ message: string; payout: CommissionPayoutRecord }> {
  return apiRequest<{ message: string; payout: CommissionPayoutRecord }>(
    '/api/v1/reports/commission-payouts',
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function finalizeCommissionPayout(
  token: string,
  clinicSlug: string,
  payoutId: string,
): Promise<{ message: string; payout: CommissionPayoutRecord }> {
  return apiRequest<{ message: string; payout: CommissionPayoutRecord }>(
    `/api/v1/reports/commission-payouts/${encodeURIComponent(payoutId)}/finalize`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function markCommissionPayoutPaid(
  token: string,
  clinicSlug: string,
  payoutId: string,
  payload: MarkCommissionPayoutPaidPayload,
): Promise<{ message: string; payout: CommissionPayoutRecord }> {
  return apiRequest<{ message: string; payout: CommissionPayoutRecord }>(
    `/api/v1/reports/commission-payouts/${encodeURIComponent(payoutId)}/mark-paid`,
    {
      method: 'POST',
      body: payload,
      token,
      clinicSlug,
    },
  )
}

export function deleteCommissionPayout(
  token: string,
  clinicSlug: string,
  payoutId: string,
): Promise<{ message: string }> {
  return apiRequest<{ message: string }>(
    `/api/v1/reports/commission-payouts/${encodeURIComponent(payoutId)}`,
    {
      method: 'DELETE',
      token,
      clinicSlug,
    },
  )
}

export function buildCommissionPayoutCsv(payout: CommissionPayoutRecord): string {
  const lines: string[] = []
  const pushRow = (cells: Array<string | number | null | undefined>) => {
    lines.push(cells.map(escapeCsvCell).join(','))
  }

  pushRow(['NgitiTap Practitioner Commission Payout Statement'])
  pushRow(['Practitioner', payout.dentist_name ?? payout.dentist_user_id])
  pushRow(['Period', `${payout.period_start} to ${payout.period_end}`])
  pushRow(['Status', payout.status.toUpperCase()])
  pushRow(['Locked Rate', formatBpsPercent(payout.commission_rate_bps_snapshot)])
  pushRow(['Gross Collections (PHP)', formatPlainPesos(payout.gross_collections_centavos)])
  pushRow(['Lab Fee Deduction (PHP)', formatPlainPesos(payout.lab_fee_deduction_centavos)])
  pushRow(['Net Commissionable (PHP)', formatPlainPesos(payout.net_commissionable_centavos)])
  pushRow(['Commission Payout (PHP)', formatPlainPesos(payout.commission_centavos)])
  if (payout.payment_reference) {
    pushRow(['Payment Reference', payout.payment_reference])
  }
  lines.push('')
  pushRow(['ATTRIBUTED PAYMENT LINES'])
  pushRow(['Paid At', 'Description', 'Attribution Source', 'Attributed Amount (PHP)'])
  for (const line of payout.lines) {
    pushRow([
      line.paid_at ?? '',
      line.description,
      line.attribution_source,
      formatPlainPesos(line.attributed_amount_centavos),
    ])
  }

  return lines.join('\n')
}
