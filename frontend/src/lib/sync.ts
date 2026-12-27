import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { formatToothLabel, getToothNotationLabels } from '../features/odontogram/toothNotation'
import type {
  AppointmentRecord,
  CreateAppointmentPayload,
  CreateOdontogramEntryPayload,
  CreateWalkInPatientPayload,
  OdontogramEntryRecord,
  PatientRecord,
  ToothNotationSystem,
  TransitionAppointmentStatusPayload,
} from '../types/api'
import { ApiRequestError, apiRequest } from './api'
import { type OutboxHttpMethod, type OutboxMutation, getClinicDb } from './dexie'
import { clinicQueryKeys } from './queryKeys'

export const BASE_BACKOFF_MS = 2_000
export const MAX_BACKOFF_MS = 60_000
export const MAX_RETRY_ATTEMPTS = 6
export const PERIODIC_SYNC_INTERVAL_MS = 5_000

const LAST_SYNCED_META_KEY = 'outbox_last_synced_at'

const outboxListeners = new Map<string, Set<() => void>>()
const activeFlushes = new Map<string, Promise<FlushOutboxResult>>()

export function calculateBackoffMs(attempt: number): number {
  const exponent = Math.max(0, attempt - 1)
  return Math.min(BASE_BACKOFF_MS * 2 ** exponent, MAX_BACKOFF_MS)
}

export function isOfflineNetworkError(error: unknown): boolean {
  return !(error instanceof ApiRequestError)
}

function isNonRetryableClientError(error: unknown): error is ApiRequestError {
  return (
    error instanceof ApiRequestError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 408 &&
    error.status !== 429
  )
}

export function subscribeOutboxChanges(clinicId: string, listener: () => void): () => void {
  let set = outboxListeners.get(clinicId)
  if (!set) {
    set = new Set()
    outboxListeners.set(clinicId, set)
  }
  set.add(listener)

  return () => {
    const current = outboxListeners.get(clinicId)
    if (!current) return
    current.delete(listener)
    if (current.size === 0) {
      outboxListeners.delete(clinicId)
    }
  }
}

export function notifyOutboxChanged(clinicId: string): void {
  const listeners = outboxListeners.get(clinicId)
  if (!listeners) return
  for (const listener of listeners) {
    listener()
  }
}

export interface EnqueueOutboxInput {
  type: string
  method: OutboxHttpMethod
  path: string
  body: Record<string, unknown>
  payload?: Record<string, unknown>
  idempotencyKey?: string
  createdAt?: string
}

export async function enqueueOutboxMutation(
  clinicId: string,
  input: EnqueueOutboxInput,
): Promise<{ outboxId: number; idempotencyKey: string }> {
  const db = getClinicDb(clinicId)
  const idempotencyKey = input.idempotencyKey ?? crypto.randomUUID()
  const createdAt = input.createdAt ?? new Date().toISOString()

  const addedId = await db.outbox.add({
    type: input.type,
    idempotencyKey,
    method: input.method,
    path: input.path,
    body: input.body,
    payload: input.payload ?? {},
    createdAt,
    status: 'pending',
    attempts: 0,
    nextRetryAt: null,
    lastError: null,
  })

  notifyOutboxChanged(clinicId)

  return {
    outboxId: typeof addedId === 'number' ? addedId : Number(addedId),
    idempotencyKey,
  }
}

