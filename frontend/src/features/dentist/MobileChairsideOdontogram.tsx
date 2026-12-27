import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CloudOff, Lock, Save } from 'lucide-react'
import { type FormEvent, useMemo, useState } from 'react'
import {
  ApiRequestError,
  createOdontogramEntry,
  fetchPatientOdontogram,
  fetchPatients,
} from '../../lib/api'
import { enqueueOdontogramEntry, isOfflineNetworkError } from '../../lib/sync'
import type {
  ClinicRole,
  CreateOdontogramEntryPayload,
  OdontogramConditionCode,
  OdontogramEntryRecord,
  OdontogramSurface,
  PatientRecord,
  ToothNotationSystem,
} from '../../types/api'
import {
  CONDITION_BY_CODE,
  ODONTOGRAM_CONDITIONS,
  PERMANENT_LOWER_LEFT,
  PERMANENT_LOWER_RIGHT,
  PERMANENT_UPPER_LEFT,
  PERMANENT_UPPER_RIGHT,
  SURFACE_LABELS,
} from '../odontogram/toothNotation'
import { AllergyAlertBanner } from '../patients/AllergyAlertBanner'
import { createDentistPatientClinicalNote } from './dentistApi'

export interface MobileChairsideOdontogramProps {
  token: string
  clinicId: string
  clinicSlug: string
  role: ClinicRole
  currentUserId: string
  currentUserName: string
  defaultToothNotation: ToothNotationSystem
  initialPatientId?: string | null
  onSelectPatient?: (patientId: string) => void
}

type QuadrantId = 1 | 2 | 3 | 4

interface QuadrantDef {
  id: QuadrantId
  pillLabel: string
  title: string
  teeth: readonly number[]
  defaultTooth: number
}

const QUADRANTS: QuadrantDef[] = [
  {
    id: 1,
    pillLabel: 'Q1 (18–11)',
    title: 'Upper Right (Quadrant 1)',
    teeth: PERMANENT_UPPER_RIGHT,
    defaultTooth: 16,
  },
  {
    id: 2,
    pillLabel: 'Q2 (21–28)',
    title: 'Upper Left (Quadrant 2)',
    teeth: PERMANENT_UPPER_LEFT,
    defaultTooth: 26,
  },
  {
    id: 3,
    pillLabel: 'Q3 (31–38)',
    title: 'Lower Left (Quadrant 3)',
    teeth: PERMANENT_LOWER_LEFT,
    defaultTooth: 36,
  },
  {
    id: 4,
    pillLabel: 'Q4 (48–41)',
    title: 'Lower Right (Quadrant 4)',
    teeth: PERMANENT_LOWER_RIGHT,
    defaultTooth: 46,
  },
]

const SURFACE_PILLS: Array<{
  surface: Exclude<OdontogramSurface, 'whole'>
  code: string
  name: string
}> = [
  { surface: 'mesial', code: 'M', name: 'Mesial' },
  { surface: 'occlusal', code: 'O', name: 'Occlusal' },
  { surface: 'distal', code: 'D', name: 'Distal' },
  { surface: 'buccal', code: 'B', name: 'Buccal' },
  { surface: 'lingual', code: 'L', name: 'Lingual' },
]

const TOOTH_POSITION_NAMES: Record<number, string> = {
  1: 'Central Incisor',
  2: 'Lateral Incisor',
  3: 'Canine',
  4: '1st Premolar',
  5: '2nd Premolar',
  6: '1st Molar',
  7: '2nd Molar',
  8: '3rd Molar',
}

const QUADRANT_REGION_NAMES: Record<number, string> = {
  1: 'Upper Right',
  2: 'Upper Left',
  3: 'Lower Left',
  4: 'Lower Right',
}

const CLINICAL_MUTATION_ROLES: ClinicRole[] = ['owner', 'associate_dentist', 'hygienist']

function getToothFullName(toothFdi: number): string {
  const quadrant = Math.floor(toothFdi / 10)
  const position = toothFdi % 10
  const region = QUADRANT_REGION_NAMES[quadrant] ?? 'Arch'
  const posName = TOOTH_POSITION_NAMES[position] ?? `Tooth ${position}`
  return `Tooth #${toothFdi} (${region} ${posName})`
}

