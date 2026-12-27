import { useState, type FormEvent } from 'react'
import { AlertCircle, ArrowDownCircle, ArrowUpCircle, X } from 'lucide-react'
import { ApiRequestError } from '../../lib/api'
import type { PatientRecord } from '../../types/api'
import {
  INVENTORY_CATEGORIES,
  phpInputToCentavos,
  type AdjustInventoryStockPayload,
  type CreateInventoryItemPayload,
  type CreateLabCasePayload,
  type InventoryCategory,
  type InventoryItemRecord,
} from './inventoryApi'

const VALID_FDI_TEETH = new Set<number>([
  11, 12, 13, 14, 15, 16, 17, 18,
  21, 22, 23, 24, 25, 26, 27, 28,
  31, 32, 33, 34, 35, 36, 37, 38,
  41, 42, 43, 44, 45, 46, 47, 48,
  51, 52, 53, 54, 55,
  61, 62, 63, 64, 65,
  71, 72, 73, 74, 75,
  81, 82, 83, 84, 85,
])

function extractErrorMessage(err: unknown): string {
  if (err instanceof ApiRequestError) {
    const firstFieldError = Object.values(err.errors).flat()[0]
    return firstFieldError || err.message
  }
  if (err instanceof Error) return err.message
  return 'An unexpected error occurred. Please try again.'
}

interface AddInventoryItemModalProps {
  isOpen: boolean
  isSubmitting: boolean
  onClose: () => void
  onSubmit: (payload: CreateInventoryItemPayload) => Promise<void>
}