export async function enqueueOdontogramEntry(
  clinicId: string,
  params: {
    patientId: string
    entry: CreateOdontogramEntryPayload
    currentUserId: string
    currentUserName: string
    notation: ToothNotationSystem
    idempotencyKey?: string
  },
): Promise<{ outboxId: number; idempotencyKey: string; localEntryId: string }> {
  const db = getClinicDb(clinicId)
  const nowIso = params.entry.recorded_at ?? new Date().toISOString()
  const localEntryId = `offline-${crypto.randomUUID()}`
  const body: CreateOdontogramEntryPayload = {
    ...params.entry,
    recorded_at: nowIso,
  }

  const { outboxId, idempotencyKey } = await enqueueOutboxMutation(clinicId, {
    type: 'odontogram.create',
    method: 'POST',
    path: `/api/v1/patients/${encodeURIComponent(params.patientId)}/odontogram`,
    body: body as unknown as Record<string, unknown>,
    payload: {
      patientId: params.patientId,
      localEntryId,
      entry: body,
    },
    idempotencyKey: params.idempotencyKey,
    createdAt: nowIso,
  })

  const optimisticRecord: OdontogramEntryRecord = {
    id: localEntryId,
    clinic_id: clinicId,
    patient_id: params.patientId,
    recorded_by_user_id: params.currentUserId,
    recorded_by_name: params.currentUserName,
    tooth_fdi: params.entry.tooth_fdi,
    display_tooth: formatToothLabel(params.entry.tooth_fdi, params.notation),
    notation: getToothNotationLabels(params.entry.tooth_fdi),
    surface: params.entry.surface,
    condition_code: params.entry.condition_code,
    notes: params.entry.notes ?? null,
    recorded_at: nowIso,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
    pending_sync: true,
    outbox_id: outboxId,
  }

  await db.odontogramCache.put({
    id: localEntryId,
    patientId: params.patientId,
    toothFdi: params.entry.tooth_fdi,
    surface: params.entry.surface,
    recordedAt: nowIso,
    pendingSync: true,
    outboxId,
    record: optimisticRecord,
  })

  notifyOutboxChanged(clinicId)

  return { outboxId, idempotencyKey, localEntryId }
}

export async function enqueueWalkInPatient(
  clinicId: string,
  payload: CreateWalkInPatientPayload,
  idempotencyKey?: string,
): Promise<{ outboxId: number; idempotencyKey: string; localPatientId: string }> {
  const db = getClinicDb(clinicId)
  const nowIso = new Date().toISOString()
  const localPatientId = `offline-patient-${crypto.randomUUID()}`

  const { outboxId, idempotencyKey: key } = await enqueueOutboxMutation(clinicId, {
    type: 'patient.create_walkin',
    method: 'POST',
    path: '/api/v1/patients',
    body: payload as unknown as Record<string, unknown>,
    payload: {
      localPatientId,
      patient: payload,
    },
    idempotencyKey,
    createdAt: nowIso,
  })

  const optimisticPatient: PatientRecord = {
    id: localPatientId,
    clinic_id: clinicId,
    user_id: null,
    first_name: payload.first_name,
    last_name: payload.last_name,
    birthdate: payload.birthdate,
    sex: payload.sex,
    phone: payload.phone ?? null,
    email: payload.email ?? null,
    guardian_name: payload.guardian_name ?? null,
    life_threatening_allergies: payload.life_threatening_allergies ?? [],
    medical_history_json: payload.medical_history_json ?? {},
    is_walk_in: true,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
    consents: [],
    pending_sync: true,
  }

  await db.patientsCache.put({
    id: localPatientId,
    lastName: payload.last_name,
    phone: payload.phone ?? '',
    updatedAt: nowIso,
    pendingSync: true,
    outboxId,
    record: optimisticPatient,
  })

  notifyOutboxChanged(clinicId)

  return { outboxId, idempotencyKey: key, localPatientId }
}

