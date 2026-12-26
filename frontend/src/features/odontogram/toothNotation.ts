import type {
  OdontogramConditionCode,
  OdontogramNotationLabels,
  OdontogramSurface,
  ToothNotationSystem,
} from '../../types/api'

export const PERMANENT_UPPER_RIGHT = [18, 17, 16, 15, 14, 13, 12, 11] as const
export const PERMANENT_UPPER_LEFT = [21, 22, 23, 24, 25, 26, 27, 28] as const
export const PERMANENT_LOWER_RIGHT = [48, 47, 46, 45, 44, 43, 42, 41] as const
export const PERMANENT_LOWER_LEFT = [31, 32, 33, 34, 35, 36, 37, 38] as const

export const PRIMARY_UPPER_RIGHT = [55, 54, 53, 52, 51] as const
export const PRIMARY_UPPER_LEFT = [61, 62, 63, 64, 65] as const
export const PRIMARY_LOWER_RIGHT = [85, 84, 83, 82, 81] as const
export const PRIMARY_LOWER_LEFT = [71, 72, 73, 74, 75] as const

const FDI_TO_UNIVERSAL: Record<number, string> = {
  18: '1', 17: '2', 16: '3', 15: '4', 14: '5', 13: '6', 12: '7', 11: '8',
  21: '9', 22: '10', 23: '11', 24: '12', 25: '13', 26: '14', 27: '15', 28: '16',
  38: '17', 37: '18', 36: '19', 35: '20', 34: '21', 33: '22', 32: '23', 31: '24',
  41: '25', 42: '26', 43: '27', 44: '28', 45: '29', 46: '30', 47: '31', 48: '32',
  55: 'A', 54: 'B', 53: 'C', 52: 'D', 51: 'E',
  61: 'F', 62: 'G', 63: 'H', 64: 'I', 65: 'J',
  75: 'K', 74: 'L', 73: 'M', 72: 'N', 71: 'O',
  81: 'P', 82: 'Q', 83: 'R', 84: 'S', 85: 'T',
}

const PRIMARY_LETTERS: Record<number, string> = {
  1: 'A',
  2: 'B',
  3: 'C',
  4: 'D',
  5: 'E',
}

const QUADRANT_PREFIX: Record<number, string> = {
  1: 'UR',
  2: 'UL',
  3: 'LL',
  4: 'LR',
  5: 'UR',
  6: 'UL',
  7: 'LL',
  8: 'LR',
}

export interface ConditionMeta {
  code: OdontogramConditionCode
  label: string
  shortLabel: string
  fill: string
  badgeBg: string
  badgeText: string
  defaultWholeTooth?: boolean
}

export const ODONTOGRAM_CONDITIONS: ConditionMeta[] = [
  {
    code: 'caries',
    label: 'Caries',
    shortLabel: 'Car',
    fill: '#EF4444',
    badgeBg: 'bg-red-100',
    badgeText: 'text-red-800',
  },
  {
    code: 'composite_filling',
    label: 'Composite Filling',
    shortLabel: 'Comp',
    fill: '#3B82F6',
    badgeBg: 'bg-blue-100',
    badgeText: 'text-blue-800',
  },
  {
    code: 'amalgam_filling',
    label: 'Amalgam Filling',
    shortLabel: 'Amg',
    fill: '#475569',
    badgeBg: 'bg-slate-200',
    badgeText: 'text-slate-800',
  },
  {
    code: 'crown',
    label: 'Crown',
    shortLabel: 'Crn',
    fill: '#F59E0B',
    badgeBg: 'bg-amber-100',
    badgeText: 'text-amber-900',
    defaultWholeTooth: true,
  },
  {
    code: 'root_canal',
    label: 'Root Canal (RCT)',
    shortLabel: 'RCT',
    fill: '#8B5CF6',
    badgeBg: 'bg-violet-100',
    badgeText: 'text-violet-800',
    defaultWholeTooth: true,
  },
  {
    code: 'sealant',
    label: 'Sealant',
    shortLabel: 'Seal',
    fill: '#10B981',
    badgeBg: 'bg-emerald-100',
    badgeText: 'text-emerald-800',
  },
  {
    code: 'missing',
    label: 'Missing Tooth',
    shortLabel: 'Miss',
    fill: '#1E293B',
    badgeBg: 'bg-slate-800',
    badgeText: 'text-white',
    defaultWholeTooth: true,
  },
  {
    code: 'extraction_indicated',
    label: 'Extraction Indicated',
    shortLabel: 'Ext',
    fill: '#BE123C',
    badgeBg: 'bg-rose-100',
    badgeText: 'text-rose-800',
    defaultWholeTooth: true,
  },
  {
    code: 'implant',
    label: 'Implant',
    shortLabel: 'Imp',
    fill: '#6366F1',
    badgeBg: 'bg-indigo-100',
    badgeText: 'text-indigo-800',
    defaultWholeTooth: true,
  },
  {
    code: 'fracture',
    label: 'Fracture',
    shortLabel: 'Fx',
    fill: '#EA580C',
    badgeBg: 'bg-orange-100',
    badgeText: 'text-orange-800',
  },
  {
    code: 'healthy',
    label: 'Healthy / Sound',
    shortLabel: 'OK',
    fill: '#F8FAFC',
    badgeBg: 'bg-teal-50',
    badgeText: 'text-teal-800',
  },
]

