import Dexie, { type EntityTable } from 'dexie'
import type { AppointmentRecord, PatientRecord } from '../types/api'

export interface OutboxMutation {
  id?: number
  type: string
  payload: Record<string, unknown>
  createdAt: string
  status: 'pending' | 'syncing' | 'failed'
}

export interface OfflineMetaRecord {
  key: string
  value: string
  updatedAt: string
}

export interface CachedPatientRow {
  id: string
  lastName: string
  phone: string
  updatedAt: string
  record: PatientRecord
}

export interface CachedAppointmentRow {
  id: string
  scheduledStart: string
  status: string
  visitType: string
  updatedAt: string
  record: AppointmentRecord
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