export async function enqueueAppointmentCreate(
  clinicId: string,
  payload: CreateAppointmentPayload,
  optimisticPatient?: AppointmentRecord['patient'],
  optimisticDentist?: AppointmentRecord['dentist'],
  idempotencyKey?: string,
): Promise<{ outboxId: number; idempotencyKey: string; localAppointmentId: string }> {
  const db = getClinicDb(clinicId)
  const nowIso = new Date().toISOString()
  const localAppointmentId = `offline-appt-${crypto.randomUUID()}`

  const { outboxId, idempotencyKey: key } = await enqueueOutboxMutation(clinicId, {
    type: 'appointment.create',
    method: 'POST',
    path: '/api/v1/appointments',
    body: payload as unknown as Record<string, unknown>,
    payload: {
      localAppointmentId,
      appointment: payload,
    },
    idempotencyKey,
    createdAt: nowIso,
  })

  const optimisticAppointment: AppointmentRecord = {
    id: localAppointmentId,
    clinic_id: clinicId,
    patient_id: payload.patient_id,
    dentist_user_id: payload.dentist_user_id ?? null,
    chair_label: payload.chair_label ?? null,
    scheduled_start: payload.scheduled_start ?? nowIso,
    scheduled_end: payload.scheduled_end ?? new Date(Date.now() + 30 * 60_000).toISOString(),
    status: payload.status ?? (payload.visit_type === 'walk_in' ? 'checked_in' : 'scheduled'),
    visit_type: payload.visit_type ?? 'appointment',
    notes: payload.notes ?? null,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
    patient: optimisticPatient ?? null,
    dentist: optimisticDentist ?? null,
    pending_sync: true,
  }

  await db.appointmentsCache.put({
    id: localAppointmentId,
    scheduledStart: optimisticAppointment.scheduled_start,
    status: optimisticAppointment.status,
    visitType: optimisticAppointment.visit_type,
    updatedAt: nowIso,
    pendingSync: true,
    outboxId,
    record: optimisticAppointment,
  })

  notifyOutboxChanged(clinicId)

  return { outboxId, idempotencyKey: key, localAppointmentId }
}

export async function enqueueAppointmentStatusTransition(
  clinicId: string,
  appointmentId: string,
  payload: TransitionAppointmentStatusPayload,
  idempotencyKey?: string,
): Promise<{ outboxId: number; idempotencyKey: string }> {
  const db = getClinicDb(clinicId)
  const nowIso = new Date().toISOString()

  const { outboxId, idempotencyKey: key } = await enqueueOutboxMutation(clinicId, {
    type: 'appointment.transition_status',
    method: 'PATCH',
    path: `/api/v1/appointments/${encodeURIComponent(appointmentId)}/status`,
    body: payload as unknown as Record<string, unknown>,
    payload: {
      appointmentId,
      transition: payload,
    },
    idempotencyKey,
    createdAt: nowIso,
  })

  // Optimistically update cached appointment status if present in tenant Dexie cache
  const cached = await db.appointmentsCache.get(appointmentId)
  if (cached) {
    const updatedRecord: AppointmentRecord = {
      ...cached.record,
      status: payload.status,
      ...(payload.chair_label !== undefined ? { chair_label: payload.chair_label } : {}),
      ...(payload.dentist_user_id !== undefined
        ? { dentist_user_id: payload.dentist_user_id }
        : {}),
      ...(payload.notes !== undefined ? { notes: payload.notes } : {}),
      updated_at: nowIso,
      pending_sync: true,
    }
    await db.appointmentsCache.put({
      ...cached,
      status: payload.status,
      updatedAt: nowIso,
      pendingSync: true,
      outboxId,
      record: updatedRecord,
    })
  }

  notifyOutboxChanged(clinicId)

  return { outboxId, idempotencyKey: key }
}

export async function removeQueuedOutboxItem(
  clinicId: string,
  outboxId?: number,
  localOdontogramId?: string,
): Promise<void> {
  const db = getClinicDb(clinicId)
  if (localOdontogramId) {
    await db.odontogramCache.delete(localOdontogramId)
  }
  if (outboxId !== undefined) {
    await db.outbox.delete(outboxId)
  }
  notifyOutboxChanged(clinicId)
}

export async function getOutboxItems(clinicId: string): Promise<OutboxMutation[]> {
  const db = getClinicDb(clinicId)
  return db.outbox.orderBy('createdAt').toArray()
}