export function AddInventoryItemModal({
  isOpen,
  isSubmitting,
  onClose,
  onSubmit,
}: AddInventoryItemModalProps) {
  const [name, setName] = useState('')
  const [sku, setSku] = useState('')
  const [category, setCategory] = useState<InventoryCategory>('consumable')
  const [unit, setUnit] = useState('pcs')
  const [quantityOnHand, setQuantityOnHand] = useState('0')
  const [reorderLevel, setReorderLevel] = useState('5')
  const [unitCostPhp, setUnitCostPhp] = useState('0.00')
  const [supplierName, setSupplierName] = useState('')
  const [expiresAt, setExpiresAt] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!isOpen) return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    if (!name.trim()) {
      setError('Item name is required.')
      return
    }

    const qty = Number.parseInt(quantityOnHand, 10)
    const reorder = Number.parseInt(reorderLevel, 10)
    if (!Number.isFinite(qty) || qty < 0) {
      setError('Quantity on hand must be 0 or greater.')
      return
    }
    if (!Number.isFinite(reorder) || reorder < 0) {
      setError('Reorder level must be 0 or greater.')
      return
    }

    try {
      await onSubmit({
        name: name.trim(),
        sku: sku.trim() || null,
        category,
        unit: unit.trim() || 'pcs',
        quantity_on_hand: qty,
        reorder_level: reorder,
        unit_cost_centavos: phpInputToCentavos(unitCostPhp),
        supplier_name: supplierName.trim() || null,
        expires_at: expiresAt || null,
        notes: notes.trim() || null,
      })
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 19, 15, 0.56)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-inventory-modal-title"
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-5 shadow-xl"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-on-surface)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              Clinic Inventory
            </p>
            <h3 id="add-inventory-modal-title" className="hc-font-display text-2xl font-bold">
              Add Inventory Item
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Inventory Item dialog"
            className="hc-btn-secondary inline-flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              color: 'var(--hc-on-error-bg)',
              borderColor: 'var(--hc-error)',
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="inv-name" className="block text-xs font-bold mb-1">
                Item Name <span style={{ color: 'var(--hc-error)' }}>*</span>
              </label>
              <input
                id="inv-name"
                type="text"
                required
                maxLength={160}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. 3M Filtek Z350 XT Composite Syringe (A2)"
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-sku" className="block text-xs font-bold mb-1">
                SKU / Code
              </label>
              <input
                id="inv-sku"
                type="text"
                maxLength={64}
                value={sku}
                onChange={(e) => setSku(e.target.value)}
                placeholder="e.g. COMP-A2-SYR"
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-category" className="block text-xs font-bold mb-1">
                Category <span style={{ color: 'var(--hc-error)' }}>*</span>
              </label>
              <select
                id="inv-category"
                value={category}
                onChange={(e) => setCategory(e.target.value as InventoryCategory)}
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                {INVENTORY_CATEGORIES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="inv-unit" className="block text-xs font-bold mb-1">
                Unit
              </label>
              <input
                id="inv-unit"
                type="text"
                maxLength={32}
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="pcs, box, syringe, bottle"
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-unit-cost" className="block text-xs font-bold mb-1">
                Unit Cost (PHP)
              </label>
              <input
                id="inv-unit-cost"
                type="number"
                min="0"
                step="0.01"
                value={unitCostPhp}
                onChange={(e) => setUnitCostPhp(e.target.value)}
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-qty" className="block text-xs font-bold mb-1">
                Opening Stock
              </label>
              <input
                id="inv-qty"
                type="number"
                min="0"
                step="1"
                value={quantityOnHand}
                onChange={(e) => setQuantityOnHand(e.target.value)}
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-reorder" className="block text-xs font-bold mb-1">
                Reorder Level
              </label>
              <input
                id="inv-reorder"
                type="number"
                min="0"
                step="1"
                value={reorderLevel}
                onChange={(e) => setReorderLevel(e.target.value)}
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-supplier" className="block text-xs font-bold mb-1">
                Supplier Name
              </label>
              <input
                id="inv-supplier"
                type="text"
                maxLength={160}
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="e.g. Manila Dental Supply Corp."
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="inv-expires" className="block text-xs font-bold mb-1">
                Expiry Date
              </label>
              <input
                id="inv-expires"
                type="date"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="inv-notes" className="block text-xs font-bold mb-1">
                Notes
              </label>
              <textarea
                id="inv-notes"
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Storage conditions, lot numbers, or clinical usage notes..."
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-60"
            >
              {isSubmitting ? 'Saving...' : 'Save Item'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

interface AdjustStockModalProps {
  item: InventoryItemRecord | null
  isSubmitting: boolean
  onClose: () => void
  onSubmit: (itemId: string, payload: AdjustInventoryStockPayload) => Promise<void>
}

export function AdjustStockModal({
  item,
  isSubmitting,
  onClose,
  onSubmit,
}: AdjustStockModalProps) {
  const [direction, setDirection] = useState<'restock' | 'consume'>('restock')
  const [quantity, setQuantity] = useState('1')
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!item) return null

  const parsedQty = Number.parseInt(quantity, 10)
  const safeQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0
  const signedDelta = direction === 'restock' ? safeQty : -safeQty
  const projectedStock = item.quantity_on_hand + signedDelta

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!item) return
    setError(null)

    if (!Number.isFinite(parsedQty) || parsedQty <= 0) {
      setError('Adjustment quantity must be a whole number greater than 0.')
      return
    }
    if (reason.trim().length < 2) {
      setError('Please enter a reason (at least 2 characters) for the audit log.')
      return
    }

    try {
      await onSubmit(item.id, {
        delta: signedDelta,
        reason: reason.trim(),
      })
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 19, 15, 0.56)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="adjust-stock-modal-title"
    >
      <div
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-5 shadow-xl"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-on-surface)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              Stock Ledger Adjustment
            </p>
            <h3 id="adjust-stock-modal-title" className="hc-font-display text-2xl font-bold leading-snug">
              {item.name}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Adjust Stock dialog"
            className="hc-btn-secondary inline-flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div
          className="grid grid-cols-2 gap-3 rounded-[12px] border p-3.5"
          style={{
            backgroundColor: 'var(--hc-surface-low)',
            borderColor: 'var(--hc-outline)',
          }}
        >
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--hc-on-muted)' }}>
              Current Stock
            </p>
            <p className="hc-font-mono text-lg font-bold">
              {item.quantity_on_hand} {item.unit}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--hc-on-muted)' }}>
              Projected After
            </p>
            <p
              className="hc-font-mono text-lg font-bold"
              style={{
                color: projectedStock < 0 ? 'var(--hc-error)' : 'var(--hc-on-surface)',
              }}
            >
              {projectedStock} {item.unit}
            </p>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              color: 'var(--hc-on-error-bg)',
              borderColor: 'var(--hc-error)',
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-2" role="group" aria-label="Adjustment direction">
            <button
              type="button"
              onClick={() => setDirection('restock')}
              data-active={direction === 'restock'}
              className="hc-pill-tab inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold"
            >
              <ArrowUpCircle className="h-4 w-4" aria-hidden="true" />
              Restock (+)
            </button>
            <button
              type="button"
              onClick={() => setDirection('consume')}
              data-active={direction === 'consume'}
              className="hc-pill-tab inline-flex items-center justify-center gap-1.5 rounded-full border px-3 py-2 text-xs font-bold"
            >
              <ArrowDownCircle className="h-4 w-4" aria-hidden="true" />
              Consume (-)
            </button>
          </div>

          <div>
            <label htmlFor="adjust-qty" className="block text-xs font-bold mb-1">
              Quantity ({item.unit}) <span style={{ color: 'var(--hc-error)' }}>*</span>
            </label>
            <input
              id="adjust-qty"
              type="number"
              min="1"
              step="1"
              required
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>

          <div>
            <label htmlFor="adjust-reason" className="block text-xs font-bold mb-1">
              Reason for Audit Log <span style={{ color: 'var(--hc-error)' }}>*</span>
            </label>
            <input
              id="adjust-reason"
              type="text"
              required
              minLength={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={
                direction === 'restock'
                  ? 'e.g. Delivery from Manila Dental Supply DR#4821'
                  : 'e.g. Chairside restorative procedure #16'
              }
              className="w-full rounded-[10px] border px-3 py-2 text-sm"
              style={{
                backgroundColor: 'var(--hc-surface-low)',
                borderColor: 'var(--hc-outline)',
                color: 'var(--hc-on-surface)',
              }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-60"
            >
              {isSubmitting
                ? 'Applying...'
                : direction === 'restock'
                  ? `Add +${safeQty}`
                  : `Deduct -${safeQty}`}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

interface CreateLabCaseModalProps {
  isOpen: boolean
  isSubmitting: boolean
  patients: PatientRecord[]
  isLoadingPatients: boolean
  onClose: () => void
  onSubmit: (payload: CreateLabCasePayload) => Promise<void>
}

export function CreateLabCaseModal({
  isOpen,
  isSubmitting,
  patients,
  isLoadingPatients,
  onClose,
  onSubmit,
}: CreateLabCaseModalProps) {
  const [patientId, setPatientId] = useState('')
  const [labName, setLabName] = useState('')
  const [caseType, setCaseType] = useState('')
  const [toothFdi, setToothFdi] = useState('')
  const [shade, setShade] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [labFeePhp, setLabFeePhp] = useState('0.00')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)

  if (!isOpen) return null

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)

    if (!patientId) {
      setError('Please select a clinic patient.')
      return
    }
    if (!labName.trim()) {
      setError('Dental lab name is required.')
      return
    }
    if (!caseType.trim()) {
      setError('Case type is required.')
      return
    }

    let parsedTooth: number | null = null
    if (toothFdi.trim()) {
      const candidate = Number.parseInt(toothFdi.trim(), 10)
      if (!VALID_FDI_TEETH.has(candidate)) {
        setError('Tooth FDI must be a valid ISO 3950 tooth number (11–48 permanent or 51–85 primary).')
        return
      }
      parsedTooth = candidate
    }

    try {
      await onSubmit({
        patient_id: patientId,
        lab_name: labName.trim(),
        case_type: caseType.trim(),
        tooth_fdi: parsedTooth,
        shade: shade.trim() || null,
        due_at: dueDate ? `${dueDate}T17:00:00Z` : null,
        lab_fee_centavos: phpInputToCentavos(labFeePhp),
        notes: notes.trim() || null,
      })
    } catch (err) {
      setError(extractErrorMessage(err))
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(23, 19, 15, 0.56)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-lab-case-modal-title"
    >
      <div
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-[16px] border p-5 sm:p-6 space-y-5 shadow-xl"
        style={{
          backgroundColor: 'var(--hc-card)',
          borderColor: 'var(--hc-outline)',
          color: 'var(--hc-on-surface)',
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider" style={{ color: 'var(--hc-on-muted)' }}>
              External Prosthetics &amp; Orthodontic Lab
            </p>
            <h3 id="create-lab-case-modal-title" className="hc-font-display text-2xl font-bold">
              New Dental Lab Case
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close New Dental Lab Case dialog"
            className="hc-btn-secondary inline-flex h-8 w-8 items-center justify-center rounded-full"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-[10px] border px-3.5 py-2.5 text-xs font-medium"
            style={{
              backgroundColor: 'var(--hc-error-bg)',
              color: 'var(--hc-on-error-bg)',
              borderColor: 'var(--hc-error)',
            }}
          >
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="lab-patient" className="block text-xs font-bold mb-1">
                Patient <span style={{ color: 'var(--hc-error)' }}>*</span>
              </label>
              <select
                id="lab-patient"
                required
                value={patientId}
                onChange={(e) => setPatientId(e.target.value)}
                disabled={isLoadingPatients}
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                <option value="">
                  {isLoadingPatients ? 'Loading clinic patients...' : 'Select a patient'}
                </option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.first_name} {p.last_name} ({p.phone})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="lab-name" className="block text-xs font-bold mb-1">
                Dental Lab Name <span style={{ color: 'var(--hc-error)' }}>*</span>
              </label>
              <input
                id="lab-name"
                type="text"
                required
                maxLength={160}
                value={labName}
                onChange={(e) => setLabName(e.target.value)}
                placeholder="e.g. Precision Dental Lab Makati"
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="lab-case-type" className="block text-xs font-bold mb-1">
                Case Type <span style={{ color: 'var(--hc-error)' }}>*</span>
              </label>
              <input
                id="lab-case-type"
                type="text"
                required
                maxLength={120}
                list="lab-case-type-suggestions"
                value={caseType}
                onChange={(e) => setCaseType(e.target.value)}
                placeholder="e.g. Zirconia Crown"
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
              <datalist id="lab-case-type-suggestions">
                <option value="Zirconia Crown" />
                <option value="Porcelain Fused to Metal Crown" />
                <option value="Clear Aligner" />
                <option value="Partial Denture" />
                <option value="Complete Denture" />
                <option value="Implant Abutment" />
                <option value="Porcelain Veneer" />
              </datalist>
            </div>

            <div>
              <label htmlFor="lab-tooth-fdi" className="block text-xs font-bold mb-1">
                Tooth (FDI, Optional)
              </label>
              <input
                id="lab-tooth-fdi"
                type="number"
                min="11"
                max="85"
                value={toothFdi}
                onChange={(e) => setToothFdi(e.target.value)}
                placeholder="e.g. 16"
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="lab-shade" className="block text-xs font-bold mb-1">
                Shade (Optional)
              </label>
              <input
                id="lab-shade"
                type="text"
                maxLength={32}
                value={shade}
                onChange={(e) => setShade(e.target.value)}
                placeholder="e.g. A2, B1, BL2"
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="lab-due-date" className="block text-xs font-bold mb-1">
                Due Date
              </label>
              <input
                id="lab-due-date"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div>
              <label htmlFor="lab-fee-php" className="block text-xs font-bold mb-1">
                Lab Fee (PHP)
              </label>
              <input
                id="lab-fee-php"
                type="number"
                min="0"
                step="0.01"
                value={labFeePhp}
                onChange={(e) => setLabFeePhp(e.target.value)}
                className="hc-font-mono w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="lab-notes" className="block text-xs font-bold mb-1">
                Lab Prescription Notes
              </label>
              <textarea
                id="lab-notes"
                rows={2}
                maxLength={2000}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Occlusal clearance, margin design, try-in instructions..."
                className="w-full rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="hc-btn-secondary rounded-full px-4 py-2 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="hc-btn-primary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-60"
            >
              {isSubmitting ? 'Creating...' : 'Create Lab Case'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