function getMobileBadgeLabel(code: OdontogramConditionCode | undefined): string {
  switch (code) {
    case 'caries':
      return 'Caries'
    case 'composite_filling':
    case 'amalgam_filling':
      return 'Restored'
    case 'crown':
      return 'Crown'
    case 'missing':
      return 'Missing'
    case 'root_canal':
      return 'Root Canal'
    case 'sealant':
      return 'Sealant'
    case 'extraction_indicated':
      return 'Extract'
    case 'implant':
      return 'Implant'
    case 'fracture':
      return 'Fracture'
    case 'healthy':
    default:
      return 'Healthy'
  }
}

function getToothCardColors(
  code: OdontogramConditionCode | undefined,
  isSelected: boolean,
): { backgroundColor: string; color: string; borderColor: string } {
  if (isSelected) {
    return {
      backgroundColor: 'var(--hc-primary-container)',
      color: 'var(--hc-on-primary-container)',
      borderColor: 'var(--hc-primary)',
    }
  }

  switch (code) {
    case 'missing':
    case 'extraction_indicated':
      return {
        backgroundColor: 'var(--hc-surface-mid)',
        color: 'var(--hc-on-muted)',
        borderColor: 'var(--hc-outline)',
      }
    case 'caries':
    case 'fracture':
      return {
        backgroundColor: 'var(--hc-warning-bg)',
        color: 'var(--hc-on-warning-bg)',
        borderColor: 'var(--hc-outline)',
      }
    case 'composite_filling':
    case 'amalgam_filling':
    case 'sealant':
      return {
        backgroundColor: 'var(--hc-success-bg)',
        color: 'var(--hc-on-success-bg)',
        borderColor: 'var(--hc-outline)',
      }
    case 'crown':
    case 'root_canal':
    case 'implant':
      return {
        backgroundColor: 'var(--hc-primary-container)',
        color: 'var(--hc-on-primary-container)',
        borderColor: 'var(--hc-outline)',
      }
    case 'healthy':
    default:
      return {
        backgroundColor: 'var(--hc-surface-low)',
        color: 'var(--hc-on-surface)',
        borderColor: 'var(--hc-outline)',
      }
  }
}

interface ToothSummary {
  primaryCondition: OdontogramConditionCode
  latestNote: string
  surfaces: Partial<Record<OdontogramSurface, OdontogramConditionCode>>
}

function summarizeEntriesByTooth(entries: OdontogramEntryRecord[]): Map<number, ToothSummary> {
  const map = new Map<number, ToothSummary>()
  // Entries from API are typically newest-first; sort ascending by recorded_at/created_at so newest wins
  const sorted = [...entries].sort((a, b) => {
    const tA = new Date(a.recorded_at ?? a.created_at ?? 0).getTime()
    const tB = new Date(b.recorded_at ?? b.created_at ?? 0).getTime()
    return tA - tB
  })

  for (const entry of sorted) {
    const existing = map.get(entry.tooth_fdi) ?? {
      primaryCondition: 'healthy',
      latestNote: '',
      surfaces: {},
    }
    existing.surfaces[entry.surface] = entry.condition_code
    existing.primaryCondition = entry.condition_code
    if (entry.notes && entry.notes.trim() !== '') {
      existing.latestNote = entry.notes
    }
    map.set(entry.tooth_fdi, existing)
  }

  return map
}

