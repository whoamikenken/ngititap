import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FlaskConical,
  Package,
  Plus,
  Search,
  SlidersHorizontal,
} from 'lucide-react'
import { ApiRequestError, fetchPatients } from '../../lib/api'
import type { WorkspaceModuleViewProps } from '../workspace/workspaceTypes'
import {
  INVENTORY_CATEGORIES,
  LAB_CASE_STATUSES,
  adjustInventoryStock,
  archiveInventoryItem,
  archiveLabCase,
  createInventoryItem,
  createLabCase,
  fetchInventoryItems,
  fetchLabCases,
  formatPhpFromCentavos,
  formatShortDate,
  transitionLabCaseStatus,
  type AdjustInventoryStockPayload,
  type CreateInventoryItemPayload,
  type CreateLabCasePayload,
  type InventoryCategory,
  type InventoryItemRecord,
  type LabCaseRecord,
  type LabCaseStatus,
  type TransitionLabCaseStatusPayload,
} from './inventoryApi'
import {
  AddInventoryItemModal,
  AdjustStockModal,
  CreateLabCaseModal,
} from './InventoryModals'

type SubTab = 'inventory' | 'lab-cases'

function getLabStatusStyle(status: LabCaseStatus): { bg: string; color: string } {
  switch (status) {
    case 'ordered':
      return { bg: 'var(--hc-secondary-container)', color: 'var(--hc-on-secondary-container)' }
    case 'in_production':
      return { bg: 'var(--hc-primary-container)', color: 'var(--hc-on-primary-container)' }
    case 'received':
      return { bg: 'var(--hc-warning-bg)', color: 'var(--hc-on-warning-bg)' }
    case 'delivered':
      return { bg: 'var(--hc-success-bg)', color: 'var(--hc-on-success-bg)' }
    case 'cancelled':
      return { bg: 'var(--hc-error-bg)', color: 'var(--hc-on-error-bg)' }
  }
}

function formatLabStatusLabel(status: LabCaseStatus): string {
  switch (status) {
    case 'ordered':
      return 'Ordered'
    case 'in_production':
      return 'In Production'
    case 'received':
      return 'Received'
    case 'delivered':
      return 'Delivered'
    case 'cancelled':
      return 'Cancelled'
  }
}

function getNextTransitions(
  status: LabCaseStatus,
): { next: TransitionLabCaseStatusPayload['status']; label: string; isCancel?: boolean }[] {
  switch (status) {
    case 'ordered':
      return [
        { next: 'in_production', label: 'Start Production' },
        { next: 'received', label: 'Mark Received' },
        { next: 'cancelled', label: 'Cancel', isCancel: true },
      ]
    case 'in_production':
      return [
        { next: 'received', label: 'Mark Received' },
        { next: 'cancelled', label: 'Cancel', isCancel: true },
      ]
    case 'received':
      return [
        { next: 'delivered', label: 'Mark Delivered' },
        { next: 'cancelled', label: 'Cancel', isCancel: true },
      ]
    case 'delivered':
    case 'cancelled':
      return []
  }
}

function formatApiError(err: unknown): string {
  if (err instanceof ApiRequestError) return err.message
  if (err instanceof Error) return err.message
  return 'Request failed. Please try again.'
}