export async function discardOutboxItem(clinicId: string, id: number): Promise<void> {
  const db = getClinicDb(clinicId)
  const existing = await db.outbox.get(id)

  if (existing) {
    if (existing.type === 'patient.create_walkin') {
      const p = existing.payload as { localPatientId?: string }
      if (p.localPatientId) {
        await db.patientsCache.delete(p.localPatientId)
      }
    } else if (existing.type === 'appointment.create') {
      const p = existing.payload as { localAppointmentId?: string }
      if (p.localAppointmentId) {
        await db.appointmentsCache.delete(p.localAppointmentId)
      }
    } else if (existing.type === 'odontogram.create') {
      const p = existing.payload as { localEntryId?: string }
      if (p.localEntryId) {
        await db.odontogramCache.delete(p.localEntryId)
      }
    } else if (existing.type === 'appointment.transition_status') {
      const p = existing.payload as { appointmentId?: string }
      if (p.appointmentId) {
        const cached = await db.appointmentsCache.get(p.appointmentId)
        if (cached) {
          await db.appointmentsCache.put({
            ...cached,
            pendingSync: false,
            outboxId: undefined,
            record: { ...cached.record, pending_sync: false },
          })
        }
      }
    }
  }

  await db.outbox.delete(id)
  notifyOutboxChanged(clinicId)
}

export async function retryOutboxItem(
  clinicId: string,
  id: number,
  flushOptions?: Omit<FlushOutboxOptions, 'clinicId'>,
): Promise<FlushOutboxResult | null> {
  const db = getClinicDb(clinicId)
  const existing = await db.outbox.get(id)
  if (!existing) {
    return null
  }

  await db.outbox.update(id, {
    status: 'pending',
    attempts: 0,
    nextRetryAt: null,
    lastError: null,
  })
  notifyOutboxChanged(clinicId)

  if (flushOptions) {
    return flushOutbox({
      clinicId,
      ...flushOptions,
      ignoreBackoff: true,
      retryFailed: false,
    })
  }

  return null
}

export interface OutboxSummary {
  pendingCount: number
  failedCount: number
  totalCount: number
  lastSyncedAt: string | null
  lastError: string | null
}

export async function getOutboxSummary(clinicId: string): Promise<OutboxSummary> {
  const db = getClinicDb(clinicId)
  const [items, lastSyncedMeta] = await Promise.all([
    db.outbox.toArray(),
    db.clinicMeta.get(LAST_SYNCED_META_KEY),
  ])

  let pendingCount = 0
  let failedCount = 0
  let lastError: string | null = null

  for (const item of items) {
    if (item.status === 'failed') {
      failedCount += 1
      if (item.lastError) {
        lastError = item.lastError
      }
    } else {
      pendingCount += 1
    }
  }

  return {
    pendingCount,
    failedCount,
    totalCount: pendingCount + failedCount,
    lastSyncedAt: lastSyncedMeta?.value ?? null,
    lastError,
  }
}

interface ResolvedOutboxRequest {
  method: OutboxHttpMethod
  path: string
  body: Record<string, unknown>
}

function resolveOutboxRequest(item: OutboxMutation): ResolvedOutboxRequest | null {
  if (item.method && item.path && item.body) {
    return {
      method: item.method,
      path: item.path,
      body: item.body,
    }
  }

  // Legacy v4 odontogram outbox row upgrade path
  if (item.type === 'odontogram.create') {
    const legacy = item.payload as {
      patientId?: string
      entry?: Record<string, unknown>
    }
    if (legacy.patientId && legacy.entry) {
      return {
        method: 'POST',
        path: `/api/v1/patients/${encodeURIComponent(legacy.patientId)}/odontogram`,
        body: legacy.entry,
      }
    }
  }

  return null
}

const OFFLINE_PLACEHOLDER_PATTERN = /offline-(?:patient|appt)-[0-9a-fA-F-]+/g

