import type {
  OdontogramConditionCode,
  OdontogramSurface,
  ToothNotationSystem,
} from '../../types/api'
import {
  CONDITION_BY_CODE,
  SURFACE_LABELS,
  formatToothLabel,
  getQuadrantSurfaceLayout,
  getToothNotationLabels,
} from './toothNotation'

export type ToothSurfaceState = Partial<Record<OdontogramSurface, OdontogramConditionCode>>

interface ToothSurfaceDiagramProps {
  toothFdi: number
  notation: ToothNotationSystem
  surfaceConditions: ToothSurfaceState
  selectedToothFdi: number | null
  selectedSurface: OdontogramSurface | null
  hasPendingSync?: boolean
  onSelect: (toothFdi: number, surface: OdontogramSurface) => void
}

const DEFAULT_SURFACE_FILL = 'var(--hc-card, #FFFFFF)'

/**
 * Interactive 5-Surface Dental Tooth SVG Glyph.
 * Renders anatomically oriented Buccal, Lingual, Mesial, Distal trapezoids + Occlusal center square
 * plus whole-tooth visual overlays (Missing X, Crown frame, Root Canal marker, Implant badge).
 */
export function ToothSurfaceDiagram({
  toothFdi,
  notation,
  surfaceConditions,
  selectedToothFdi,
  selectedSurface,
  hasPendingSync = false,
  onSelect,
}: ToothSurfaceDiagramProps) {
  const layout = getQuadrantSurfaceLayout(toothFdi)
  const labels = getToothNotationLabels(toothFdi)
  const displayLabel = formatToothLabel(toothFdi, notation)
  const isToothSelected = selectedToothFdi === toothFdi
  const wholeCondition = surfaceConditions.whole

  const fillFor = (surface: Exclude<OdontogramSurface, 'whole'>): string => {
    const code = surfaceConditions[surface]
    if (!code) return DEFAULT_SURFACE_FILL
    return CONDITION_BY_CODE[code]?.fill ?? DEFAULT_SURFACE_FILL
  }

  const isSurfaceSelected = (surface: OdontogramSurface): boolean =>
    isToothSelected && selectedSurface === surface

  const strokeFor = (surface: Exclude<OdontogramSurface, 'whole'>): string =>
    isSurfaceSelected(surface)
      ? 'var(--hc-primary, #00288E)'
      : 'var(--hc-outline-strong, #64748B)'

  const strokeWidthFor = (surface: Exclude<OdontogramSurface, 'whole'>): number =>
    isSurfaceSelected(surface) ? 5 : 2

  const ariaFor = (surface: OdontogramSurface): string => {
    const condition = surfaceConditions[surface]
    const conditionLabel = condition ? CONDITION_BY_CODE[condition]?.label ?? condition : 'No finding'
    return `Tooth ${displayLabel} (FDI ${labels.fdi}) — ${SURFACE_LABELS[surface]}: ${conditionLabel}`
  }

  const isMissing = wholeCondition === 'missing'
  const isExtraction = wholeCondition === 'extraction_indicated'
  const isCrown = wholeCondition === 'crown'
  const isRootCanal = wholeCondition === 'root_canal'
  const isImplant = wholeCondition === 'implant'

  const archIsUpper = Math.floor(toothFdi / 10) === 1 ||
    Math.floor(toothFdi / 10) === 2 ||
    Math.floor(toothFdi / 10) === 5 ||
    Math.floor(toothFdi / 10) === 6

  const labelButton = (
    <button
      type="button"
      onClick={() => onSelect(toothFdi, 'whole')}
      title={`Select whole tooth ${displayLabel} (FDI ${labels.fdi} / Universal ${labels.universal} / Palmer ${labels.palmer})`}
      aria-label={ariaFor('whole')}
      className={`hc-font-mono tabular-nums relative rounded px-1 py-0.5 text-[11px] font-bold leading-none transition ${
        isSurfaceSelected('whole')
          ? 'bg-slate-900 text-white'
          : isToothSelected
            ? 'bg-teal-100 text-teal-900'
            : 'text-slate-700 hover:bg-slate-200'
      }`}
    >
      {displayLabel}
      {hasPendingSync && (
        <span
          title="Queued offline for sync"
          className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-500 align-top"
        />
      )}
    </button>
  )

  return (
    <div
      className={`flex flex-col items-center gap-1 rounded-lg p-1 transition ${
        isToothSelected ? 'bg-slate-100 ring-2 ring-slate-900/80' : 'hover:bg-slate-50'
      }`}
    >
      {archIsUpper && labelButton}

      <svg
        viewBox="0 0 100 100"
        className={`h-10 w-10 sm:h-11 sm:w-11 select-none ${isMissing ? 'opacity-55' : ''}`}
        role="group"
        aria-label={`5-surface chart for tooth ${displayLabel}`}
      >
        {/* Crown / Implant outer frame */}
        {isCrown && (
          <rect
            x="2"
            y="2"
            width="96"
            height="96"
            rx="10"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="6"
          />
        )}
        {isImplant && (
          <rect
            x="2"
            y="2"
            width="96"
            height="96"
            rx="10"
            fill="none"
            stroke="#6366F1"
            strokeWidth="6"
            strokeDasharray="8 4"
          />
        )}

        {/* Top trapezoid */}
        <polygon
          points="8,8 92,8 70,30 30,30"
          fill={fillFor(layout.top)}
          stroke={strokeFor(layout.top)}
          strokeWidth={strokeWidthFor(layout.top)}
          className="cursor-pointer transition-opacity hover:opacity-80"
          role="button"
          tabIndex={0}
          aria-label={ariaFor(layout.top)}
          onClick={() => onSelect(toothFdi, layout.top)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(toothFdi, layout.top)
            }
          }}
        >
          <title>{ariaFor(layout.top)}</title>
        </polygon>

        {/* Bottom trapezoid */}
        <polygon
          points="30,70 70,70 92,92 8,92"
          fill={fillFor(layout.bottom)}
          stroke={strokeFor(layout.bottom)}
          strokeWidth={strokeWidthFor(layout.bottom)}
          className="cursor-pointer transition-opacity hover:opacity-80"
          role="button"
          tabIndex={0}
          aria-label={ariaFor(layout.bottom)}
          onClick={() => onSelect(toothFdi, layout.bottom)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(toothFdi, layout.bottom)
            }
          }}
        >
          <title>{ariaFor(layout.bottom)}</title>
        </polygon>

        {/* Left trapezoid */}
        <polygon
          points="8,8 30,30 30,70 8,92"
          fill={fillFor(layout.left)}
          stroke={strokeFor(layout.left)}
          strokeWidth={strokeWidthFor(layout.left)}
          className="cursor-pointer transition-opacity hover:opacity-80"
          role="button"
          tabIndex={0}
          aria-label={ariaFor(layout.left)}
          onClick={() => onSelect(toothFdi, layout.left)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(toothFdi, layout.left)
            }
          }}
        >
          <title>{ariaFor(layout.left)}</title>
        </polygon>

        {/* Right trapezoid */}
        <polygon
          points="92,8 92,92 70,70 70,30"
          fill={fillFor(layout.right)}
          stroke={strokeFor(layout.right)}
          strokeWidth={strokeWidthFor(layout.right)}
          className="cursor-pointer transition-opacity hover:opacity-80"
          role="button"
          tabIndex={0}
          aria-label={ariaFor(layout.right)}
          onClick={() => onSelect(toothFdi, layout.right)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(toothFdi, layout.right)
            }
          }}
        >
          <title>{ariaFor(layout.right)}</title>
        </polygon>

        {/* Center square — Occlusal / Incisal */}
        <rect
          x="30"
          y="30"
          width="40"
          height="40"
          fill={fillFor(layout.center)}
          stroke={strokeFor(layout.center)}
          strokeWidth={strokeWidthFor(layout.center)}
          className="cursor-pointer transition-opacity hover:opacity-80"
          role="button"
          tabIndex={0}
          aria-label={ariaFor(layout.center)}
          onClick={() => onSelect(toothFdi, layout.center)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              onSelect(toothFdi, layout.center)
            }
          }}
        >
          <title>{ariaFor(layout.center)}</title>
        </rect>

        {/* Whole-tooth clinical markers */}
        {isRootCanal && (
          <circle
            cx="50"
            cy="50"
            r="12"
            fill="#8B5CF6"
            stroke="#FFFFFF"
            strokeWidth="3"
            className="pointer-events-none"
          />
        )}

        {(isMissing || isExtraction) && (
          <g className="pointer-events-none">
            <line
              x1="12"
              y1="12"
              x2="88"
              y2="88"
              stroke={isExtraction ? '#BE123C' : '#0F172A'}
              strokeWidth="8"
              strokeLinecap="round"
            />
            <line
              x1="88"
              y1="12"
              x2="12"
              y2="88"
              stroke={isExtraction ? '#BE123C' : '#0F172A'}
              strokeWidth="8"
              strokeLinecap="round"
            />
          </g>
        )}
      </svg>

      {!archIsUpper && labelButton}
    </div>
  )
}