export function InventoryLabView({
  token,
  clinicSlug,
  clinicName,
}: WorkspaceModuleViewProps) {
  const queryClient = useQueryClient()
  const [activeSubTab, setActiveSubTab] = useState<SubTab>('inventory')

  // Inventory filters & modals
  const [invSearch, setInvSearch] = useState('')
  const [invCategory, setInvCategory] = useState<InventoryCategory | 'all'>('all')
  const [lowStockOnly, setLowStockOnly] = useState(false)
  const [showAddItemModal, setShowAddItemModal] = useState(false)
  const [adjustTarget, setAdjustTarget] = useState<InventoryItemRecord | null>(null)

  // Lab case filters & modal
  const [labSearch, setLabSearch] = useState('')
  const [labStatusFilter, setLabStatusFilter] = useState<LabCaseStatus | 'all'>('all')
  const [showCreateLabModal, setShowCreateLabModal] = useState(false)

  // Feedback banner
  const [banner, setBanner] = useState<{ kind: 'success' | 'error'; message: string } | null>(null)

  const inventoryQuery = useQuery({
    queryKey: ['inventory', clinicSlug, { q: invSearch, category: invCategory, lowStockOnly }],
    queryFn: () =>
      fetchInventoryItems(token, clinicSlug, {
        q: invSearch,
        category: invCategory,
        low_stock: lowStockOnly,
      }),
    enabled: Boolean(token && clinicSlug),
  })

  const labCasesQuery = useQuery({
    queryKey: ['lab-cases', clinicSlug, { q: labSearch, status: labStatusFilter }],
    queryFn: () =>
      fetchLabCases(token, clinicSlug, {
        q: labSearch,
        status: labStatusFilter,
      }),
    enabled: Boolean(token && clinicSlug),
  })

  const patientsQuery = useQuery({
    queryKey: ['patients', clinicSlug, 'lab-case-select'],
    queryFn: () => fetchPatients(token, clinicSlug),
    enabled: Boolean(token && clinicSlug && showCreateLabModal),
  })

  const createItemMutation = useMutation({
    mutationFn: (payload: CreateInventoryItemPayload) =>
      createInventoryItem(token, clinicSlug, payload),
    onSuccess: (res) => {
      setShowAddItemModal(false)
      setBanner({ kind: 'success', message: res.message || 'Inventory item created.' })
      void queryClient.invalidateQueries({ queryKey: ['inventory', clinicSlug] })
    },
  })

  const adjustStockMutation = useMutation({
    mutationFn: ({ itemId, payload }: { itemId: string; payload: AdjustInventoryStockPayload }) =>
      adjustInventoryStock(token, clinicSlug, itemId, payload),
    onSuccess: (res) => {
      setAdjustTarget(null)
      setBanner({
        kind: 'success',
        message: `${res.item.name} stock updated to ${res.item.quantity_on_hand} ${res.item.unit}.`,
      })
      void queryClient.invalidateQueries({ queryKey: ['inventory', clinicSlug] })
    },
  })

  const archiveItemMutation = useMutation({
    mutationFn: (itemId: string) => archiveInventoryItem(token, clinicSlug, itemId),
    onSuccess: (res) => {
      setBanner({ kind: 'success', message: res.message || 'Inventory item archived.' })
      void queryClient.invalidateQueries({ queryKey: ['inventory', clinicSlug] })
    },
    onError: (err) => {
      setBanner({ kind: 'error', message: formatApiError(err) })
    },
  })

  const createLabMutation = useMutation({
    mutationFn: (payload: CreateLabCasePayload) => createLabCase(token, clinicSlug, payload),
    onSuccess: (res) => {
      setShowCreateLabModal(false)
      setBanner({ kind: 'success', message: res.message || 'Lab case created.' })
      void queryClient.invalidateQueries({ queryKey: ['lab-cases', clinicSlug] })
    },
  })

  const transitionLabMutation = useMutation({
    mutationFn: ({
      caseId,
      payload,
    }: {
      caseId: string
      payload: TransitionLabCaseStatusPayload
    }) => transitionLabCaseStatus(token, clinicSlug, caseId, payload),
    onSuccess: (res) => {
      setBanner({ kind: 'success', message: res.message || 'Lab case status updated.' })
      void queryClient.invalidateQueries({ queryKey: ['lab-cases', clinicSlug] })
    },
    onError: (err) => {
      setBanner({ kind: 'error', message: formatApiError(err) })
    },
  })

  const archiveLabMutation = useMutation({
    mutationFn: (caseId: string) => archiveLabCase(token, clinicSlug, caseId),
    onSuccess: (res) => {
      setBanner({ kind: 'success', message: res.message || 'Lab case archived.' })
      void queryClient.invalidateQueries({ queryKey: ['lab-cases', clinicSlug] })
    },
    onError: (err) => {
      setBanner({ kind: 'error', message: formatApiError(err) })
    },
  })

  const inventoryItems = inventoryQuery.data?.data ?? []
  const inventoryMeta = inventoryQuery.data?.meta ?? {
    total: 0,
    low_stock_count: 0,
    total_value_centavos: 0,
  }

  const labCases = labCasesQuery.data?.data ?? []
  const labMeta = labCasesQuery.data?.meta ?? {
    total: 0,
    active_count: 0,
    overdue_count: 0,
  }

  return (
    <div className="mt-6 space-y-5">
      {/* Header & Dual-Tab Pill Switcher */}
      <section
        className="rounded-[16px] border p-5 sm:p-6 space-y-4"
        style={{
          backgroundColor: 'var(--hc-surface-low)',
          borderColor: 'var(--hc-outline)',
        }}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold"
                style={{
                  backgroundColor: 'var(--hc-primary-container)',
                  color: 'var(--hc-on-primary-container)',
                }}
              >
                <Package className="h-3.5 w-3.5" aria-hidden="true" />
                Inventory &amp; Dental Lab
              </span>
              <span className="hc-font-mono text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                {clinicName}
              </span>
            </div>
            <h2
              className="hc-font-display text-2xl sm:text-3xl font-bold leading-tight"
              style={{ color: 'var(--hc-on-surface)' }}
            >
              Consumables, Stock Ledger &amp; Prosthetic Lab Cases
            </h2>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            role="tablist"
            aria-label="Inventory and Lab sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'inventory'}
              data-active={activeSubTab === 'inventory'}
              onClick={() => {
                setActiveSubTab('inventory')
                setBanner(null)
              }}
              className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold"
            >
              <Package className="h-3.5 w-3.5" aria-hidden="true" />
              Inventory &amp; Stock
              {inventoryMeta.low_stock_count > 0 && (
                <span
                  className="hc-font-mono rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--hc-warning-bg)',
                    color: 'var(--hc-on-warning-bg)',
                  }}
                >
                  {inventoryMeta.low_stock_count}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeSubTab === 'lab-cases'}
              data-active={activeSubTab === 'lab-cases'}
              onClick={() => {
                setActiveSubTab('lab-cases')
                setBanner(null)
              }}
              className="hc-pill-tab inline-flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-bold"
            >
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              Dental Lab Cases
              {labMeta.overdue_count > 0 && (
                <span
                  className="hc-font-mono rounded-full px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: 'var(--hc-error-bg)',
                    color: 'var(--hc-on-error-bg)',
                  }}
                >
                  {labMeta.overdue_count}
                </span>
              )}
            </button>
          </div>
        </div>
      </section>

      {banner && (
        <div
          role={banner.kind === 'error' ? 'alert' : 'status'}
          className="flex items-center justify-between gap-3 rounded-[12px] border px-4 py-3 text-xs font-medium"
          style={{
            backgroundColor:
              banner.kind === 'error' ? 'var(--hc-error-bg)' : 'var(--hc-success-bg)',
            color:
              banner.kind === 'error' ? 'var(--hc-on-error-bg)' : 'var(--hc-on-success-bg)',
            borderColor: banner.kind === 'error' ? 'var(--hc-error)' : 'var(--hc-success)',
          }}
        >
          <span className="inline-flex items-center gap-2">
            {banner.kind === 'error' ? (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            {banner.message}
          </span>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-bold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {activeSubTab === 'inventory' ? (
        <div className="space-y-5">
          {/* Inventory KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="hc-card p-5 space-y-1">
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Total SKUs
              </p>
              <p
                className="hc-font-display text-3xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {inventoryMeta.total}
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Active clinic items tracked
              </p>
            </div>

            <div
              className="rounded-[16px] border p-5 space-y-1"
              style={{
                backgroundColor:
                  inventoryMeta.low_stock_count > 0 ? 'var(--hc-warning-bg)' : 'var(--hc-card)',
                borderColor:
                  inventoryMeta.low_stock_count > 0 ? 'var(--hc-warning)' : 'var(--hc-outline)',
              }}
            >
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{
                  color:
                    inventoryMeta.low_stock_count > 0
                      ? 'var(--hc-on-warning-bg)'
                      : 'var(--hc-on-muted)',
                }}
              >
                Low-Stock Alerts
              </p>
              <p
                className="hc-font-display text-3xl font-bold"
                style={{
                  color:
                    inventoryMeta.low_stock_count > 0
                      ? 'var(--hc-on-warning-bg)'
                      : 'var(--hc-on-surface)',
                }}
              >
                {inventoryMeta.low_stock_count}
              </p>
              <p
                className="text-xs"
                style={{
                  color:
                    inventoryMeta.low_stock_count > 0
                      ? 'var(--hc-on-warning-bg)'
                      : 'var(--hc-on-muted)',
                }}
              >
                At or below reorder threshold
              </p>
            </div>

            <div className="hc-card p-5 space-y-1">
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Total Valuation
              </p>
              <p
                className="hc-font-mono text-2xl sm:text-3xl font-bold break-words"
                style={{ color: 'var(--hc-primary)' }}
              >
                {formatPhpFromCentavos(inventoryMeta.total_value_centavos)}
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                On-hand stock value (PHP)
              </p>
            </div>
          </div>

          {/* Inventory Filter & Action Bar */}
          <div className="hc-card p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center flex-1 min-w-0">
              <div className="relative flex-1 min-w-0 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--hc-on-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search inventory items"
                  value={invSearch}
                  onChange={(e) => setInvSearch(e.target.value)}
                  placeholder="Search SKU, item, supplier..."
                  className="w-full rounded-[10px] border pl-9 pr-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>

              <select
                aria-label="Filter by category"
                value={invCategory}
                onChange={(e) => setInvCategory(e.target.value as InventoryCategory | 'all')}
                className="rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                <option value="all">All Categories</option>
                {INVENTORY_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>

              <label
                className="inline-flex items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-bold cursor-pointer select-none"
                style={{
                  backgroundColor: lowStockOnly ? 'var(--hc-warning-bg)' : 'var(--hc-surface-low)',
                  color: lowStockOnly ? 'var(--hc-on-warning-bg)' : 'var(--hc-on-surface)',
                  borderColor: lowStockOnly ? 'var(--hc-warning)' : 'var(--hc-outline)',
                }}
              >
                <input
                  type="checkbox"
                  checked={lowStockOnly}
                  onChange={(e) => setLowStockOnly(e.target.checked)}
                  className="h-3.5 w-3.5"
                />
                Low stock only
              </label>
            </div>

            <button
              type="button"
              onClick={() => setShowAddItemModal(true)}
              className="hc-btn-primary inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              Add Item
            </button>
          </div>

          {/* Inventory List */}
          {inventoryQuery.isLoading ? (
            <div className="hc-card p-8 text-center text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Loading clinic inventory...
            </div>
          ) : inventoryQuery.isError ? (
            <div
              role="alert"
              className="rounded-[16px] border p-6 text-sm"
              style={{
                backgroundColor: 'var(--hc-error-bg)',
                color: 'var(--hc-on-error-bg)',
                borderColor: 'var(--hc-error)',
              }}
            >
              {formatApiError(inventoryQuery.error)}
            </div>
          ) : inventoryItems.length === 0 ? (
            <div className="hc-card p-8 text-center space-y-2">
              <p className="hc-font-display text-xl font-bold">No inventory items found</p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Adjust your filters or add a new dental consumable, instrument, or medication SKU.
              </p>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="hidden lg:block hc-card overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-sm">
                    <thead>
                      <tr
                        className="border-b text-[11px] font-bold uppercase tracking-wider"
                        style={{
                          backgroundColor: 'var(--hc-surface-low)',
                          borderColor: 'var(--hc-outline)',
                          color: 'var(--hc-on-muted)',
                        }}
                      >
                        <th className="px-4 py-3">Item / SKU</th>
                        <th className="px-4 py-3">Category</th>
                        <th className="px-4 py-3">On Hand</th>
                        <th className="px-4 py-3">Unit Cost / Value</th>
                        <th className="px-4 py-3">Expiry</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--hc-outline)' }}>
                      {inventoryItems.map((item) => (
                        <tr
                          key={item.id}
                          style={{ borderColor: 'var(--hc-outline)' }}
                        >
                          <td className="px-4 py-3.5 align-top">
                            <p className="font-bold" style={{ color: 'var(--hc-on-surface)' }}>
                              {item.name}
                            </p>
                            <div
                              className="mt-0.5 flex flex-wrap items-center gap-2 text-xs"
                              style={{ color: 'var(--hc-on-muted)' }}
                            >
                              {item.sku && <span className="hc-font-mono">{item.sku}</span>}
                              {item.supplier_name && <span>· {item.supplier_name}</span>}
                            </div>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <span
                              className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold capitalize"
                              style={{
                                backgroundColor: 'var(--hc-secondary-container)',
                                color: 'var(--hc-on-secondary-container)',
                              }}
                            >
                              {item.category}
                            </span>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="hc-font-mono font-bold">
                                {item.quantity_on_hand} {item.unit}
                              </span>
                              {item.is_low_stock && (
                                <span
                                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                                  style={{
                                    backgroundColor: 'var(--hc-warning-bg)',
                                    color: 'var(--hc-on-warning-bg)',
                                  }}
                                >
                                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                                  Low Stock
                                </span>
                              )}
                            </div>
                            <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                              Reorder ≤ {item.reorder_level}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top">
                            <p className="hc-font-mono font-bold">
                              {formatPhpFromCentavos(item.total_value_centavos)}
                            </p>
                            <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                              {formatPhpFromCentavos(item.unit_cost_centavos)} / {item.unit}
                            </p>
                          </td>
                          <td className="px-4 py-3.5 align-top hc-font-mono text-xs">
                            {formatShortDate(item.expires_at)}
                          </td>
                          <td className="px-4 py-3.5 align-top text-right">
                            <div className="inline-flex items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setAdjustTarget(item)}
                                className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                              >
                                <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                                Adjust Stock
                              </button>
                              <button
                                type="button"
                                onClick={() => archiveItemMutation.mutate(item.id)}
                                disabled={archiveItemMutation.isPending}
                                aria-label={`Archive ${item.name}`}
                                className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                                style={{ color: 'var(--hc-error)' }}
                              >
                                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                                Archive
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Mobile Stacked Cards (Zero horizontal overflow at 390px) */}
              <div className="lg:hidden space-y-3">
                {inventoryItems.map((item) => (
                  <article key={item.id} className="hc-card p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-bold text-sm leading-snug break-words">{item.name}</h3>
                        <p className="hc-font-mono text-[11px] mt-0.5 break-all" style={{ color: 'var(--hc-on-muted)' }}>
                          {item.sku || 'No SKU'} · {item.category}
                        </p>
                      </div>
                      {item.is_low_stock && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold shrink-0"
                          style={{
                            backgroundColor: 'var(--hc-warning-bg)',
                            color: 'var(--hc-on-warning-bg)',
                          }}
                        >
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Low Stock
                        </span>
                      )}
                    </div>

                    <div
                      className="grid grid-cols-2 gap-2 rounded-[10px] border p-2.5 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-surface-low)',
                        borderColor: 'var(--hc-outline)',
                      }}
                    >
                      <div>
                        <span className="block text-[10px] uppercase font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                          Stock
                        </span>
                        <span className="hc-font-mono font-bold">
                          {item.quantity_on_hand} {item.unit}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[10px] uppercase font-bold" style={{ color: 'var(--hc-on-muted)' }}>
                          Valuation
                        </span>
                        <span className="hc-font-mono font-bold">
                          {formatPhpFromCentavos(item.total_value_centavos)}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setAdjustTarget(item)}
                        className="hc-btn-secondary inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
                        Adjust Stock
                      </button>
                      <button
                        type="button"
                        onClick={() => archiveItemMutation.mutate(item.id)}
                        disabled={archiveItemMutation.isPending}
                        className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{ color: 'var(--hc-error)' }}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          {/* Dental Lab Cases KPI Cards */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="hc-card p-5 space-y-1">
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Total Cases
              </p>
              <p
                className="hc-font-display text-3xl font-bold"
                style={{ color: 'var(--hc-on-surface)' }}
              >
                {labMeta.total}
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                External dental lab orders
              </p>
            </div>

            <div className="hc-card p-5 space-y-1">
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{ color: 'var(--hc-on-muted)' }}
              >
                Active In-Lab
              </p>
              <p
                className="hc-font-display text-3xl font-bold"
                style={{ color: 'var(--hc-primary)' }}
              >
                {labMeta.active_count}
              </p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Ordered, in production, or received
              </p>
            </div>

            <div
              className="rounded-[16px] border p-5 space-y-1"
              style={{
                backgroundColor:
                  labMeta.overdue_count > 0 ? 'var(--hc-error-bg)' : 'var(--hc-card)',
                borderColor:
                  labMeta.overdue_count > 0 ? 'var(--hc-error)' : 'var(--hc-outline)',
              }}
            >
              <p
                className="text-xs font-bold uppercase tracking-wider"
                style={{
                  color:
                    labMeta.overdue_count > 0 ? 'var(--hc-on-error-bg)' : 'var(--hc-on-muted)',
                }}
              >
                Overdue Cases
              </p>
              <p
                className="hc-font-display text-3xl font-bold"
                style={{
                  color:
                    labMeta.overdue_count > 0 ? 'var(--hc-on-error-bg)' : 'var(--hc-on-surface)',
                }}
              >
                {labMeta.overdue_count}
              </p>
              <p
                className="text-xs"
                style={{
                  color:
                    labMeta.overdue_count > 0 ? 'var(--hc-on-error-bg)' : 'var(--hc-on-muted)',
                }}
              >
                Past due date while still in lab
              </p>
            </div>
          </div>

          {/* Lab Cases Filter & Action Bar */}
          <div className="hc-card p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center flex-1 min-w-0">
              <div className="relative flex-1 min-w-0 sm:max-w-xs">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
                  style={{ color: 'var(--hc-on-muted)' }}
                  aria-hidden="true"
                />
                <input
                  type="search"
                  aria-label="Search lab cases"
                  value={labSearch}
                  onChange={(e) => setLabSearch(e.target.value)}
                  placeholder="Search lab, case type, patient..."
                  className="w-full rounded-[10px] border pl-9 pr-3 py-2 text-sm"
                  style={{
                    backgroundColor: 'var(--hc-surface-low)',
                    borderColor: 'var(--hc-outline)',
                    color: 'var(--hc-on-surface)',
                  }}
                />
              </div>

              <select
                aria-label="Filter lab cases by status"
                value={labStatusFilter}
                onChange={(e) => setLabStatusFilter(e.target.value as LabCaseStatus | 'all')}
                className="rounded-[10px] border px-3 py-2 text-sm"
                style={{
                  backgroundColor: 'var(--hc-surface-low)',
                  borderColor: 'var(--hc-outline)',
                  color: 'var(--hc-on-surface)',
                }}
              >
                <option value="all">All Statuses</option>
                {LAB_CASE_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setShowCreateLabModal(true)}
              className="hc-btn-primary inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-2 text-xs font-bold shrink-0"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New Lab Case
            </button>
          </div>

          {/* Lab Cases List */}
          {labCasesQuery.isLoading ? (
            <div className="hc-card p-8 text-center text-sm" style={{ color: 'var(--hc-on-muted)' }}>
              Loading dental lab cases...
            </div>
          ) : labCasesQuery.isError ? (
            <div
              role="alert"
              className="rounded-[16px] border p-6 text-sm"
              style={{
                backgroundColor: 'var(--hc-error-bg)',
                color: 'var(--hc-on-error-bg)',
                borderColor: 'var(--hc-error)',
              }}
            >
              {formatApiError(labCasesQuery.error)}
            </div>
          ) : labCases.length === 0 ? (
            <div className="hc-card p-8 text-center space-y-2">
              <p className="hc-font-display text-xl font-bold">No dental lab cases found</p>
              <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                Create a lab case to track crowns, aligners, dentures, and implant prosthetics.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {labCases.map((labCase: LabCaseRecord) => {
                const statusStyle = getLabStatusStyle(labCase.status)
                const transitions = getNextTransitions(labCase.status)
                const patientLabel = labCase.patient
                  ? `${labCase.patient.first_name} ${labCase.patient.last_name}`
                  : 'Unknown Patient'

                return (
                  <article key={labCase.id} className="hc-card p-4 sm:p-5 space-y-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="hc-font-display text-xl font-bold leading-snug">
                            {labCase.case_type}
                          </h3>
                          <span
                            className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                            style={{
                              backgroundColor: statusStyle.bg,
                              color: statusStyle.color,
                            }}
                          >
                            {formatLabStatusLabel(labCase.status)}
                          </span>
                          {labCase.is_overdue && (
                            <span
                              className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                              style={{
                                backgroundColor: 'var(--hc-error-bg)',
                                color: 'var(--hc-on-error-bg)',
                              }}
                            >
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                              Overdue
                            </span>
                          )}
                        </div>
                        <p className="text-xs" style={{ color: 'var(--hc-on-muted)' }}>
                          <strong>{patientLabel}</strong>
                          {labCase.patient?.phone ? ` (${labCase.patient.phone})` : ''} · Lab:{' '}
                          <strong>{labCase.lab_name}</strong>
                        </p>
                      </div>

                      <div className="text-left sm:text-right">
                        <p className="hc-font-mono text-base font-bold" style={{ color: 'var(--hc-primary)' }}>
                          {formatPhpFromCentavos(labCase.lab_fee_centavos)}
                        </p>
                        <p className="hc-font-mono text-[11px]" style={{ color: 'var(--hc-on-muted)' }}>
                          Due {formatShortDate(labCase.due_at)}
                        </p>
                      </div>
                    </div>

                    <div
                      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[10px] border px-3.5 py-2 text-xs"
                      style={{
                        backgroundColor: 'var(--hc-surface-low)',
                        borderColor: 'var(--hc-outline)',
                      }}
                    >
                      <span>
                        <strong style={{ color: 'var(--hc-on-muted)' }}>Tooth:</strong>{' '}
                        <span className="hc-font-mono">
                          {labCase.tooth_fdi ? `#${labCase.tooth_fdi}` : '—'}
                        </span>
                      </span>
                      <span>
                        <strong style={{ color: 'var(--hc-on-muted)' }}>Shade:</strong>{' '}
                        <span className="hc-font-mono">{labCase.shade || '—'}</span>
                      </span>
                      {labCase.dentist?.name && (
                        <span>
                          <strong style={{ color: 'var(--hc-on-muted)' }}>Dentist:</strong>{' '}
                          {labCase.dentist.name}
                        </span>
                      )}
                    </div>

                    {labCase.notes && (
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--hc-on-muted)' }}>
                        {labCase.notes}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {transitions.map((t) => (
                          <button
                            key={t.next}
                            type="button"
                            disabled={transitionLabMutation.isPending}
                            onClick={() =>
                              transitionLabMutation.mutate({
                                caseId: labCase.id,
                                payload: { status: t.next },
                              })
                            }
                            className={
                              t.isCancel
                                ? 'hc-btn-secondary rounded-full px-3 py-1.5 text-xs font-bold'
                                : 'hc-btn-primary rounded-full px-3 py-1.5 text-xs font-bold'
                            }
                            style={t.isCancel ? { color: 'var(--hc-error)' } : undefined}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={archiveLabMutation.isPending}
                        onClick={() => archiveLabMutation.mutate(labCase.id)}
                        aria-label={`Archive ${labCase.case_type} for ${patientLabel}`}
                        className="hc-btn-secondary inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs font-bold"
                        style={{ color: 'var(--hc-error)' }}
                      >
                        <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                        Archive
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      )}

      {/* Modals */}
      {showAddItemModal && (
        <AddInventoryItemModal
          isOpen={showAddItemModal}
          isSubmitting={createItemMutation.isPending}
          onClose={() => setShowAddItemModal(false)}
          onSubmit={async (payload) => {
            await createItemMutation.mutateAsync(payload)
          }}
        />
      )}

      {adjustTarget && (
        <AdjustStockModal
          key={adjustTarget.id}
          item={adjustTarget}
          isSubmitting={adjustStockMutation.isPending}
          onClose={() => setAdjustTarget(null)}
          onSubmit={async (itemId, payload) => {
            await adjustStockMutation.mutateAsync({ itemId, payload })
          }}
        />
      )}

      {showCreateLabModal && (
        <CreateLabCaseModal
          isOpen={showCreateLabModal}
          isSubmitting={createLabMutation.isPending}
          patients={patientsQuery.data?.data ?? []}
          isLoadingPatients={patientsQuery.isLoading}
          onClose={() => setShowCreateLabModal(false)}
          onSubmit={async (payload) => {
            await createLabMutation.mutateAsync(payload)
          }}
        />
      )}
    </div>
  )
}
