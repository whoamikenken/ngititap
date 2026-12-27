import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Archive,
  CheckCircle2,
  ClipboardList,
  FileSignature,
  Lock,
  Pill,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { AccessibleModal } from '../../components/AccessibleModal'
import { SkeletonBlock } from '../../components/SkeletonBlock'
import {
  ApiRequestError,
  apiRequest,
  approveTreatmentPlan,
  archiveTreatmentItem,
  archiveTreatmentPlan,
  createTreatmentItem,
  createTreatmentPlan,
  fetchTreatmentPlans,
  updateTreatmentItem,
  updateTreatmentPlan,
} from '../../lib/api'
import type {
  ClinicRole,
  CreateTreatmentItemPayload,
  TreatmentItemRecord,
  TreatmentItemStatus,
  TreatmentPlanRecord,
  TreatmentPlanStatus,
} from '../../types/api'
import { centavosToPesoInput, formatPhpCentavos, parsePesoInputToCentavos } from '../billing/billingMath'
import {
  type ClinicProcedureRecord,
  createInvoiceFromTreatmentPlan,
  fetchClinicProcedures,
} from '../settings/proceduresApi'
import {
  type CarePacketInstruction,
  type CarePacketMedication,
  createPatientCarePacket,
} from '../patients/portal/types'
import { canMutateTreatmentPlans } from './clinicalRbac'

const PLAN_STATUS_LABELS: Record<TreatmentPlanStatus, string> = {
  draft: 'Draft',
  proposed: 'Proposed',
  approved: 'Approved',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

const PLAN_STATUS_STYLES: Record<TreatmentPlanStatus, string> = {
  draft: 'bg-slate-100 text-slate-700',
  proposed: 'bg-sky-50 text-sky-800 ring-1 ring-sky-200',
  approved: 'bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200',
  in_progress: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200',
  completed: 'bg-teal-50 text-teal-800 ring-1 ring-teal-200',
  cancelled: 'bg-red-50 text-red-700 ring-1 ring-red-200',
}

const ITEM_STATUS_LABELS: Record<TreatmentItemStatus, string> = {
  planned: 'Planned',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}

interface DraftPlanItemRow {
  key: string
  phaseNumber: number
  toothFdi: string
  procedureCode: string
  description: string
  pesoEstimate: string
}

interface DraftCareMedRow {
  key: string
  name: string
  dosage: string
  frequency: string
  duration: string
  notes: string
}

interface DraftCareInstructionRow {
  key: string
  title: string
  detail: string
  isWarning: boolean
}

function makeDraftCareMedRow(): DraftCareMedRow {
  return {
    key: `med-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: '',
    dosage: '',
    frequency: '',
    duration: '',
    notes: '',
  }
}

function makeDraftCareInstructionRow(): DraftCareInstructionRow {
  return {
    key: `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: '',
    detail: '',
    isWarning: false,
  }
}

interface TreatmentPlansPanelProps {
  token: string
  clinicSlug: string
  patientId: string
  role: ClinicRole
  compact?: boolean
}

function inferProcedureConsentType(plan: TreatmentPlanRecord): string {
  const haystack = [plan.title, ...plan.items.map((item) => item.description)]
    .join(' ')
    .toLowerCase()
  if (haystack.includes('crown') || haystack.includes('bridge') || haystack.includes('veneer')) {
    return 'crown_prep'
  }
  if (haystack.includes('extract') || haystack.includes('surg') || haystack.includes('impact')) {
    return 'surgical_extraction'
  }
  if (haystack.includes('ortho') || haystack.includes('brace') || haystack.includes('aligner')) {
    return 'orthodontics'
  }
  if (
    haystack.includes('prophylaxis') ||
    haystack.includes('cleaning') ||
    haystack.includes('scaling')
  ) {
    return 'oral_prophylaxis'
  }
  if (
    haystack.includes('composite') ||
    haystack.includes('filling') ||
    haystack.includes('restor')
  ) {
    return 'composite_restoration'
  }
  return 'custom'
}

function makeDraftRow(phaseNumber = 1): DraftPlanItemRow {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    phaseNumber,
    toothFdi: '',
    procedureCode: '',
    description: '',
    pesoEstimate: '',
  }
}

