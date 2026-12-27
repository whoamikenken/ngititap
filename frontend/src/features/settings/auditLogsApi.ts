import { ApiRequestError, apiRequest, notifyUnauthorizedIfNeeded } from '../../lib/api'

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '')

export interface AuditLogRecord {
  id: string
  clinic_id: string
  actor_user_id: string | null
  actor_name: string
  actor_email: string | null
  action: string
  auditable_type: string
  auditable_type_short: string
  auditable_id: string | null
  metadata_json: Record<string, unknown>
  ip_address: string | null
  created_at: string | null
}

export interface AuditLogListFilters {
  action?: string
  actor_user_id?: string
  auditable_type?: string
  auditable_id?: string
  from?: string
  to?: string
  q?: string
  page?: number
  per_page?: number
}

export interface AuditLogListResponse {
  data: AuditLogRecord[]
  meta: {
    pagination: {
      current_page: number
      per_page: number
      total: number
      last_page: number
    }
    filters: Record<string, string>
    scope: 'clinic' | 'patient_timeline'
    distinct_actions?: string[]
  }
}

function buildAuditLogsQueryString(filters: AuditLogListFilters): string {
  const qs = new URLSearchParams()
  if (filters.action && filters.action.trim()) qs.set('action', filters.action.trim())
  if (filters.actor_user_id && filters.actor_user_id.trim()) {
    qs.set('actor_user_id', filters.actor_user_id.trim())
  }
  if (filters.auditable_type && filters.auditable_type.trim()) {
    qs.set('auditable_type', filters.auditable_type.trim())
  }
  if (filters.auditable_id && filters.auditable_id.trim()) {
    qs.set('auditable_id', filters.auditable_id.trim())
  }
  if (filters.from && filters.from.trim()) qs.set('from', filters.from.trim())
  if (filters.to && filters.to.trim()) qs.set('to', filters.to.trim())
  if (filters.q && filters.q.trim()) qs.set('q', filters.q.trim())
  if (filters.page && filters.page > 1) qs.set('page', String(filters.page))
  if (filters.per_page) qs.set('per_page', String(filters.per_page))
  return qs.toString()
}

export function fetchAuditLogs(
  token: string,
  clinicSlug: string,
  filters: AuditLogListFilters = {},
): Promise<AuditLogListResponse> {
  const query = buildAuditLogsQueryString(filters)
  const suffix = query ? `?${query}` : ''
  return apiRequest<AuditLogListResponse>(`/api/v1/audit-logs${suffix}`, {
    token,
    clinicSlug,
  })
}

export async function downloadAuditLogsCsv(
  token: string,
  clinicSlug: string,
  filters: Omit<AuditLogListFilters, 'page' | 'per_page'> = {},
): Promise<{ filename: string }> {
  const query = buildAuditLogsQueryString(filters)
  const suffix = query ? `?${query}` : ''
  const path = `/api/v1/audit-logs/export${suffix}`

  const response = await fetch(`${API_BASE}${path}`, {
    method: 'GET',
    headers: {
      Accept: 'text/csv, application/json',
      Authorization: `Bearer ${token}`,
      'X-Clinic-Slug': clinicSlug,
    },
    cache: 'no-store',
  })

  if (!response.ok) {
    notifyUnauthorizedIfNeeded(response.status, Boolean(token), path)
    const errPayload = (await response.json().catch(() => ({}))) as {
      message?: string
      errors?: Record<string, string[]>
    }
    throw new ApiRequestError(
      errPayload.message ?? `Failed to export audit logs (${response.status})`,
      response.status,
      errPayload.errors ?? {},
    )
  }

  const disposition = response.headers.get('Content-Disposition') ?? ''
  const filenameMatch = disposition.match(/filename="?([^"]+)"?/)
  const filename = filenameMatch?.[1] ?? `audit-logs-${clinicSlug}.csv`

  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  try {
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    URL.revokeObjectURL(objectUrl)
  }

  return { filename }
}