export const CONDITION_BY_CODE: Record<OdontogramConditionCode, ConditionMeta> =
  ODONTOGRAM_CONDITIONS.reduce(
    (acc, item) => {
      acc[item.code] = item
      return acc
    },
    {} as Record<OdontogramConditionCode, ConditionMeta>,
  )

export const SURFACE_LABELS: Record<OdontogramSurface, string> = {
  occlusal: 'Occlusal / Incisal',
  mesial: 'Mesial',
  distal: 'Distal',
  buccal: 'Buccal / Facial',
  lingual: 'Lingual / Palatal',
  whole: 'Whole Tooth',
}

export const ORDERED_SURFACES: OdontogramSurface[] = [
  'occlusal',
  'mesial',
  'distal',
  'buccal',
  'lingual',
  'whole',
]

export function getToothNotationLabels(toothFdi: number): OdontogramNotationLabels {
  const quadrant = Math.floor(toothFdi / 10)
  const position = toothFdi % 10
  const isPrimary = quadrant >= 5
  const token = isPrimary ? (PRIMARY_LETTERS[position] ?? String(position)) : String(position)
  const prefix = QUADRANT_PREFIX[quadrant] ?? 'UR'

  let palmerSymbol = `${token}┘`
  if (quadrant === 2 || quadrant === 6) palmerSymbol = `└${token}`
  else if (quadrant === 3 || quadrant === 7) palmerSymbol = `┌${token}`
  else if (quadrant === 4 || quadrant === 8) palmerSymbol = `${token}┐`

  return {
    fdi: String(toothFdi),
    universal: FDI_TO_UNIVERSAL[toothFdi] ?? String(toothFdi),
    palmer: `${prefix}${token}`,
    palmer_symbol: palmerSymbol,
    dentition: isPrimary ? 'primary' : 'permanent',
  }
}

export function formatToothLabel(toothFdi: number, notation: ToothNotationSystem): string {
  const labels = getToothNotationLabels(toothFdi)
  if (notation === 'universal') return labels.universal
  if (notation === 'palmer') return labels.palmer_symbol
  return labels.fdi
}

export interface QuadrantSurfaceMap {
  top: Exclude<OdontogramSurface, 'whole'>
  bottom: Exclude<OdontogramSurface, 'whole'>
  left: Exclude<OdontogramSurface, 'whole'>
  right: Exclude<OdontogramSurface, 'whole'>
  center: 'occlusal'
}

/**
 * Anatomically accurate 5-surface mapping for standard dentist-facing chart perspective:
 * - Upper arch (Q1, Q2, Q5, Q6): top = buccal, bottom = lingual
 * - Lower arch (Q3, Q4, Q7, Q8): top = lingual, bottom = buccal
 * - Patient's Right side (Q1, Q4, Q5, Q8 — viewer's left): right (midline) = mesial, left = distal
 * - Patient's Left side (Q2, Q3, Q6, Q7 — viewer's right): left (midline) = mesial, right = distal
 */
export function getQuadrantSurfaceLayout(toothFdi: number): QuadrantSurfaceMap {
  const quadrant = Math.floor(toothFdi / 10)
  const isUpper = quadrant === 1 || quadrant === 2 || quadrant === 5 || quadrant === 6
  const isPatientRight = quadrant === 1 || quadrant === 4 || quadrant === 5 || quadrant === 8

  return {
    top: isUpper ? 'buccal' : 'lingual',
    bottom: isUpper ? 'lingual' : 'buccal',
    left: isPatientRight ? 'distal' : 'mesial',
    right: isPatientRight ? 'mesial' : 'distal',
    center: 'occlusal',
  }
}