export function TreatmentPlansPanel({
  token,
  clinicSlug,
  patientId,
  role,
  compact = false,
}: TreatmentPlansPanelProps) {
  const queryClient = useQueryClient()
  const canMutate = canMutateTreatmentPlans(role)

  const [showBuilder, setShowBuilder] = useState(false)
  const [title, setTitle] = useState('')
  const [initialStatus, setInitialStatus] = useState<TreatmentPlanStatus>('proposed')
  const [notes, setNotes] = useState('')
  const [draftRows, setDraftRows] = useState<DraftPlanItemRow[]>([makeDraftRow(1)])

  const [addingItemPlanId, setAddingItemPlanId] = useState<string | null>(null)
  const [newItemPhase, setNewItemPhase] = useState(1)
  const [newItemTooth, setNewItemTooth] = useState('')
  const [newItemCode, setNewItemCode] = useState('')
  const [newItemDesc, setNewItemDesc] = useState('')
  const [newItemPeso, setNewItemPeso] = useState('')

  const [notice, setNotice] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [sendingConsentPlanId, setSendingConsentPlanId] = useState<string | null>(null)
  const [sentConsentPlanIds, setSentConsentPlanIds] = useState<Record<string, boolean>>({})

  const [showCareRxModal, setShowCareRxModal] = useState(false)
  const [careProcedureTitle, setCareProcedureTitle] = useState('')
  const [careToothFdi, setCareToothFdi] = useState('')
  const [careNotes, setCareNotes] = useState('')
  const [careMeds, setCareMeds] = useState<DraftCareMedRow[]>([makeDraftCareMedRow()])
  const [careInstructions, setCareInstructions] = useState<DraftCareInstructionRow[]>([
    makeDraftCareInstructionRow(),
  ])
  const [careModalError, setCareModalError] = useState<string | null>(null)

  const queryKey = ['clinic', clinicSlug, 'patients', patientId, 'treatment-plans'] as const

  const { data, isLoading, isError, error } = useQuery({
    queryKey,
    queryFn: () => fetchTreatmentPlans(token, clinicSlug, patientId),
    enabled: Boolean(patientId),
  })

  const proceduresQuery = useQuery({
    queryKey: ['clinic', clinicSlug, 'procedures', 'active-quickpick'],
    queryFn: () => fetchClinicProcedures(token, clinicSlug, { active: 'true' }),
    enabled: Boolean(token && clinicSlug),
  })
  const catalogProcedures = proceduresQuery.data?.data ?? []

  const [convertingPlanId, setConvertingPlanId] = useState<string | null>(null)
  const convertToInvoiceMutation = useMutation({
    mutationFn: (plan: TreatmentPlanRecord) => {
      setConvertingPlanId(plan.id)
      const idempKey = `tp-inv-${plan.id}-${Date.now()}`
      return createInvoiceFromTreatmentPlan(
        token,
        clinicSlug,
        patientId,
        plan.id,
        { status: 'issued' },
        idempKey,
      )
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(
        `Created invoice ${res.invoice.invoice_number} (${formatPhpCentavos(res.invoice.total_centavos)}) from ${res.billed_item_ids.length} completed item(s).`,
      )
      void queryClient.invalidateQueries({ queryKey })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'invoices'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError || err instanceof Error
          ? err.message
          : 'Failed to convert completed items to invoice.',
      )
    },
    onSettled: () => {
      setConvertingPlanId(null)
    },
  })

  const createPlanMutation = useMutation({
    mutationFn: () => {
      const items: CreateTreatmentItemPayload[] = draftRows
        .filter((r) => r.description.trim().length > 0)
        .map((r, index) => ({
          phase_number: Math.max(1, r.phaseNumber),
          tooth_fdi: r.toothFdi.trim() ? Number.parseInt(r.toothFdi.trim(), 10) : null,
          procedure_code: r.procedureCode.trim() || null,
          description: r.description.trim(),
          estimated_cost_centavos: parsePesoInputToCentavos(r.pesoEstimate),
          status: 'planned',
          sort_order: index,
        }))

      return createTreatmentPlan(token, clinicSlug, patientId, {
        title: title.trim(),
        status: initialStatus,
        notes: notes.trim() || null,
        items,
      })
    },
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Created treatment plan "${res.treatment_plan.title}".`)
      setTitle('')
      setNotes('')
      setInitialStatus('proposed')
      setDraftRows([makeDraftRow(1)])
      setShowBuilder(false)
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to create treatment plan.')
    },
  })

  const approveMutation = useMutation({
    mutationFn: (planId: string) => approveTreatmentPlan(token, clinicSlug, patientId, planId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to approve plan.')
    },
  })

  const statusMutation = useMutation({
    mutationFn: ({ planId, status }: { planId: string; status: TreatmentPlanStatus }) =>
      updateTreatmentPlan(token, clinicSlug, patientId, planId, { status }),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(`Plan status updated to ${PLAN_STATUS_LABELS[res.treatment_plan.status]}.`)
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to update plan status.')
    },
  })

  const archivePlanMutation = useMutation({
    mutationFn: (planId: string) => archiveTreatmentPlan(token, clinicSlug, patientId, planId),
    onSuccess: (res) => {
      setErrorMsg(null)
      setNotice(res.message)
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to archive plan.')
    },
  })

  const addItemMutation = useMutation({
    mutationFn: (planId: string) =>
      createTreatmentItem(token, clinicSlug, patientId, planId, {
        phase_number: Math.max(1, newItemPhase),
        tooth_fdi: newItemTooth.trim() ? Number.parseInt(newItemTooth.trim(), 10) : null,
        procedure_code: newItemCode.trim() || null,
        description: newItemDesc.trim(),
        estimated_cost_centavos: parsePesoInputToCentavos(newItemPeso),
      }),
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Procedure item added to treatment plan.')
      setAddingItemPlanId(null)
      setNewItemPhase(1)
      setNewItemTooth('')
      setNewItemCode('')
      setNewItemDesc('')
      setNewItemPeso('')
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to add procedure item.')
    },
  })

  const updateItemStatusMutation = useMutation({
    mutationFn: ({
      planId,
      itemId,
      status,
    }: {
      planId: string
      itemId: string
      status: TreatmentItemStatus
    }) => updateTreatmentItem(token, clinicSlug, patientId, planId, itemId, { status }),
    onSuccess: () => {
      setErrorMsg(null)
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to update item.')
    },
  })

  const archiveItemMutation = useMutation({
    mutationFn: ({ planId, itemId }: { planId: string; itemId: string }) =>
      archiveTreatmentItem(token, clinicSlug, patientId, planId, itemId),
    onSuccess: () => {
      setErrorMsg(null)
      setNotice('Procedure item archived (RA 9484 retention).')
      queryClient.invalidateQueries({ queryKey })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(err instanceof ApiRequestError ? err.message : 'Failed to archive item.')
    },
  })

  const sendConsentMutation = useMutation({
    mutationFn: (plan: TreatmentPlanRecord) => {
      setSendingConsentPlanId(plan.id)
      const consentType = inferProcedureConsentType(plan)
      return apiRequest<{ message?: string }>(
        `/api/v1/patients/${encodeURIComponent(patientId)}/consents`,
        {
          method: 'POST',
          token,
          clinicSlug,
          body: {
            ra_10173_privacy_consent: true,
            consent_type: consentType,
            procedure_title: plan.title,
          },
        },
      )
    },
    onSuccess: (res, plan) => {
      setErrorMsg(null)
      setSentConsentPlanIds((prev) => ({ ...prev, [plan.id]: true }))
      setNotice(
        res.message
          ? `${res.message} (${plan.title})`
          : `Procedure-specific consent created for "${plan.title}".`,
      )
      queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'consents'] })
    },
    onError: (err) => {
      setNotice(null)
      setErrorMsg(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to send procedure-specific consent.',
      )
    },
    onSettled: () => {
      setSendingConsentPlanId(null)
    },
  })

  const issueCareRxMutation = useMutation({
    mutationFn: () => {
      const medications_json: CarePacketMedication[] = careMeds
        .filter((row) => row.name.trim().length > 0)
        .map((row) => ({
          name: row.name.trim(),
          dosage: row.dosage.trim() || 'As directed',
          frequency: row.frequency.trim() || 'As directed',
          duration: row.duration.trim() || 'As needed',
          notes: row.notes.trim() || null,
        }))

      const care_instructions_json: CarePacketInstruction[] = careInstructions
        .filter((row) => row.title.trim().length > 0 || row.detail.trim().length > 0)
        .map((row) => ({
          title: row.title.trim() || 'Post-Op Instruction',
          detail: row.detail.trim() || row.title.trim(),
          is_warning: row.isWarning,
        }))

      const parsedTooth = careToothFdi.trim() ? Number.parseInt(careToothFdi.trim(), 10) : null

      return createPatientCarePacket(token, clinicSlug, patientId, {
        procedure_title: careProcedureTitle.trim(),
        tooth_fdi: Number.isNaN(parsedTooth ?? Number.NaN) ? null : parsedTooth,
        medications_json,
        care_instructions_json,
        notes: careNotes.trim() || null,
      })
    },
    onSuccess: (res) => {
      const issuedTitle = res.care_packet?.procedure_title ?? careProcedureTitle.trim()
      setCareModalError(null)
      setErrorMsg(null)
      setNotice(`Issued Post-Procedure Care & Rx packet "${issuedTitle}".`)
      setShowCareRxModal(false)
      setCareProcedureTitle('')
      setCareToothFdi('')
      setCareNotes('')
      setCareMeds([makeDraftCareMedRow()])
      setCareInstructions([makeDraftCareInstructionRow()])
      void queryClient.invalidateQueries({
        queryKey: ['clinic', clinicSlug, 'patients', patientId, 'care-packets'],
      })
      void queryClient.invalidateQueries({ queryKey: ['clinic', clinicSlug, 'notifications'] })
    },
    onError: (err) => {
      setCareModalError(
        err instanceof ApiRequestError
          ? err.message
          : 'Failed to issue post-procedure care & Rx packet.',
      )
    },
  })

  function handleIssueCareRxSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!careProcedureTitle.trim()) return
    setCareModalError(null)
    issueCareRxMutation.mutate()
  }

  function handleCreatePlanSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!title.trim()) return
    setErrorMsg(null)
    createPlanMutation.mutate()
  }

  function updateDraftRow(key: string, patch: Partial<DraftPlanItemRow>) {
    setDraftRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  const draftTotalCentavos = draftRows.reduce(
    (sum, r) => sum + parsePesoInputToCentavos(r.pesoEstimate),
    0,
  )

  const plans = data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
            <ClipboardList className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Phased Treatment Plans
          </h3>
          {data?.meta && (
            <p className="text-xs text-slate-500">
              {data.meta.total_plans} plan{data.meta.total_plans === 1 ? '' : 's'} · Total active
              estimate:{' '}
              <strong className="hc-font-mono tabular-nums text-slate-800">
                {formatPhpCentavos(data.meta.total_estimated_centavos)}
              </strong>
            </p>
          )}
        </div>

        {canMutate ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCareRxModal(true)
                setCareModalError(null)
              }}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-opacity hover:opacity-90"
              style={{
                backgroundColor: 'var(--hc-primary)',
                color: 'var(--hc-on-primary)',
              }}
            >
              <Pill className="h-3.5 w-3.5" aria-hidden="true" />
              Issue Care &amp; Rx
            </button>
            <button
              type="button"
              onClick={() => {
                setShowBuilder((v) => !v)
                setErrorMsg(null)
              }}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              {showBuilder ? (
                <>
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Cancel
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  New Treatment Plan
                </>
              )}
            </button>
          </div>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-medium text-slate-600">
            <Lock className="h-3 w-3" aria-hidden="true" />
            Read-only for billing/scheduling
          </span>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900"
        >
          {notice}
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
        >
          {errorMsg}
        </div>
      )}

      {/* New Phased Treatment Plan Builder */}
      {showBuilder && canMutate && (
        <form
          onSubmit={handleCreatePlanSubmit}
          className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3"
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label htmlFor="tp_title" className="block text-xs font-medium text-slate-700">
                Plan Title *
              </label>
              <input
                id="tp_title"
                type="text"
                required
                placeholder="e.g., Phase 1 Restorative & Phase 2 Crown Rehabilitation"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>

            <div>
              <label htmlFor="tp_status" className="block text-xs font-medium text-slate-700">
                Initial Status
              </label>
              <select
                id="tp_status"
                value={initialStatus}
                onChange={(e) => setInitialStatus(e.target.value as TreatmentPlanStatus)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="draft">Draft</option>
                <option value="proposed">Proposed</option>
                <option value="approved">Approved</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="tp_notes" className="block text-xs font-medium text-slate-700">
              Clinical / Presentation Notes
            </label>
            <textarea
              id="tp_notes"
              rows={2}
              placeholder="Optional sequencing notes, patient preferences, or phased payment reminders"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800">Phased Procedures</span>
              <div className="flex flex-wrap items-center gap-2">
                {catalogProcedures.length > 0 && (
                  <select
                    aria-label="Quick-pick procedure from clinic catalog"
                    defaultValue=""
                    onChange={(e) => {
                      const picked = catalogProcedures.find((p) => p.id === e.target.value)
                      if (!picked) return
                      const lastPhase = draftRows[draftRows.length - 1]?.phaseNumber ?? 1
                      const newRow: DraftPlanItemRow = {
                        key: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
                        phaseNumber: lastPhase,
                        toothFdi: '',
                        procedureCode: picked.code ?? '',
                        description: picked.name,
                        pesoEstimate: centavosToPesoInput(picked.default_price_centavos),
                      }
                      setDraftRows((prev) =>
                        prev.length === 1 && !prev[0].description.trim() ? [newRow] : [...prev, newRow],
                      )
                      e.target.value = ''
                    }}
                    className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700"
                  >
                    <option value="">+ Pick from Fee Catalog…</option>
                    {catalogProcedures.map((proc) => (
                      <option key={proc.id} value={proc.id}>
                        {proc.code ? `[${proc.code}] ` : ''}
                        {proc.name} ({formatPhpCentavos(proc.default_price_centavos)})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const lastPhase = draftRows[draftRows.length - 1]?.phaseNumber ?? 1
                    setDraftRows((prev) => [...prev, makeDraftRow(lastPhase)])
                  }}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  Add Row
                </button>
              </div>
            </div>

            {draftRows.map((row, idx) => (
              <div
                key={row.key}
                className="grid gap-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:grid-cols-12"
              >
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500">
                    Phase
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    aria-label={`Phase number for row ${idx + 1}`}
                    value={row.phaseNumber}
                    onChange={(e) =>
                      updateDraftRow(row.key, {
                        phaseNumber: Number.parseInt(e.target.value || '1', 10),
                      })
                    }
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500">
                    FDI Tooth
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    placeholder="e.g. 16"
                    aria-label={`FDI tooth for row ${idx + 1}`}
                    value={row.toothFdi}
                    onChange={(e) => updateDraftRow(row.key, { toothFdi: e.target.value })}
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500">
                    Code
                  </label>
                  <input
                    type="text"
                    placeholder="D2391"
                    aria-label={`Procedure code for row ${idx + 1}`}
                    value={row.procedureCode}
                    onChange={(e) => updateDraftRow(row.key, { procedureCode: e.target.value })}
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500">
                    Procedure *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Composite restoration"
                    aria-label={`Procedure description for row ${idx + 1}`}
                    value={row.description}
                    onChange={(e) => updateDraftRow(row.key, { description: e.target.value })}
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-semibold uppercase text-slate-500">
                    Est. (PHP ₱)
                  </label>
                  <input
                    type="text"
                    inputMode="decimal"
                    placeholder="2500.00"
                    aria-label={`Estimated PHP cost for row ${idx + 1}`}
                    value={row.pesoEstimate}
                    onChange={(e) => updateDraftRow(row.key, { pesoEstimate: e.target.value })}
                    className="mt-0.5 w-full rounded border border-slate-300 px-2 py-1 text-xs"
                  />
                </div>
                <div className="flex items-end justify-end sm:col-span-1">
                  {draftRows.length > 1 && (
                    <button
                      type="button"
                      aria-label={`Remove row ${idx + 1}`}
                      onClick={() =>
                        setDraftRows((prev) => prev.filter((item) => item.key !== row.key))
                      }
                      className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
            <span className="text-xs font-semibold text-slate-700">
              Estimated Plan Total:{' '}
              <span className="hc-font-mono tabular-nums text-slate-900">
                {formatPhpCentavos(draftTotalCentavos)}
              </span>
            </span>
            <button
              type="submit"
              disabled={createPlanMutation.isPending}
              className="rounded-lg bg-teal-700 px-4 py-1.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
            >
              {createPlanMutation.isPending ? 'Saving…' : 'Save Treatment Plan'}
            </button>
          </div>
        </form>
      )}

      {/* Existing Treatment Plans */}
      {isLoading ? (
        <SkeletonBlock variant="rows" count={3} label="Loading treatment plans..." />
      ) : isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
          {error instanceof Error ? error.message : 'Unable to load treatment plans.'}
        </div>
      ) : plans.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500">
          No treatment plans recorded for this patient yet.
        </div>
      ) : (
        <div className="space-y-4">
          {plans.map((plan) => (
            <TreatmentPlanCard
              key={plan.id}
              plan={plan}
              canMutate={canMutate}
              compact={compact}
              isAddingItem={addingItemPlanId === plan.id}
              newItemPhase={newItemPhase}
              newItemTooth={newItemTooth}
              newItemCode={newItemCode}
              newItemDesc={newItemDesc}
              newItemPeso={newItemPeso}
              onToggleAddItem={() => {
                setAddingItemPlanId((prev) => (prev === plan.id ? null : plan.id))
                setErrorMsg(null)
              }}
              onChangeNewItemPhase={setNewItemPhase}
              onChangeNewItemTooth={setNewItemTooth}
              onChangeNewItemCode={setNewItemCode}
              onChangeNewItemDesc={setNewItemDesc}
              onChangeNewItemPeso={setNewItemPeso}
              onSubmitAddItem={() => addItemMutation.mutate(plan.id)}
              isSubmittingAddItem={addItemMutation.isPending}
              onApprove={() => approveMutation.mutate(plan.id)}
              onSendConsent={() => sendConsentMutation.mutate(plan)}
              isSendingConsent={sendingConsentPlanId === plan.id && sendConsentMutation.isPending}
              consentSent={Boolean(sentConsentPlanIds[plan.id])}
              onChangePlanStatus={(status) => statusMutation.mutate({ planId: plan.id, status })}
              onArchivePlan={() => archivePlanMutation.mutate(plan.id)}
              onChangeItemStatus={(itemId, status) =>
                updateItemStatusMutation.mutate({ planId: plan.id, itemId, status })
              }
              catalogProcedures={catalogProcedures}
              onConvertCompletedToInvoice={() => convertToInvoiceMutation.mutate(plan)}
              isConvertingToInvoice={
                convertingPlanId === plan.id && convertToInvoiceMutation.isPending
              }
              onArchiveItem={(itemId) => archiveItemMutation.mutate({ planId: plan.id, itemId })}
            />
          ))}
        </div>
      )}

      {/* Issue Post-Procedure Care & Rx Modal */}
      {showCareRxModal && canMutate && (
        <AccessibleModal
          isOpen={showCareRxModal && canMutate}
          onClose={() => setShowCareRxModal(false)}
          titleId="issue-care-rx-title"
        >
          <div
            className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border p-5 shadow-xl space-y-4"
            style={{
              backgroundColor: 'var(--hc-card)',
              borderColor: 'var(--hc-outline)',
              color: 'var(--hc-on-surface)',
            }}
          >
            <div
              className="flex items-center justify-between gap-2 border-b pb-3"
              style={{ borderColor: 'var(--hc-outline)' }}
            >
              <div>
                <h3
                  id="issue-care-rx-title"
                  className="hc-font-display text-lg font-bold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Issue Post-Procedure Care &amp; Rx
                </h3>
                <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                  Send e-prescription medications and recovery checklist directly to the patient
                  portal.
                </p>
              </div>
              <button
                type="button"
                aria-label="Close Care & Rx modal"
                onClick={() => setShowCareRxModal(false)}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-opacity hover:opacity-80"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {careModalError && (
              <div
                role="alert"
                className="rounded-xl px-3 py-2 text-xs font-medium"
                style={{
                  backgroundColor: 'var(--hc-error-bg)',
                  color: 'var(--hc-on-error-bg)',
                }}
              >
                {careModalError}
              </div>
            )}

            <form onSubmit={handleIssueCareRxSubmit} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-3">
                  <label
                    htmlFor="care_procedure_title"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--hc-on-surface)' }}
                  >
                    Procedure Title *
                  </label>
                  <input
                    id="care_procedure_title"
                    type="text"
                    required
                    placeholder="e.g., Crown Prep & Temp Crown (#16)"
                    value={careProcedureTitle}
                    onChange={(e) => setCareProcedureTitle(e.target.value)}
                    className="mt-1 w-full rounded-lg border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
                <div>
                  <label
                    htmlFor="care_tooth_fdi"
                    className="block text-xs font-semibold"
                    style={{ color: 'var(--hc-on-surface)' }}
                  >
                    FDI Tooth #
                  </label>
                  <input
                    id="care_tooth_fdi"
                    type="text"
                    inputMode="numeric"
                    placeholder="16"
                    value={careToothFdi}
                    onChange={(e) => setCareToothFdi(e.target.value)}
                    className="hc-font-mono mt-1 w-full rounded-lg border px-3 py-2 text-xs"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  />
                </div>
              </div>

              {/* Prescribed Medications */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: 'var(--hc-primary)' }}
                  >
                    Prescribed Medications (Rx)
                  </span>
                  <button
                    type="button"
                    onClick={() => setCareMeds((prev) => [...prev, makeDraftCareMedRow()])}
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add Medication
                  </button>
                </div>

                {careMeds.map((row, idx) => (
                  <div
                    key={row.key}
                    className="grid gap-2 rounded-xl border p-3 sm:grid-cols-12"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <input
                      type="text"
                      placeholder="Medication name (e.g., Mefenamic Acid)"
                      aria-label={`Medication name ${idx + 1}`}
                      value={row.name}
                      onChange={(e) =>
                        setCareMeds((prev) =>
                          prev.map((m) => (m.key === row.key ? { ...m, name: e.target.value } : m)),
                        )
                      }
                      className="rounded-lg border px-2.5 py-1.5 text-xs sm:col-span-4"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                    <input
                      type="text"
                      placeholder="Dosage (500 mg)"
                      aria-label={`Medication dosage ${idx + 1}`}
                      value={row.dosage}
                      onChange={(e) =>
                        setCareMeds((prev) =>
                          prev.map((m) =>
                            m.key === row.key ? { ...m, dosage: e.target.value } : m,
                          ),
                        )
                      }
                      className="hc-font-mono rounded-lg border px-2.5 py-1.5 text-xs sm:col-span-2"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                    <input
                      type="text"
                      placeholder="Frequency (Every 8 hrs)"
                      aria-label={`Medication frequency ${idx + 1}`}
                      value={row.frequency}
                      onChange={(e) =>
                        setCareMeds((prev) =>
                          prev.map((m) =>
                            m.key === row.key ? { ...m, frequency: e.target.value } : m,
                          ),
                        )
                      }
                      className="rounded-lg border px-2.5 py-1.5 text-xs sm:col-span-3"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                    <input
                      type="text"
                      placeholder="Duration (3 days)"
                      aria-label={`Medication duration ${idx + 1}`}
                      value={row.duration}
                      onChange={(e) =>
                        setCareMeds((prev) =>
                          prev.map((m) =>
                            m.key === row.key ? { ...m, duration: e.target.value } : m,
                          ),
                        )
                      }
                      className="hc-font-mono rounded-lg border px-2.5 py-1.5 text-xs sm:col-span-2"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                    <div className="flex items-center justify-end sm:col-span-1">
                      {careMeds.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove medication ${idx + 1}`}
                          onClick={() =>
                            setCareMeds((prev) => prev.filter((m) => m.key !== row.key))
                          }
                          className="rounded p-1 hover:opacity-80"
                          style={{ color: 'var(--hc-error)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <input
                      type="text"
                      placeholder="Optional note (e.g., Take after meals)"
                      aria-label={`Medication note ${idx + 1}`}
                      value={row.notes}
                      onChange={(e) =>
                        setCareMeds((prev) =>
                          prev.map((m) =>
                            m.key === row.key ? { ...m, notes: e.target.value } : m,
                          ),
                        )
                      }
                      className="rounded-lg border px-2.5 py-1.5 text-xs sm:col-span-12"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                  </div>
                ))}
              </div>

              {/* Post-Care Instructions */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-xs font-bold uppercase tracking-wider"
                    style={{ color: 'var(--hc-primary)' }}
                  >
                    Post-Care Checklist
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setCareInstructions((prev) => [...prev, makeDraftCareInstructionRow()])
                    }
                    className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                      color: 'var(--hc-on-surface)',
                    }}
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    Add Instruction
                  </button>
                </div>

                {careInstructions.map((row, idx) => (
                  <div
                    key={row.key}
                    className="space-y-2 rounded-xl border p-3"
                    style={{
                      backgroundColor: 'var(--hc-surface-low)',
                      borderColor: 'var(--hc-outline)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <input
                        type="text"
                        placeholder="Heading (e.g., Recommended or Avoid for 48 Hours)"
                        aria-label={`Instruction title ${idx + 1}`}
                        value={row.title}
                        onChange={(e) =>
                          setCareInstructions((prev) =>
                            prev.map((item) =>
                              item.key === row.key ? { ...item, title: e.target.value } : item,
                            ),
                          )
                        }
                        className="flex-1 rounded-lg border px-2.5 py-1.5 text-xs"
                        style={{
                          backgroundColor: 'var(--hc-card)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-surface)',
                        }}
                      />
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium">
                        <input
                          type="checkbox"
                          checked={row.isWarning}
                          onChange={(e) =>
                            setCareInstructions((prev) =>
                              prev.map((item) =>
                                item.key === row.key
                                  ? { ...item, isWarning: e.target.checked }
                                  : item,
                              ),
                            )
                          }
                        />
                        <span>Red-flag / Warning</span>
                      </label>
                      {careInstructions.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove instruction ${idx + 1}`}
                          onClick={() =>
                            setCareInstructions((prev) => prev.filter((item) => item.key !== row.key))
                          }
                          className="rounded p-1 hover:opacity-80"
                          style={{ color: 'var(--hc-error)' }}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Care guidance detail…"
                      aria-label={`Instruction detail ${idx + 1}`}
                      value={row.detail}
                      onChange={(e) =>
                        setCareInstructions((prev) =>
                          prev.map((item) =>
                            item.key === row.key ? { ...item, detail: e.target.value } : item,
                          ),
                        )
                      }
                      className="w-full rounded-lg border px-2.5 py-1.5 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-card)',
                        borderColor: 'var(--hc-outline)',
                        color: 'var(--hc-on-surface)',
                      }}
                    />
                  </div>
                ))}
              </div>

              <div>
                <label
                  htmlFor="care_packet_notes"
                  className="block text-xs font-semibold"
                  style={{ color: 'var(--hc-on-surface)' }}
                >
                  Follow-Up Notes
                </label>
                <textarea
                  id="care_packet_notes"
                  rows={2}
                  placeholder="Optional follow-up schedule or clinic hotline reminder"
                  value={careNotes}
                  onChange={(e) => setCareNotes(e.target.value)}
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-xs"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>

              <div
                className="flex items-center justify-end gap-2 border-t pt-3"
                style={{ borderColor: 'var(--hc-outline)' }}
              >
                <button
                  type="button"
                  onClick={() => setShowCareRxModal(false)}
                  className="rounded-lg border px-3.5 py-2 text-xs font-semibold"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={issueCareRxMutation.isPending}
                  className="rounded-lg px-4 py-2 text-xs font-bold transition-opacity hover:opacity-90 disabled:opacity-60"
                  style={{
                    backgroundColor: 'var(--hc-primary)',
                    color: 'var(--hc-on-primary)',
                  }}
                >
                  {issueCareRxMutation.isPending ? 'Issuing…' : 'Issue Care & Rx Packet'}
                </button>
              </div>
            </form>
          </div>
        </AccessibleModal>
      )}
    </div>
  )
}

interface TreatmentPlanCardProps {
  plan: TreatmentPlanRecord
  canMutate: boolean
  compact: boolean
  isAddingItem: boolean
  newItemPhase: number
  newItemTooth: string
  newItemCode: string
  newItemDesc: string
  newItemPeso: string
  onToggleAddItem: () => void
  onChangeNewItemPhase: (v: number) => void
  onChangeNewItemTooth: (v: string) => void
  onChangeNewItemCode: (v: string) => void
  onChangeNewItemDesc: (v: string) => void
  onChangeNewItemPeso: (v: string) => void
  onSubmitAddItem: () => void
  isSubmittingAddItem: boolean
  onApprove: () => void
  onSendConsent: () => void
  isSendingConsent: boolean
  consentSent: boolean
  onChangePlanStatus: (status: TreatmentPlanStatus) => void
  onArchivePlan: () => void
  onChangeItemStatus: (itemId: string, status: TreatmentItemStatus) => void
  onArchiveItem: (itemId: string) => void
  catalogProcedures: ClinicProcedureRecord[]
  onConvertCompletedToInvoice: () => void
  isConvertingToInvoice: boolean
}

function TreatmentPlanCard({
  plan,
  canMutate,
  compact,
  isAddingItem,
  newItemPhase,
  newItemTooth,
  newItemCode,
  newItemDesc,
  newItemPeso,
  onToggleAddItem,
  onChangeNewItemPhase,
  onChangeNewItemTooth,
  onChangeNewItemCode,
  onChangeNewItemDesc,
  onChangeNewItemPeso,
  onSubmitAddItem,
  isSubmittingAddItem,
  onApprove,
  onSendConsent,
  isSendingConsent,
  consentSent,
  onChangePlanStatus,
  onArchivePlan,
  onChangeItemStatus,
  onArchiveItem,
  catalogProcedures,
  onConvertCompletedToInvoice,
  isConvertingToInvoice,
}: TreatmentPlanCardProps) {
  // Group items by phase_number
  const itemsByPhase = new Map<number, TreatmentItemRecord[]>()
  for (const item of plan.items) {
    const list = itemsByPhase.get(item.phase_number) ?? []
    list.push(item)
    itemsByPhase.set(item.phase_number, list)
  }
  const sortedPhases = Array.from(itemsByPhase.entries()).sort(([a], [b]) => a - b)

  const canApprove =
    canMutate && (plan.status === 'draft' || plan.status === 'proposed')
  const unbilledCompletedCount = plan.items.filter(
    (item) => item.status === 'completed' && !item.billed_at,
  ).length

  return (
    <article className="rounded-xl border border-slate-200 bg-white p-4 space-y-3 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-slate-900">{plan.title}</h4>
            <span
              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${PLAN_STATUS_STYLES[plan.status]}`}
            >
              {PLAN_STATUS_LABELS[plan.status]}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-500">
            Created by {plan.created_by_name ?? 'Clinician'}
            {plan.approved_at
              ? ` · Approved ${new Date(plan.approved_at).toLocaleDateString('en-PH')}`
              : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="hc-font-mono tabular-nums rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-900">
            {formatPhpCentavos(plan.total_estimated_centavos)}
          </span>

          {canApprove && (
            <button
              type="button"
              onClick={onApprove}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              Approve
            </button>
          )}

          {unbilledCompletedCount > 0 && plan.status !== 'cancelled' && (
            <button
              type="button"
              disabled={isConvertingToInvoice}
              onClick={onConvertCompletedToInvoice}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              {isConvertingToInvoice
                ? 'Creating Invoice…'
                : `Convert Completed Items to Invoice (${unbilledCompletedCount})`}
            </button>
          )}

          <button
            type="button"
            disabled={isSendingConsent}
            onClick={onSendConsent}
            className="inline-flex items-center gap-1 rounded-lg border border-[var(--hc-outline)] bg-[var(--hc-primary-container)] px-2.5 py-1 text-xs font-semibold text-[var(--hc-on-primary-container)] hover:opacity-90 disabled:opacity-50"
          >
            <FileSignature className="h-3.5 w-3.5" aria-hidden="true" />
            {isSendingConsent ? 'Sending…' : consentSent ? 'Consent Sent ✓' : 'Send Consent'}
          </button>

          {canMutate && (
            <>
              <select
                aria-label={`Status for ${plan.title}`}
                value={plan.status}
                onChange={(e) => onChangePlanStatus(e.target.value as TreatmentPlanStatus)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs"
              >
                {Object.entries(PLAN_STATUS_LABELS).map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                title="Archive treatment plan (RA 9484 soft-delete)"
                aria-label={`Archive ${plan.title}`}
                onClick={onArchivePlan}
                className="rounded-lg border border-slate-200 p-1 text-slate-500 hover:bg-red-50 hover:text-red-700"
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </>
          )}
        </div>
      </div>

      {plan.notes && (
        <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">{plan.notes}</p>
      )}

      {/* Phased Procedures List */}
      {sortedPhases.length === 0 ? (
        <p className="text-xs italic text-slate-400">No procedures added to this plan yet.</p>
      ) : (
        <div className="space-y-2.5">
          {sortedPhases.map(([phaseNumber, phaseItems]) => {
            const phaseTotal = phaseItems.reduce(
              (acc, item) => (item.status === 'cancelled' ? acc : acc + item.estimated_cost_centavos),
              0,
            )
            return (
              <div
                key={phaseNumber}
                className="rounded-lg border border-slate-200 bg-slate-50/70 overflow-hidden"
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-100/80 px-3 py-1.5 text-xs font-semibold text-slate-800">
                  <span>Phase {phaseNumber}</span>
                  <span className="hc-font-mono tabular-nums">{formatPhpCentavos(phaseTotal)}</span>
                </div>
                <ul className="divide-y divide-slate-200/70">
                  {phaseItems.map((item) => (
                    <li
                      key={item.id}
                      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs ${
                        item.status === 'cancelled' ? 'opacity-60 line-through' : ''
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {item.tooth_fdi !== null && (
                          <span className="hc-font-mono tabular-nums rounded bg-teal-50 px-1.5 py-0.5 text-[11px] font-bold text-teal-800 ring-1 ring-teal-200">
                            #{item.tooth_fdi}
                          </span>
                        )}
                        {item.procedure_code && (
                          <span className="hc-font-mono tabular-nums rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                            {item.procedure_code}
                          </span>
                        )}
                        <span className="font-medium text-slate-900">{item.description}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {item.billed_at && (
                          <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 ring-1 ring-emerald-200">
                            Billed ✓
                          </span>
                        )}
                        <span className="hc-font-mono tabular-nums font-semibold text-slate-800">
                          {formatPhpCentavos(item.estimated_cost_centavos)}
                        </span>

                        {canMutate ? (
                          <>
                            <select
                              aria-label={`Item status for ${item.description}`}
                              value={item.status}
                              onChange={(e) =>
                                onChangeItemStatus(item.id, e.target.value as TreatmentItemStatus)
                              }
                              className="rounded border border-slate-300 bg-white px-1.5 py-0.5 text-[11px]"
                            >
                              {Object.entries(ITEM_STATUS_LABELS).map(([val, label]) => (
                                <option key={val} value={val}>
                                  {label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-label={`Archive ${item.description}`}
                              onClick={() => onArchiveItem(item.id)}
                              className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                            </button>
                          </>
                        ) : (
                          <span className="rounded bg-white px-2 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                            {ITEM_STATUS_LABELS[item.status]}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )
          })}
        </div>
      )}

      {/* Inline Add Item Controls */}
      {canMutate && !compact && (
        <div className="pt-1">
          {!isAddingItem ? (
            <button
              type="button"
              onClick={onToggleAddItem}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-900"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Procedure Item
            </button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                if (!newItemDesc.trim()) return
                onSubmitAddItem()
              }}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2"
            >
              {catalogProcedures.length > 0 && (
                <div>
                  <select
                    aria-label="Pick procedure from clinic catalog"
                    defaultValue=""
                    onChange={(e) => {
                      const picked = catalogProcedures.find((p) => p.id === e.target.value)
                      if (!picked) return
                      onChangeNewItemCode(picked.code ?? '')
                      onChangeNewItemDesc(picked.name)
                      onChangeNewItemPeso(centavosToPesoInput(picked.default_price_centavos))
                      e.target.value = ''
                    }}
                    className="w-full sm:w-auto rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
                  >
                    <option value="">Quick-fill from Clinic Fee Catalog…</option>
                    {catalogProcedures.map((proc) => (
                      <option key={proc.id} value={proc.id}>
                        {proc.code ? `[${proc.code}] ` : ''}
                        {proc.name} ({formatPhpCentavos(proc.default_price_centavos)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-12">
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={newItemPhase}
                  onChange={(e) => onChangeNewItemPhase(Number.parseInt(e.target.value || '1', 10))}
                  placeholder="Phase"
                  aria-label="New item phase"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-2"
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={newItemTooth}
                  onChange={(e) => onChangeNewItemTooth(e.target.value)}
                  placeholder="Tooth FDI"
                  aria-label="New item FDI tooth"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-2"
                />
                <input
                  type="text"
                  value={newItemCode}
                  onChange={(e) => onChangeNewItemCode(e.target.value)}
                  placeholder="Code"
                  aria-label="New item code"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-2"
                />
                <input
                  type="text"
                  required
                  value={newItemDesc}
                  onChange={(e) => onChangeNewItemDesc(e.target.value)}
                  placeholder="Procedure description *"
                  aria-label="New item description"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-4"
                />
                <input
                  type="text"
                  inputMode="decimal"
                  value={newItemPeso}
                  onChange={(e) => onChangeNewItemPeso(e.target.value)}
                  placeholder="PHP ₱"
                  aria-label="New item cost in PHP"
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs sm:col-span-2"
                />
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSubmittingAddItem}
                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                >
                  {isSubmittingAddItem ? 'Adding…' : 'Add Item'}
                </button>
                <button
                  type="button"
                  onClick={onToggleAddItem}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  )
}
