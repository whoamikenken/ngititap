import type { QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '../api'
import type {
  CachedAppointmentRow,
  CachedOdontogramRow,
  CachedPatientRow,
  LocalIdMapRecord,
  OfflineMetaRecord,
  OutboxMutation,
} from '../dexie'

// Realistic in-memory per-tenant Dexie table harness (no external IndexedDB polyfill required)
function createInMemoryClinicDb() {
  let nextOutboxId = 1
  const outboxRows = new Map<number, OutboxMutation>()
  const metaRows = new Map<string, OfflineMetaRecord>()
  const patientRows = new Map<string, CachedPatientRow>()
  const appointmentRows = new Map<string, CachedAppointmentRow>()
  const odontogramRows = new Map<string, CachedOdontogramRow>()
  const localIdMapRows = new Map<string, LocalIdMapRecord>()

  return {
    outbox: {
      add: vi.fn(async (row: OutboxMutation) => {
        const id = nextOutboxId++
        outboxRows.set(id, { ...row, id })
        return id
      }),
      get: vi.fn(async (id: number) => {
        const row = outboxRows.get(id)
        return row ? { ...row } : undefined
      }),
      update: vi.fn(async (id: number, patch: Partial<OutboxMutation>) => {
        const existing = outboxRows.get(id)
        if (!existing) return 0
        outboxRows.set(id, { ...existing, ...patch })
        return 1
      }),
      delete: vi.fn(async (id: number) => {
        outboxRows.delete(id)
      }),
      toArray: vi.fn(async () => Array.from(outboxRows.values()).map((r) => ({ ...r }))),
      orderBy: vi.fn(() => ({
        toArray: async () =>
          Array.from(outboxRows.values())
            .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || (a.id ?? 0) - (b.id ?? 0))
            .map((r) => ({ ...r })),
      })),
    },
    clinicMeta: {
      get: vi.fn(async (key: string) => metaRows.get(key)),
      put: vi.fn(async (row: OfflineMetaRecord) => {
        metaRows.set(row.key, row)
        return row.key
      }),
    },
    patientsCache: {
      get: vi.fn(async (id: string) => patientRows.get(id)),
      put: vi.fn(async (row: CachedPatientRow) => {
        patientRows.set(row.id, row)
        return row.id
      }),
      delete: vi.fn(async (id: string) => {
        patientRows.delete(id)
      }),
      toArray: vi.fn(async () => Array.from(patientRows.values())),
    },
    appointmentsCache: {
      get: vi.fn(async (id: string) => appointmentRows.get(id)),
      put: vi.fn(async (row: CachedAppointmentRow) => {
        appointmentRows.set(row.id, row)
        return row.id
      }),
      delete: vi.fn(async (id: string) => {
        appointmentRows.delete(id)
      }),
      toArray: vi.fn(async () => Array.from(appointmentRows.values())),
    },
    odontogramCache: {
      get: vi.fn(async (id: string) => odontogramRows.get(id)),
      put: vi.fn(async (row: CachedOdontogramRow) => {
        odontogramRows.set(row.id, row)
        return row.id
      }),
      delete: vi.fn(async (id: string) => {
        odontogramRows.delete(id)
      }),
      toArray: vi.fn(async () => Array.from(odontogramRows.values())),
    },
    localIdMap: {
      get: vi.fn(async (localId: string) => localIdMapRows.get(localId)),
      put: vi.fn(async (row: LocalIdMapRecord) => {
        localIdMapRows.set(row.localId, row)
        return row.localId
      }),
      toArray: vi.fn(async () => Array.from(localIdMapRows.values())),
    },
  }
}

const dbs = new Map<string, ReturnType<typeof createInMemoryClinicDb>>()

vi.mock('../dexie', () => ({
  getClinicDb: vi.fn((clinicId: string) => {
    let db = dbs.get(clinicId)
    if (!db) {
      db = createInMemoryClinicDb()
      dbs.set(clinicId, db)
    }
    return db
  }),
}))

const apiRequestMock = vi.fn()

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>()
  return {
    ...actual,
    apiRequest: (...args: unknown[]) => apiRequestMock(...args),
  }
})

import {
  discardOutboxItem,
  enqueueAppointmentCreate,
  enqueueAppointmentStatusTransition,
  enqueueOdontogramEntry,
  enqueueWalkInPatient,
  flushOutbox,
  getOutboxItems,
  retryOutboxItem,
} from '../sync'