function replacePlaceholderIdsInString(value: string, idMap: Map<string, string>): string {
  if (idMap.size === 0 || !value.includes('offline-')) {
    return value
  }
  let next = value
  for (const [localId, serverId] of idMap.entries()) {
    if (next.includes(localId)) {
      next = next.split(localId).join(serverId)
    }
    const encoded = encodeURIComponent(localId)
    if (encoded !== localId && next.includes(encoded)) {
      next = next.split(encoded).join(encodeURIComponent(serverId))
    }
  }
  return next
}

function replacePlaceholderIdsDeep(value: unknown, idMap: Map<string, string>): unknown {
  if (typeof value === 'string') {
    return replacePlaceholderIdsInString(value, idMap)
  }
  if (Array.isArray(value)) {
    return value.map((item) => replacePlaceholderIdsDeep(item, idMap))
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      out[key] = replacePlaceholderIdsDeep(entry, idMap)
    }
    return out
  }
  return value
}

function extractUnresolvedOfflineIds(resolved: ResolvedOutboxRequest): string[] {
  const found = new Set<string>()
  const scan = (val: unknown): void => {
    if (typeof val === 'string') {
      const matches = val.match(OFFLINE_PLACEHOLDER_PATTERN)
      if (matches) {
        for (const m of matches) found.add(m)
      }
      return
    }
    if (Array.isArray(val)) {
      for (const item of val) scan(item)
      return
    }
    if (val !== null && typeof val === 'object') {
      for (const entry of Object.values(val as Record<string, unknown>)) {
        scan(entry)
      }
    }
  }
  scan(resolved.path)
  scan(resolved.body)
  return Array.from(found)
}

function rewriteRequestWithLocalIdMap(
  resolved: ResolvedOutboxRequest,
  idMap: Map<string, string>,
): ResolvedOutboxRequest {
  if (idMap.size === 0) {
    return resolved
  }
  return {
    method: resolved.method,
    path: replacePlaceholderIdsInString(resolved.path, idMap),
    body: replacePlaceholderIdsDeep(resolved.body, idMap) as Record<string, unknown>,
  }
}

export interface FlushOutboxOptions {
  clinicId: string
  clinicSlug: string
  token: string
  queryClient?: QueryClient
  /** Ignore exponential backoff timestamps (e.g. when returning online or manual sync). */
  ignoreBackoff?: boolean
  /** Retry items previously marked `failed` (manual "Sync Now"). */
  retryFailed?: boolean
}

export interface FlushOutboxResult {
  syncedCount: number
  failedCount: number
  remainingPendingCount: number
  lastError: string | null
}

export function flushOutbox(options: FlushOutboxOptions): Promise<FlushOutboxResult> {
  const existing = activeFlushes.get(options.clinicId)
  if (existing) {
    return existing
  }

  const run = runFlushOutbox(options).finally(() => {
    activeFlushes.delete(options.clinicId)
    notifyOutboxChanged(options.clinicId)
  })

  activeFlushes.set(options.clinicId, run)
  return run
}

