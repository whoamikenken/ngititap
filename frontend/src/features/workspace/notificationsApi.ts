import { apiRequest } from '../../lib/api'

export type InAppNotificationCategory =
  | 'appointment'
  | 'care_rx'
  | 'consent'
  | 'queue'
  | 'system'

export interface InAppNotificationRecord {
  id: string
  clinic_id: string
  user_id: string
  title: string
  body: string
  category: InAppNotificationCategory | string
  action_url?: string | null
  read_at: string | null
  created_at: string | null
  updated_at?: string | null
}

export interface NotificationsListResponse {
  data: InAppNotificationRecord[]
  unread_count?: number
  meta?: {
    total?: number
    unread_count?: number
  }
}

export interface MarkNotificationReadResponse {
  message?: string
  notification?: InAppNotificationRecord
  unread_count?: number
}

export interface MarkAllNotificationsReadResponse {
  message?: string
  marked_count?: number
  unread_count?: number
}

export function notificationsQueryKey(clinicSlug: string) {
  return ['clinic', clinicSlug, 'notifications'] as const
}

export function fetchNotifications(
  token: string,
  clinicSlug: string,
): Promise<NotificationsListResponse> {
  return apiRequest<NotificationsListResponse>('/api/v1/notifications', {
    token,
    clinicSlug,
  })
}

export function markNotificationRead(
  token: string,
  clinicSlug: string,
  notificationId: string,
): Promise<MarkNotificationReadResponse> {
  return apiRequest<MarkNotificationReadResponse>(
    `/api/v1/notifications/${encodeURIComponent(notificationId)}/read`,
    {
      method: 'POST',
      token,
      clinicSlug,
    },
  )
}

export function markAllNotificationsRead(
  token: string,
  clinicSlug: string,
): Promise<MarkAllNotificationsReadResponse> {
  return apiRequest<MarkAllNotificationsReadResponse>('/api/v1/notifications/read-all', {
    method: 'POST',
    token,
    clinicSlug,
  })
}