describe('Offline Sync — localIdMap FK chaining & conflict helpers', () => {
  const clinicId = '11111111-1111-4111-8111-111111111111'
  const clinicSlug = 'smilecare'
  const token = 'test-sanctum-token'

  beforeEach(() => {
    dbs.clear()
    apiRequestMock.mockReset()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true)
  })

  it('chains offline walk-in patient -> appointment -> status transition & odontogram via localIdMap', async () => {
    const serverPatientUuid = 'aaaa1111-2222-4333-8444-555566667777'
    const serverApptUuid = 'bbbb1111-2222-4333-8444-555566667777'

    // 1. Create walk-in patient offline
    const walkIn = await enqueueWalkInPatient(clinicId, {
      first_name: 'Juan',
      last_name: 'Dela Cruz',
      birthdate: '1993-04-12',
      sex: 'male',
      phone: '+639171112233',
      life_threatening_allergies: ['Penicillin'],
    })
    expect(walkIn.localPatientId).toMatch(/^offline-patient-/)

    // 2. Book appointment referencing the offline walk-in placeholder ID
    const appt = await enqueueAppointmentCreate(clinicId, {
      patient_id: walkIn.localPatientId,
      visit_type: 'walk_in',
      scheduled_start: '2026-12-27T09:00:00Z',
      scheduled_end: '2026-12-27T09:30:00Z',
      notes: 'Offline walk-in visit',
    })
    expect(appt.localAppointmentId).toMatch(/^offline-appt-/)

    // 3. Transition status of the offline appointment
    await enqueueAppointmentStatusTransition(clinicId, appt.localAppointmentId, {
      status: 'in_chair',
      chair_label: 'Chair 1',
    })

    // 4. Record an odontogram entry for the offline patient (placeholder ID in path!)
    await enqueueOdontogramEntry(clinicId, {
      patientId: walkIn.localPatientId,
      entry: {
        tooth_fdi: 16,
        surface: 'occlusal',
        condition_code: 'caries',
        notes: 'Occlusal decay',
      },
      currentUserId: 'dentist-1',
      currentUserName: 'Dr. Santos',
      notation: 'fdi',
    })

    apiRequestMock
      .mockResolvedValueOnce({
        message: 'Created',
        patient: { id: serverPatientUuid },
      })
      .mockResolvedValueOnce({
        message: 'Booked',
        appointment: { id: serverApptUuid },
      })
      .mockResolvedValueOnce({
        message: 'Updated',
        appointment: { id: serverApptUuid, status: 'in_chair' },
      })
      .mockResolvedValueOnce({
        message: 'Recorded',
        entry: { id: 'odo-1' },
      })

    const invalidateQueries = vi.fn().mockResolvedValue(undefined)
    const mockQueryClient = { invalidateQueries } as unknown as QueryClient

    const result = await flushOutbox({
      clinicId,
      clinicSlug,
      token,
      queryClient: mockQueryClient,
      ignoreBackoff: true,
    })

    expect(result.syncedCount).toBe(4)
    expect(result.failedCount).toBe(0)
    expect(result.remainingPendingCount).toBe(0)

    // Verify call #1: walk-in patient POST
    expect(apiRequestMock.mock.calls[0]?.[0]).toBe('/api/v1/patients')

    // Verify call #2: appointment POST received the REAL server patient UUID!
    expect(apiRequestMock.mock.calls[1]?.[0]).toBe('/api/v1/appointments')
    expect(apiRequestMock.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      body: expect.objectContaining({
        patient_id: serverPatientUuid,
      }),
    })

    // Verify call #3: appointment status PATCH used the REAL server appointment UUID in path!
    expect(apiRequestMock.mock.calls[2]?.[0]).toBe(
      `/api/v1/appointments/${serverApptUuid}/status`,
    )

    // Verify call #4: odontogram POST used the REAL server patient UUID in path!
    expect(apiRequestMock.mock.calls[3]?.[0]).toBe(
      `/api/v1/patients/${serverPatientUuid}/odontogram`,
    )

    // Verify localIdMap persisted both mappings
    const db = dbs.get(clinicId)!
    expect(await db.localIdMap.get(walkIn.localPatientId)).toMatchObject({
      localId: walkIn.localPatientId,
      serverId: serverPatientUuid,
      entityType: 'patient',
    })
    expect(await db.localIdMap.get(appt.localAppointmentId)).toMatchObject({
      localId: appt.localAppointmentId,
      serverId: serverApptUuid,
      entityType: 'appointment',
    })

    // Verify overview, patients, appointments, and resolved odontogram queries were invalidated
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['clinic', clinicSlug, 'overview'],
    })
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['clinic', clinicSlug, 'patients'],
    })
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['clinic', clinicSlug, 'appointments'],
    })
    expect(invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['clinic', clinicSlug, 'odontogram', serverPatientUuid],
    })
  })

  it('marks dependent child mutations as failed when parent offline walk-in fails with 422, and supports retry/discard helpers', async () => {
    const walkIn = await enqueueWalkInPatient(clinicId, {
      first_name: 'Maria',
      last_name: 'Clara',
      birthdate: '1995-02-02',
      sex: 'female',
      phone: '+639171230000',
    })

    const appt = await enqueueAppointmentCreate(clinicId, {
      patient_id: walkIn.localPatientId,
      visit_type: 'appointment',
      scheduled_start: '2026-12-28T09:00:00Z',
      scheduled_end: '2026-12-28T09:30:00Z',
    })

    apiRequestMock.mockRejectedValueOnce(new ApiRequestError('Patient cap reached.', 422))

    const flushResult = await flushOutbox({
      clinicId,
      clinicSlug,
      token,
      ignoreBackoff: true,
    })

    expect(flushResult.syncedCount).toBe(0)
    expect(flushResult.failedCount).toBe(2)
    // Only the parent walk-in hit the network; dependent appointment did NOT send placeholder UUID
    expect(apiRequestMock).toHaveBeenCalledTimes(1)

    const items = await getOutboxItems(clinicId)
    expect(items).toHaveLength(2)
    expect(items[0].status).toBe('failed')
    expect(items[1].status).toBe('failed')
    expect(items[1].lastError).toContain(walkIn.localPatientId)

    // Discard the dependent appointment and verify optimistic appointment cache is rolled back
    await discardOutboxItem(clinicId, appt.outboxId)
    const afterDiscard = await getOutboxItems(clinicId)
    expect(afterDiscard).toHaveLength(1)
    expect(await dbs.get(clinicId)!.appointmentsCache.get(appt.localAppointmentId)).toBeUndefined()

    // Retry the walk-in item now that server succeeds
    apiRequestMock.mockResolvedValueOnce({
      message: 'Created',
      patient: { id: 'cccc1111-2222-4333-8444-555566667777' },
    })

    const retryResult = await retryOutboxItem(clinicId, walkIn.outboxId, {
      clinicSlug,
      token,
    })
    expect(retryResult?.syncedCount).toBe(1)
    expect(await getOutboxItems(clinicId)).toHaveLength(0)
  })
})