async function runFlushOutbox(options: FlushOutboxOptions): Promise<FlushOutboxResult> {
  const { clinicId, clinicSlug, token, queryClient, ignoreBackoff = false, retryFailed = false } =
    options

  const db = getClinicDb(clinicId)

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const summary = await getOutboxSummary(clinicId)
    return {
      syncedCount: 0,
      failedCount: summary.failedCount,
      remainingPendingCount: summary.pendingCount,
      lastError: summary.lastError,
    }
  }

  const allItems = await db.outbox.orderBy('createdAt').toArray()
  const nowMs = Date.now()

  const eligible = allItems.filter((item) => {
    if (item.id === undefined) return false
    if (item.status === 'failed') {
      return retryFailed
    }
    // Treat stale `syncing` items (e.g. interrupted tab close) as retryable since no flush is active
    if (ignoreBackoff || !item.nextRetryAt) {
      return true
    }
    return Date.parse(item.nextRetryAt) <= nowMs
  })

  if (eligible.length === 0) {
    const summary = await getOutboxSummary(clinicId)
    return {
      syncedCount: 0,
      failedCount: summary.failedCount,
      remainingPendingCount: summary.pendingCount,
      lastError: summary.lastError,
    }
  }

  let syncedCount = 0
  let lastError: string | null = null
  const touchedOdontogramPatients = new Set<string>()
  let invalidatePatients = false
  let invalidateAppointments = false

  // Load persisted offline localId -> serverId FK map for this tenant
  const localIdRows = await db.localIdMap.toArray()
  const idMap = new Map<string, string>(localIdRows.map((row) => [row.localId, row.serverId]))

  for (const item of eligible) {
    if (item.id === undefined) continue

    const baseResolved = resolveOutboxRequest(item)
    if (!baseResolved) {
      await db.outbox.update(item.id, {
        status: 'failed',
        nextRetryAt: null,
        lastError: `Unsupported or malformed outbox entry (${item.type}).`,
      })
      continue
    }

    const resolved = rewriteRequestWithLocalIdMap(baseResolved, idMap)

    // If a dependent mutation still references an unmapped offline-patient-* / offline-appt-* ID
    // (for example because the parent creation failed), fail cleanly instead of sending a bogus UUID.
    const unresolvedPlaceholders = extractUnresolvedOfflineIds(resolved)
    if (unresolvedPlaceholders.length > 0) {
      const msg = `Waiting on unresolved offline parent record (${unresolvedPlaceholders[0]}). Sync or resolve the parent item first.`
      lastError = msg
      await db.outbox.update(item.id, {
        status: 'failed',
        nextRetryAt: null,
        lastError: msg,
      })
      continue
    }

    // Ensure a stable X-Idempotency-Key and rewritten server UUIDs are persisted before transmitting
    const idempotencyKey = item.idempotencyKey || crypto.randomUUID()
    const baseAttempts = item.status === 'failed' && retryFailed ? 0 : (item.attempts ?? 0)

    await db.outbox.update(item.id, {
      status: 'syncing',
      idempotencyKey,
      method: resolved.method,
      path: resolved.path,
      body: resolved.body,
    })

    try {
      const response = await apiRequest<unknown>(resolved.path, {
        method: resolved.method,
        body: resolved.body,
        token,
        clinicSlug,
        idempotencyKey,
      })

      await db.outbox.delete(item.id)
      syncedCount += 1

      // Clean up optimistic local caches, capture server UUIDs for FK chaining, and track affected queries
      if (item.type === 'odontogram.create') {
        const p = item.payload as { patientId?: string; localEntryId?: string }
        if (p.localEntryId) {
          await db.odontogramCache.delete(p.localEntryId)
        }
        if (p.patientId) {
          touchedOdontogramPatients.add(idMap.get(p.patientId) ?? p.patientId)
        }
      } else if (item.type === 'patient.create_walkin') {
        const p = item.payload as { localPatientId?: string }
        const serverPatientId = (response as { patient?: { id?: string } } | null)?.patient?.id
        if (p.localPatientId && typeof serverPatientId === 'string' && serverPatientId !== '') {
          idMap.set(p.localPatientId, serverPatientId)
          await db.localIdMap.put({
            localId: p.localPatientId,
            serverId: serverPatientId,
            entityType: 'patient',
            createdAt: new Date().toISOString(),
          })
        }
        if (p.localPatientId) {
          await db.patientsCache.delete(p.localPatientId)
        }
        invalidatePatients = true
      } else if (item.type === 'appointment.create') {
        const p = item.payload as { localAppointmentId?: string }
        const serverAppointmentId = (
          response as { appointment?: { id?: string } } | null
        )?.appointment?.id
        if (
          p.localAppointmentId &&
          typeof serverAppointmentId === 'string' &&
          serverAppointmentId !== ''
        ) {
          idMap.set(p.localAppointmentId, serverAppointmentId)
          await db.localIdMap.put({
            localId: p.localAppointmentId,
            serverId: serverAppointmentId,
            entityType: 'appointment',
            createdAt: new Date().toISOString(),
          })
        }
        if (p.localAppointmentId) {
          await db.appointmentsCache.delete(p.localAppointmentId)
        }
        invalidateAppointments = true
      } else if (item.type === 'appointment.transition_status') {
        const p = item.payload as { appointmentId?: string }
        if (p.appointmentId) {
          const mappedId = idMap.get(p.appointmentId) ?? p.appointmentId
          const cached =
            (await db.appointmentsCache.get(mappedId)) ??
            (await db.appointmentsCache.get(p.appointmentId))
          if (cached) {
            await db.appointmentsCache.put({
              ...cached,
              pendingSync: false,
              outboxId: undefined,
              record: { ...cached.record, pending_sync: false },
            })
          }
        }
        invalidateAppointments = true
      }
    } catch (err) {
      const nextAttempts = baseAttempts + 1

      if (isNonRetryableClientError(err)) {
        const msg = `HTTP ${err.status}: ${err.message}`
        lastError = msg
        await db.outbox.update(item.id, {
          status: 'failed',
          attempts: nextAttempts,
          nextRetryAt: null,
          lastError: msg,
        })
        continue
      }

      // Network dropped mid-flush: keep pending without consuming backoff delay
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await db.outbox.update(item.id, {
          status: 'pending',
          nextRetryAt: null,
          lastError: 'Device went offline during sync.',
        })
        lastError = 'Device went offline during sync.'
        break
      }

      const errMessage =
        err instanceof ApiRequestError
          ? `Server error (${err.status}): ${err.message}`
          : err instanceof Error
            ? err.message
            : 'Network error during sync.'
      lastError = errMessage

      if (nextAttempts >= MAX_RETRY_ATTEMPTS) {
        await db.outbox.update(item.id, {
          status: 'failed',
          attempts: nextAttempts,
          nextRetryAt: null,
          lastError: `${errMessage} (max retries reached)`,
        })
      } else {
        const delayMs = calculateBackoffMs(nextAttempts)
        await db.outbox.update(item.id, {
          status: 'pending',
          attempts: nextAttempts,
          nextRetryAt: new Date(Date.now() + delayMs).toISOString(),
          lastError: errMessage,
        })
      }
    }
  }

  if (syncedCount > 0) {
    const syncedAt = new Date().toISOString()
    await db.clinicMeta.put({
      key: LAST_SYNCED_META_KEY,
      value: syncedAt,
      updatedAt: syncedAt,
    })

    if (queryClient) {
      const keys = clinicQueryKeys(clinicSlug)
      const invalidations: Promise<void>[] = [
        queryClient.invalidateQueries({
          queryKey: keys.overview,
        }),
      ]
      for (const patientId of touchedOdontogramPatients) {
        invalidations.push(
          queryClient.invalidateQueries({
            queryKey: keys.odontogram(patientId),
          }),
        )
      }
      if (invalidatePatients) {
        invalidations.push(
          queryClient.invalidateQueries({
            queryKey: keys.patients,
          }),
        )
      }
      if (invalidateAppointments) {
        invalidations.push(
          queryClient.invalidateQueries({
            queryKey: keys.appointments,
          }),
        )
      }
      await Promise.all(invalidations)
    }
  }

  const finalSummary = await getOutboxSummary(clinicId)

  return {
    syncedCount,
    failedCount: finalSummary.failedCount,
    remainingPendingCount: finalSummary.pendingCount,
    lastError: lastError ?? finalSummary.lastError,
  }
}