export function MobileChairsideOdontogram({
  token,
  clinicId,
  clinicSlug,
  role,
  currentUserId,
  currentUserName,
  defaultToothNotation,
  initialPatientId = null,
  onSelectPatient,
}: MobileChairsideOdontogramProps) {
  const queryClient = useQueryClient()
  const canMutate = CLINICAL_MUTATION_ROLES.includes(role)

  const [localPatientId, setLocalPatientId] = useState<string | null>(null)
  const [activeQuadrant, setActiveQuadrant] = useState<QuadrantId>(1)
  const [selectedToothFdi, setSelectedToothFdi] = useState<number>(16)
  const [selectedSurface, setSelectedSurface] = useState<OdontogramSurface>('occlusal')
  const [selectedCondition, setSelectedCondition] = useState<OdontogramConditionCode>('healthy')
  const [noteDraft, setNoteDraft] = useState('')
  const [alsoSaveClinicalNote, setAlsoSaveClinicalNote] = useState(false)
  const [savedBanner, setSavedBanner] = useState<string | null>(null)
  const [errorBanner, setErrorBanner] = useState<string | null>(null)

  const resolvedPatientId = initialPatientId ?? localPatientId

  const { data: patientsData } = useQuery({
    queryKey: ['clinic', clinicSlug, 'patients', 'odontogram-picker'],
    queryFn: () => fetchPatients(token, clinicSlug, { archived: 'exclude' }),
  })

  const patients = patientsData?.data ?? []
  const activePatient: PatientRecord | null =
    patients.find((p) => p.id === resolvedPatientId) ?? patients[0] ?? null
  const activePatientId = activePatient?.id ?? null

  const { data: odontogramData, isLoading: isLoadingChart } = useQuery({
    queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId],
    queryFn: () => {
      if (!activePatientId) throw new Error('No patient selected')
      return fetchPatientOdontogram(token, clinicSlug, activePatientId)
    },
    enabled: Boolean(activePatientId),
  })

  const toothSummaries = useMemo(
    () => summarizeEntriesByTooth(odontogramData?.data ?? []),
    [odontogramData?.data],
  )

  const currentQuadrant = QUADRANTS.find((q) => q.id === activeQuadrant) ?? QUADRANTS[0]
  const selectedToothSummary = toothSummaries.get(selectedToothFdi)
  const selectedToothStatusLabel = getMobileBadgeLabel(selectedToothSummary?.primaryCondition)

  const handleSelectQuadrant = (quadrant: QuadrantDef) => {
    setActiveQuadrant(quadrant.id)
    const nextTooth = quadrant.defaultTooth
    setSelectedToothFdi(nextTooth)
    const summary = toothSummaries.get(nextTooth)
    setSelectedCondition(summary?.primaryCondition ?? 'healthy')
    setNoteDraft(summary?.latestNote ?? '')
    setSavedBanner(null)
    setErrorBanner(null)
  }

  const handleSelectTooth = (toothFdi: number) => {
    setSelectedToothFdi(toothFdi)
    const summary = toothSummaries.get(toothFdi)
    const condition = summary?.primaryCondition ?? 'healthy'
    setSelectedCondition(condition)
    if (CONDITION_BY_CODE[condition]?.defaultWholeTooth) {
      setSelectedSurface('whole')
    } else if (selectedSurface === 'whole') {
      setSelectedSurface('occlusal')
    }
    setNoteDraft(summary?.latestNote ?? '')
    setSavedBanner(null)
    setErrorBanner(null)
  }

  const handleConditionChange = (nextCode: OdontogramConditionCode) => {
    setSelectedCondition(nextCode)
    if (CONDITION_BY_CODE[nextCode]?.defaultWholeTooth) {
      setSelectedSurface('whole')
    }
  }

  const saveEntryMutation = useMutation({
    mutationFn: async () => {
      if (!activePatientId) {
        throw new Error('Select a patient before saving a chairside entry.')
      }

      const trimmedNote = noteDraft.trim()
      const payload: CreateOdontogramEntryPayload = {
        tooth_fdi: selectedToothFdi,
        surface: selectedSurface,
        condition_code: selectedCondition,
        notes: trimmedNote !== '' ? trimmedNote : null,
      }

      const idempotencyKey =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `mobile-odonto-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

      let queuedOffline = false

      if (!navigator.onLine) {
        await enqueueOdontogramEntry(clinicId, {
          patientId: activePatientId,
          entry: payload,
          currentUserId,
          currentUserName,
          notation: defaultToothNotation,
          idempotencyKey,
        })
        queuedOffline = true
      } else {
        try {
          await createOdontogramEntry(token, clinicSlug, activePatientId, payload, idempotencyKey)
        } catch (err) {
          if (isOfflineNetworkError(err)) {
            await enqueueOdontogramEntry(clinicId, {
              patientId: activePatientId,
              entry: payload,
              currentUserId,
              currentUserName,
              notation: defaultToothNotation,
              idempotencyKey,
            })
            queuedOffline = true
          } else {
            throw err
          }
        }
      }

      // Optional private clinical SOAP note when clinician enters note text and opts in
      if (!queuedOffline && alsoSaveClinicalNote && trimmedNote !== '' && canMutate) {
        const conditionLabel = CONDITION_BY_CODE[selectedCondition]?.label ?? selectedCondition
        const toothName = getToothFullName(selectedToothFdi)
        await createDentistPatientClinicalNote(token, clinicSlug, activePatientId, {
          subjective: `Chairside odontogram update for ${toothName}.`,
          objective: `Surface: ${SURFACE_LABELS[selectedSurface]} · Condition: ${conditionLabel}. ${trimmedNote}`,
          assessment: `${conditionLabel} recorded on Tooth #${selectedToothFdi} (${SURFACE_LABELS[selectedSurface]}).`,
          plan: `Continue chairside care per treatment plan for Tooth #${selectedToothFdi}.`,
        })
      }

      return { queuedOffline, toothFdi: selectedToothFdi }
    },
    onSuccess: ({ queuedOffline, toothFdi }) => {
      setErrorBanner(null)
      setSavedBanner(
        queuedOffline
          ? `Offline: Chairside entry for Tooth #${toothFdi} queued for sync.`
          : `Chairside entry saved for Tooth #${toothFdi}.`,
      )
      if (activePatientId) {
        void queryClient.invalidateQueries({
          queryKey: ['clinic', clinicSlug, 'odontogram', activePatientId],
        })
        if (alsoSaveClinicalNote) {
          void queryClient.invalidateQueries({
            queryKey: ['clinic', clinicSlug, 'dentist', 'clinical-notes', activePatientId],
          })
        }
      }
    },
    onError: (err) => {
      if (err instanceof ApiRequestError) {
        setErrorBanner(err.message)
      } else {
        setErrorBanner(err instanceof Error ? err.message : 'Unable to save chairside entry.')
      }
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setSavedBanner(null)
    setErrorBanner(null)
    saveEntryMutation.mutate()
  }

  return (
    <div className="space-y-3.5 min-w-0 max-w-full">
      {/* Compact Patient Selector */}
      <div
        className="rounded-[14px] border p-3.5 space-y-2.5"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <label
            htmlFor="mobile-odonto-patient"
            className="text-xs font-bold"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            Active Patient
          </label>
          {activePatient && (
            <span
              className="hc-font-mono truncate text-[11px]"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              {activePatient.phone}
            </span>
          )}
        </div>
        <select
          id="mobile-odonto-patient"
          value={activePatientId ?? ''}
          onChange={(e) => {
            const nextId = e.target.value
            setLocalPatientId(nextId)
            onSelectPatient?.(nextId)
            setSavedBanner(null)
            setErrorBanner(null)
          }}
          className="w-full rounded-[10px] border px-3 py-2 text-sm font-bold focus:outline-none focus:ring-2"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
            color: 'var(--hc-on-surface)',
          }}
        >
          {patients.length === 0 ? (
            <option value="">No active patients loaded</option>
          ) : (
            patients.map((pt) => (
              <option key={pt.id} value={pt.id}>
                {pt.first_name} {pt.last_name}
              </option>
            ))
          )}
        </select>

        {activePatient && activePatient.life_threatening_allergies.length > 0 && (
          <AllergyAlertBanner allergies={activePatient.life_threatening_allergies} />
        )}
      </div>

      {/* Save Confirmation Banner */}
      {savedBanner && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-bold"
          style={{
            backgroundColor: 'var(--hc-success-bg)',
            borderColor: 'var(--hc-success)',
            color: 'var(--hc-on-success-bg)',
          }}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{savedBanner}</span>
        </div>
      )}

      {/* Error Banner */}
      {errorBanner && (
        <div
          role="alert"
          className="rounded-[10px] border px-3.5 py-2.5 text-xs font-bold"
          style={{
            backgroundColor: 'var(--hc-error-bg)',
            borderColor: 'var(--hc-error)',
            color: 'var(--hc-on-error-bg)',
          }}
        >
          {errorBanner}
        </div>
      )}

      {/* Quadrant Selector Pills (Q1–Q4, zero horizontal overflow at 390px) */}
      <section aria-label="FDI Quadrant Selector" className="grid grid-cols-4 gap-1.5">
        {QUADRANTS.map((quadrant) => {
          const isActive = quadrant.id === activeQuadrant
          return (
            <button
              key={quadrant.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => handleSelectQuadrant(quadrant)}
              className="hc-font-mono tabular-nums min-w-0 rounded-[10px] border px-1 py-2 text-center text-[11px] font-bold leading-tight transition-colors"
              style={
                isActive
                  ? {
                      backgroundColor: 'var(--hc-primary)',
                      borderColor: 'var(--hc-primary)',
                      color: 'var(--hc-on-primary)',
                    }
                  : {
                      backgroundColor: 'var(--hc-card)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }
              }
            >
              {quadrant.pillLabel}
            </button>
          )
        })}
      </section>

      {/* Compact 8-Tooth Quadrant Grid */}
      <section
        aria-label="FDI Tooth Strip"
        className="rounded-[14px] border p-3.5 space-y-3"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-center justify-between gap-2">
          <h3
            className="hc-font-display text-base font-bold leading-tight"
            style={{ color: 'var(--hc-on-surface)' }}
          >
            {currentQuadrant.title}
          </h3>
          <span
            className="hc-font-mono shrink-0 text-[11px] font-medium"
            style={{ color: 'var(--hc-on-muted)' }}
          >
            FDI Notation
          </span>
        </div>

        {isLoadingChart ? (
          <div className="grid grid-cols-4 gap-2" aria-busy="true">
            {currentQuadrant.teeth.map((tooth) => (
              <div
                key={tooth}
                className="h-14 animate-pulse rounded-[10px] border"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                }}
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-4 gap-2">
            {currentQuadrant.teeth.map((toothFdi) => {
              const summary = toothSummaries.get(toothFdi)
              const statusLabel = getMobileBadgeLabel(summary?.primaryCondition)
              const isSelected = selectedToothFdi === toothFdi
              const colors = getToothCardColors(summary?.primaryCondition, isSelected)

              return (
                <button
                  key={toothFdi}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={`Tooth #${toothFdi}, ${statusLabel}`}
                  onClick={() => handleSelectTooth(toothFdi)}
                  className="min-w-0 flex flex-col items-center justify-center gap-0.5 rounded-[10px] px-1 py-2.5 transition-colors"
                  style={{
                    backgroundColor: colors.backgroundColor,
                    color: colors.color,
                    border: `${isSelected ? '2px' : '1px'} solid ${colors.borderColor}`,
                  }}
                >
                  <span className="hc-font-mono tabular-nums text-sm font-bold leading-tight">
                    #{toothFdi}
                  </span>
                  <span className="max-w-full truncate text-[11px] font-bold leading-tight">
                    {statusLabel}
                  </span>
                </button>
              )
            })}
          </div>
        )}
      </section>

      {/* Focused Tooth Inspector Card */}
      <section
        aria-label="Selected Tooth Details"
        className="rounded-[14px] border p-4 space-y-3.5"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3
              className="hc-font-display text-lg font-bold leading-snug"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              {getToothFullName(selectedToothFdi)}
            </h3>
            <p
              className="hc-font-mono text-[11px] font-medium"
              style={{ color: 'var(--hc-primary)' }}
            >
              Status: {selectedToothStatusLabel} · Surface: {SURFACE_LABELS[selectedSurface]}
            </p>
          </div>
          <span
            className="hc-font-mono shrink-0 rounded-[8px] px-2 py-0.5 text-[11px] font-bold"
            style={{
              backgroundColor: 'var(--hc-primary-container)',
              color: 'var(--hc-on-primary-container)',
            }}
          >
            FDI #{selectedToothFdi}
          </span>
        </div>

        {/* Compact 5-Surface (M/O/D/B/L) Tap Selector */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold" style={{ color: 'var(--hc-on-muted)' }}>
              Surface (M / O / D / B / L)
            </span>
            <button
              type="button"
              aria-pressed={selectedSurface === 'whole'}
              onClick={() => setSelectedSurface('whole')}
              className="hc-font-mono rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition-colors"
              style={
                selectedSurface === 'whole'
                  ? {
                      backgroundColor: 'var(--hc-primary)',
                      borderColor: 'var(--hc-primary)',
                      color: 'var(--hc-on-primary)',
                    }
                  : {
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-muted)',
                    }
              }
            >
              Whole Tooth
            </button>
          </div>

          <div
            role="group"
            aria-label="5-Surface Tooth Selector"
            className="grid grid-cols-5 gap-1.5"
          >
            {SURFACE_PILLS.map(({ surface, code, name }) => {
              const isSelected = selectedSurface === surface
              const hasFinding =
                Boolean(selectedToothSummary?.surfaces[surface]) &&
                selectedToothSummary?.surfaces[surface] !== 'healthy'
              return (
                <button
                  key={surface}
                  type="button"
                  aria-label={`${name} (${code})`}
                  aria-pressed={isSelected}
                  onClick={() => setSelectedSurface(surface)}
                  className="hc-font-mono relative flex min-h-[40px] items-center justify-center rounded-[10px] border text-sm font-bold transition-colors"
                  style={
                    isSelected
                      ? {
                          backgroundColor: 'var(--hc-primary)',
                          borderColor: 'var(--hc-primary)',
                          color: 'var(--hc-on-primary)',
                        }
                      : {
                          backgroundColor: 'var(--hc-surface-low)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }
                  }
                >
                  <span>{code}</span>
                  {hasFinding && (
                    <span
                      aria-hidden="true"
                      className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full"
                      style={{
                        backgroundColor: isSelected ? 'var(--hc-on-primary)' : 'var(--hc-primary)',
                      }}
                    />
                  )}
                </button>
              )
            })}
          </div>
        </div>

        {/* Condition, Note & Save Form */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <label
              htmlFor="mobile-tooth-condition"
              className="block text-xs font-bold"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Update Condition
            </label>
            <select
              id="mobile-tooth-condition"
              value={selectedCondition}
              disabled={!canMutate}
              onChange={(e) => handleConditionChange(e.target.value as OdontogramConditionCode)}
              className="w-full rounded-[10px] border px-3 py-2 text-sm focus:outline-none focus:ring-2 disabled:opacity-60"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            >
              {ODONTOGRAM_CONDITIONS.map((cond) => (
                <option key={cond.code} value={cond.code}>
                  {cond.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="mobile-chairside-note"
              className="block text-xs font-bold"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              Chairside Clinical Note
            </label>
            <textarea
              id="mobile-chairside-note"
              rows={2}
              value={noteDraft}
              disabled={!canMutate}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder="Add chairside finding, shade, or clinical observation…"
              className="w-full rounded-[10px] border px-3 py-2 text-sm focus:outline-none focus:ring-2 disabled:opacity-60"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>

          {canMutate && noteDraft.trim() !== '' && (
            <label
              className="flex items-center gap-2 text-xs"
              style={{ color: 'var(--hc-on-muted)' }}
            >
              <input
                type="checkbox"
                checked={alsoSaveClinicalNote}
                onChange={(e) => setAlsoSaveClinicalNote(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <span>Also log to Private Clinical SOAP Notes</span>
            </label>
          )}

          {canMutate ? (
            <button
              type="submit"
              disabled={!activePatientId || saveEntryMutation.isPending}
              className="hc-btn-primary flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[10px] px-4 py-2.5 text-sm font-bold disabled:opacity-50"
            >
              {!navigator.onLine ? (
                <CloudOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <Save className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span>
                {saveEntryMutation.isPending ? 'Saving Chairside Entry…' : 'Save Chairside Entry'}
              </span>
            </button>
          ) : (
            <div
              className="flex items-center gap-2 rounded-[10px] border px-3 py-2 text-xs font-semibold"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-muted)',
              }}
            >
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Read-only access — clinical staff role required to chart.</span>
            </div>
          )}
        </form>
      </section>
    </div>
  )
}
