import type { TaxStatus } from '../../types/api'

export interface BillingPreviewBreakdown {
  taxStatus: TaxStatus
  isSeniorOrPwd: boolean
  subtotalCentavos: number
  vatableSalesCentavos: number
  vatExemptSalesCentavos: number
  lessVatCentavos: number
  vatCentavos: number
  discountCentavos: number
  totalCentavos: number
}

/**
 * Exact half-up integer division matching PhilippineBillingCalculator::roundDivideByOnePointTwelve
 * ($amount / 1.12 == $amount * 25 / 28).
 */
function roundDivideByOnePointTwelve(amountCentavos: number): number {
  const safe = Math.max(0, Math.trunc(amountCentavos))
  const quotient = Math.floor(safe / 28)
  const remainder = safe % 28
  return quotient * 25 + Math.floor((remainder * 25 + 14) / 28)
}

/**
 * Exact half-up integer division matching PhilippineBillingCalculator::roundTwentyPercent
 * ($amount * 0.20 == $amount / 5).
 */
function roundTwentyPercent(amountCentavos: number): number {
  const safe = Math.max(0, Math.trunc(amountCentavos))
  const quotient = Math.floor(safe / 5)
  const remainder = safe % 5
  return quotient + (remainder >= 3 ? 1 : 0)
}

/**
 * Exact integer centavo mirror of backend `PhilippineBillingCalculator`.
 * Keeps live receipt previews 100% consistent with server-persisted BIR / SC-PWD totals.
 */
export function calculatePhilippineBilling(
  subtotalCentavos: number,
  taxStatus: TaxStatus,
  isSeniorOrPwd: boolean,
): BillingPreviewBreakdown {
  const subtotal = Math.max(0, Math.trunc(subtotalCentavos))

  if (taxStatus === 'non_vat') {
    if (!isSeniorOrPwd) {
      return {
        taxStatus,
        isSeniorOrPwd: false,
        subtotalCentavos: subtotal,
        vatableSalesCentavos: 0,
        vatExemptSalesCentavos: 0,
        lessVatCentavos: 0,
        vatCentavos: 0,
        discountCentavos: 0,
        totalCentavos: subtotal,
      }
    }

    const discountCentavos = roundTwentyPercent(subtotal)
    return {
      taxStatus,
      isSeniorOrPwd: true,
      subtotalCentavos: subtotal,
      vatableSalesCentavos: 0,
      vatExemptSalesCentavos: 0,
      lessVatCentavos: 0,
      vatCentavos: 0,
      discountCentavos,
      totalCentavos: subtotal - discountCentavos,
    }
  }

  // VAT-registered (12% VAT-inclusive clinic fee)
  if (!isSeniorOrPwd) {
    const vatableSalesCentavos = roundDivideByOnePointTwelve(subtotal)
    const vatCentavos = subtotal - vatableSalesCentavos
    return {
      taxStatus,
      isSeniorOrPwd: false,
      subtotalCentavos: subtotal,
      vatableSalesCentavos,
      vatExemptSalesCentavos: 0,
      lessVatCentavos: 0,
      vatCentavos,
      discountCentavos: 0,
      totalCentavos: subtotal,
    }
  }

  // VAT-registered + Senior Citizen (RA 9994) / PWD (RA 10754)
  const vatExemptSalesCentavos = roundDivideByOnePointTwelve(subtotal)
  const lessVatCentavos = subtotal - vatExemptSalesCentavos
  const discountCentavos = roundTwentyPercent(vatExemptSalesCentavos)
  const totalCentavos = vatExemptSalesCentavos - discountCentavos

  return {
    taxStatus,
    isSeniorOrPwd: true,
    subtotalCentavos: subtotal,
    vatableSalesCentavos: 0,
    vatExemptSalesCentavos,
    lessVatCentavos,
    vatCentavos: 0,
    discountCentavos,
    totalCentavos,
  }
}

/**
 * Formats integer centavos as Philippine Peso (`₱1,234.56`) without floating-point error.
 */
export function formatPhpCentavos(centavos: number): string {
  const negative = centavos < 0
  const abs = Math.abs(Math.trunc(centavos))
  const pesos = Math.floor(abs / 100)
  const cents = abs % 100
  const pesosFormatted = pesos.toLocaleString('en-PH')
  return `${negative ? '-' : ''}₱${pesosFormatted}.${String(cents).padStart(2, '0')}`
}

/**
 * Parses a decimal peso input string (e.g. `"1500.50"`, `"1,250"`) into exact integer centavos.
 */
export function parsePesoInputToCentavos(raw: string): number {
  const cleaned = raw.replace(/[,₱\s]/g, '').trim()
  if (!cleaned) return 0
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(cleaned)
  if (!match) return 0
  const whole = Number.parseInt(match[1], 10)
  const frac = (match[2] ?? '').padEnd(2, '0')
  const cents = Number.parseInt(frac || '0', 10)
  return whole * 100 + cents
}

export function centavosToPesoInput(centavos: number): string {
  const abs = Math.max(0, Math.trunc(centavos))
  const pesos = Math.floor(abs / 100)
  const cents = abs % 100
  return `${pesos}.${String(cents).padStart(2, '0')}`
}