export interface UseOutboxSyncState {
  pendingCount: number
  failedCount: number
  totalCount: number
  isSyncing: boolean
  lastSyncedAt: string | null
  lastError: string | null
  syncNow: () => Promise<FlushOutboxResult | null>
}

export function useOutboxSync(
  clinicId: string | null,
  clinicSlug: string | null,
  token: string | null,
): UseOutboxSyncState {
  const queryClient = useQueryClient()
  const [summary, setSummary] = useState<OutboxSummary>({
    pendingCount: 0,
    failedCount: 0,
    totalCount: 0,
    lastSyncedAt: null,
    lastError: null,
  })
  const [isSyncing, setIsSyncing] = useState(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const refreshSummary = useCallback(async () => {
    if (!clinicId) {
      if (mountedRef.current) {
        setSummary({
          pendingCount: 0,
          failedCount: 0,
          totalCount: 0,
          lastSyncedAt: null,
          lastError: null,
        })
      }
      return
    }
    try {
      const next = await getOutboxSummary(clinicId)
      if (mountedRef.current) {
        setSummary(next)
      }
    } catch {
      // Ignore IndexedDB quota/privacy mode errors
    }
  }, [clinicId])

  const executeFlush = useCallback(
    async (opts: { ignoreBackoff?: boolean; retryFailed?: boolean } = {}) => {
      if (!clinicId || !clinicSlug || !token) return null
      if (typeof navigator !== 'undefined' && !navigator.onLine) return null

      if (mountedRef.current) {
        setIsSyncing(true)
      }
      try {
        const result = await flushOutbox({
          clinicId,
          clinicSlug,
          token,
          queryClient,
          ignoreBackoff: opts.ignoreBackoff,
          retryFailed: opts.retryFailed,
        })
        await refreshSummary()
        return result
      } finally {
        if (mountedRef.current) {
          setIsSyncing(false)
        }
      }
    },
    [clinicId, clinicSlug, queryClient, refreshSummary, token],
  )

  const syncNow = useCallback(() => {
    return executeFlush({ ignoreBackoff: true, retryFailed: true })
  }, [executeFlush])

  // Subscribe to per-clinic outbox changes & flush on mount if online
  useEffect(() => {
    if (!clinicId) {
      return
    }

    let cancelled = false
    const syncSummary = () => {
      getOutboxSummary(clinicId)
        .then((next) => {
          if (!cancelled && mountedRef.current) {
            setSummary(next)
          }
        })
        .catch(() => {
          // Ignore IndexedDB quota/privacy mode errors
        })
    }

    syncSummary()
    const unsubscribe = subscribeOutboxChanges(clinicId, syncSummary)

    if (clinicSlug && token && (typeof navigator === 'undefined' || navigator.onLine)) {
      flushOutbox({
        clinicId,
        clinicSlug,
        token,
        queryClient,
        ignoreBackoff: false,
        retryFailed: false,
      })
        .then(() => {
          syncSummary()
        })
        .catch(() => {
          // Handled inside flushOutbox
        })
    }

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [clinicId, clinicSlug, queryClient, token])

  // Auto-flush immediately when the browser transitions back online
  useEffect(() => {
    if (!clinicId || !clinicSlug || !token) return

    const onOnline = () => {
      void executeFlush({ ignoreBackoff: true, retryFailed: false })
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [clinicId, clinicSlug, executeFlush, token])

  // Periodic background flush while online and pending items exist (respects exponential backoff)
  useEffect(() => {
    if (!clinicId || !clinicSlug || !token || summary.pendingCount === 0) {
      return
    }

    const timer = window.setInterval(() => {
      if (navigator.onLine) {
        void executeFlush({ ignoreBackoff: false, retryFailed: false })
      }
    }, PERIODIC_SYNC_INTERVAL_MS)

    return () => window.clearInterval(timer)
  }, [clinicId, clinicSlug, executeFlush, summary.pendingCount, token])

  const effectivePending = clinicId ? summary.pendingCount : 0
  const effectiveFailed = clinicId ? summary.failedCount : 0

  return {
    pendingCount: effectivePending,
    failedCount: effectiveFailed,
    totalCount: effectivePending + effectiveFailed,
    isSyncing: clinicId ? isSyncing : false,
    lastSyncedAt: clinicId ? summary.lastSyncedAt : null,
    lastError: clinicId ? summary.lastError : null,
    syncNow,
  }
}
