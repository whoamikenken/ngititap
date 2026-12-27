import Dexie, { type EntityTable } from 'dexie'
import type {
  AppointmentRecord,
  OdontogramEntryRecord,
  OdontogramSurface,
  PatientRecord,
} from '../types/api'

export type OutboxHttpMethod = 'POST' | 'PATCH' | 'PUT' | 'DELETE'

export interface OutboxMutation {
  id?: number
  type: string
  idempotencyKey?: string
  method?: OutboxHttpMethod
  path?: string
  body?: Record<string, unknown>
  payload: Record<string, unknown>
  createdAt: string
  status: 'pending' | 'syncing' | 'failed'
  attempts?: number
  nextRetryAt?: string | null
  lastError?: string | null
}

export interface OfflineMetaRecord {
  key: string
  value: string
  updatedAt: string
}

export interface LocalIdMapRecord {
  localId: string
  serverId: string
  entityType: 'patient' | 'appointment'
  createdAt: string
}

export interface CachedPatientRow {
  id: string
  lastName: string
  phone: string
  updatedAt: string
  pendingSync?: boolean
  outboxId?: number
  record: PatientRecord
}

export interface CachedAppointmentRow {
  id: string
  scheduledStart: string
  status: string
  visitType: string
  updatedAt: string
  pendingSync?: boolean
  outboxId?: number
  record: AppointmentRecord
}

export interface CachedOdontogramRow {
  id: string
  patientId: string
  toothFdi: number
  surface: OdontogramSurface
  recordedAt: string
  pendingSync?: boolean
  outboxId?: number
  record: OdontogramEntryRecord
}

/**
 * Strict per-tenant Dexie IndexedDB database (`ngititap_${clinicId}`).
 * Prevents cross-tenant clinical cache or offline outbox bleed on shared clinic tablets.
 */
export class NgitiTapClinicDb extends Dexie {
  outbox!: EntityTable<OutboxMutation, 'id'>
  clinicMeta!: EntityTable<OfflineMetaRecord, 'key'>
  patientsCache!: EntityTable<CachedPatientRow, 'id'>
  appointmentsCache!: EntityTable<CachedAppointmentRow, 'id'>
  odontogramCache!: EntityTable<CachedOdontogramRow, 'id'>
  localIdMap!: EntityTable<LocalIdMapRecord, 'localId'>

  constructor(clinicId: string) {
    super(`ngititap_${clinicId}`)
    this.version(1).stores({
      outbox: '++id, type, status, createdAt',
      clinicMeta: '&key, updatedAt',
    })
    this.version(2).stores({
      outbox: '++id, type, status, createdAt',
      clinicMeta: '&key, updatedAt',
      patientsCache: '&id, lastName, phone, updatedAt',
    })
    this.version(3).stores({
      outbox: '++id, type, status, createdAt',
      clinicMeta: '&key, updatedAt',
      patientsCache: '&id, lastName, phone, updatedAt',
      appointmentsCache: '&id, scheduledStart, status, visitType, updatedAt',
    })
    this.version(4).stores({
      outbox: '++id, type, status, createdAt',
      clinicMeta: '&key, updatedAt',
      patientsCache: '&id, lastName, phone, updatedAt',
      appointmentsCache: '&id, scheduledStart, status, visitType, updatedAt',
      odontogramCache: '&id, patientId, [patientId+toothFdi], recordedAt',
    })
    this.version(5).stores({
      outbox: '++id, type, status, idempotencyKey, nextRetryAt, createdAt',
      clinicMeta: '&key, updatedAt',
      patientsCache: '&id, lastName, phone, updatedAt',
      appointmentsCache: '&id, scheduledStart, status, visitType, updatedAt',
      odontogramCache: '&id, patientId, [patientId+toothFdi], recordedAt',
    })
    this.version(6).stores({
      outbox: '++id, type, status, idempotencyKey, nextRetryAt, createdAt',
      clinicMeta: '&key, updatedAt',
      patientsCache: '&id, lastName, phone, updatedAt',
      appointmentsCache: '&id, scheduledStart, status, visitType, updatedAt',
      odontogramCache: '&id, patientId, [patientId+toothFdi], recordedAt',
      localIdMap: '&localId, serverId, createdAt',
    })
  }
}

const openDbs = new Map<string, NgitiTapClinicDb>()

export function getClinicDb(clinicId: string): NgitiTapClinicDb {
  const existing = openDbs.get(clinicId)
  if (existing) {
    return existing
  }

  const db = new NgitiTapClinicDb(clinicId)
  openDbs.set(clinicId, db)
  return db
}

export function closeAllClinicDbs(): void {
  for (const db of openDbs.values()) {
    db.close()
  }
  openDbs.clear()
}
