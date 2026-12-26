import { describe, expect, it } from 'vitest'
import type { TaxStatus } from '../../../types/api'
import {
  calculatePhilippineBilling,
  centavosToPesoInput,
  formatPhpCentavos,
  parsePesoInputToCentavos,
} from '../billingMath'

describe('calculatePhilippineBilling', () => {
  it('computes non_vat standard with zero VAT and zero discount', () => {
    // PHP 1,500.00 = 150,000 centavos
    const result = calculatePhilippineBilling(150_000, 'non_vat', false)

    expect(result).toEqual({
      taxStatus: 'non_vat',
      isSeniorOrPwd: false,
      subtotalCentavos: 150_000,
      vatableSalesCentavos: 0,
      vatExemptSalesCentavos: 0,
      lessVatCentavos: 0,
      vatCentavos: 0,
      discountCentavos: 0,
      totalCentavos: 150_000,
    })
  })

  it('computes non_vat + SC/PWD 20% discount with zero VAT', () => {
    // PHP 1,500.00 -> 20% discount = PHP 300.00 -> total = PHP 1,200.00
    const result = calculatePhilippineBilling(150_000, 'non_vat', true)

    expect(result).toEqual({
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      subtotalCentavos: 150_000,
      vatableSalesCentavos: 0,
      vatExemptSalesCentavos: 0,
      lessVatCentavos: 0,
      vatCentavos: 0,
      discountCentavos: 30_000,
      totalCentavos: 120_000,
    })
  })

  it('computes vat_registered 12%-inclusive VAT breakdown for standard patients', () => {
    // Exact multiple of 1.12: PHP 1,120.00 -> VATable PHP 1,000.00 + VAT PHP 120.00
    const exact = calculatePhilippineBilling(112_000, 'vat_registered', false)
    expect(exact).toEqual({
      taxStatus: 'vat_registered',
      isSeniorOrPwd: false,
      subtotalCentavos: 112_000,
      vatableSalesCentavos: 100_000,
      vatExemptSalesCentavos: 0,
      lessVatCentavos: 0,
      vatCentavos: 12_000,
      discountCentavos: 0,
      totalCentavos: 112_000,
    })

    // Non-divisible amount: PHP 100.00 (10,000 centavos)
    // 10000 / 1.12 = 8928.5714... -> 8,929 centavos; VAT = 10,000 - 8,929 = 1,071 centavos
    const rounded = calculatePhilippineBilling(10_000, 'vat_registered', false)
    expect(rounded.vatableSalesCentavos).toBe(8_929)
    expect(rounded.vatCentavos).toBe(1_071)
    expect(rounded.totalCentavos).toBe(10_000)
    expect(rounded.vatableSalesCentavos + rounded.vatCentavos).toBe(rounded.subtotalCentavos)
  })

  it('computes vat_registered + RA 9994/10754 SC/PWD (12% VAT exemption before 20% discount)', () => {
    // Canonical example: PHP 1,120.00 VAT-inclusive fee
    // Step 1: Remove 12% VAT -> VAT-exempt sales PHP 1,000.00 (less VAT PHP 120.00)
    // Step 2: 20% discount on PHP 1,000.00 = PHP 200.00
    // Final total = PHP 800.00, VAT = PHP 0.00
    const exact = calculatePhilippineBilling(112_000, 'vat_registered', true)
    expect(exact).toEqual({
      taxStatus: 'vat_registered',
      isSeniorOrPwd: true,
      subtotalCentavos: 112_000,
      vatableSalesCentavos: 0,
      vatExemptSalesCentavos: 100_000,
      lessVatCentavos: 12_000,
      vatCentavos: 0,
      discountCentavos: 20_000,
      totalCentavos: 80_000,
    })

    // Non-divisible amount: PHP 100.00 (10,000 centavos)
    // Step 1: round(10000 / 1.12) = 8,929; less VAT = 1,071
    // Step 2: round(8929 * 0.20) = round(1785.8) = 1,786
    // Final total = 8,929 - 1,786 = 7,143 (PHP 71.43)
    const rounded = calculatePhilippineBilling(10_000, 'vat_registered', true)
    expect(rounded.vatExemptSalesCentavos).toBe(8_929)
    expect(rounded.lessVatCentavos).toBe(1_071)
    expect(rounded.vatCentavos).toBe(0)
    expect(rounded.discountCentavos).toBe(1_786)
    expect(rounded.totalCentavos).toBe(7_143)
  })

  it.each<{
    label: string
    subtotal: number
    taxStatus: TaxStatus
    isSeniorOrPwd: boolean
    expectedVat: number
    expectedDiscount: number
    expectedTotal: number
  }>([
    {
      label: 'zero non_vat standard',
      subtotal: 0,
      taxStatus: 'non_vat',
      isSeniorOrPwd: false,
      expectedVat: 0,
      expectedDiscount: 0,
      expectedTotal: 0,
    },
    {
      label: 'zero non_vat sc_pwd',
      subtotal: 0,
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 0,
      expectedTotal: 0,
    },
    {
      label: 'zero vat_registered standard',
      subtotal: 0,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: false,
      expectedVat: 0,
      expectedDiscount: 0,
      expectedTotal: 0,
    },
    {
      label: 'zero vat_registered sc_pwd',
      subtotal: 0,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 0,
      expectedTotal: 0,
    },
    {
      label: '1 centavo non_vat sc_pwd (0.2 -> 0)',
      subtotal: 1,
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 0,
      expectedTotal: 1,
    },
    {
      label: '2 centavos non_vat sc_pwd (0.4 -> 0)',
      subtotal: 2,
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 0,
      expectedTotal: 2,
    },
    {
      label: '3 centavos non_vat sc_pwd (0.6 -> 1)',
      subtotal: 3,
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 1,
      expectedTotal: 2,
    },
    {
      label: '4 centavos non_vat sc_pwd (0.8 -> 1)',
      subtotal: 4,
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 1,
      expectedTotal: 3,
    },
    {
      label: '14 centavos vat standard exact half (14/1.12 = 12.5 -> 13, vat=1)',
      subtotal: 14,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: false,
      expectedVat: 1,
      expectedDiscount: 0,
      expectedTotal: 14,
    },
    {
      label: '14 centavos vat sc_pwd exact half (13 * 0.2 = 2.6 -> 3, total=10)',
      subtotal: 14,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 3,
      expectedTotal: 10,
    },
    {
      label: '1999 centavos non_vat sc_pwd (399.8 -> 400)',
      subtotal: 1_999,
      taxStatus: 'non_vat',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 400,
      expectedTotal: 1_599,
    },
    {
      label: 'PHP 1,000.00 (100,000 centavos) vat standard',
      subtotal: 100_000,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: false,
      expectedVat: 10_714,
      expectedDiscount: 0,
      expectedTotal: 100_000,
    },
    {
      label: 'PHP 1,000.00 (100,000 centavos) vat sc_pwd',
      subtotal: 100_000,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 17_857,
      expectedTotal: 71_429,
    },
    {
      label: 'large value PHP 50M vat sc_pwd',
      subtotal: 5_000_000_000,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 892_857_143,
      expectedTotal: 3_571_428_571,
    },
    {
      label: 'large exact multiple PHP 112M vat standard',
      subtotal: 11_200_000_000,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: false,
      expectedVat: 1_200_000_000,
      expectedDiscount: 0,
      expectedTotal: 11_200_000_000,
    },
    {
      label: 'large exact multiple PHP 112M vat sc_pwd',
      subtotal: 11_200_000_000,
      taxStatus: 'vat_registered',
      isSeniorOrPwd: true,
      expectedVat: 0,
      expectedDiscount: 2_000_000_000,
      expectedTotal: 8_000_000_000,
    },
  ])(
    'matches backend centavo rounding for $label',
    ({ subtotal, taxStatus, isSeniorOrPwd, expectedVat, expectedDiscount, expectedTotal }) => {
      const result = calculatePhilippineBilling(subtotal, taxStatus, isSeniorOrPwd)
      expect(result.vatCentavos).toBe(expectedVat)
      expect(result.discountCentavos).toBe(expectedDiscount)
      expect(result.totalCentavos).toBe(expectedTotal)
    },
  )

  it('clamps negative subtotals safely to zero and truncates fractional centavos', () => {
    expect(calculatePhilippineBilling(-500, 'non_vat', false).totalCentavos).toBe(0)
    expect(calculatePhilippineBilling(-500, 'vat_registered', true).totalCentavos).toBe(0)
    expect(calculatePhilippineBilling(150_000.9, 'non_vat', true).totalCentavos).toBe(120_000)
  })

  it('aggregates multi-item line totals accurately for live receipt previews', () => {
    const items = [
      { quantity: 1, unitPricePeso: '1,500.00' }, // 150,000 centavos
      { quantity: 2, unitPricePeso: '2,050.00' }, // 410,000 centavos
    ]
    const subtotalCentavos = items.reduce(
      (sum, item) => sum + item.quantity * parsePesoInputToCentavos(item.unitPricePeso),
      0,
    )

    // Subtotal = 560,000 (PHP 5,600.00 = 5 * 112,000)
    expect(subtotalCentavos).toBe(560_000)

    const vatScPwd = calculatePhilippineBilling(subtotalCentavos, 'vat_registered', true)
    expect(vatScPwd.vatExemptSalesCentavos).toBe(500_000)
    expect(vatScPwd.lessVatCentavos).toBe(60_000)
    expect(vatScPwd.vatCentavos).toBe(0)
    expect(vatScPwd.discountCentavos).toBe(100_000)
    expect(vatScPwd.totalCentavos).toBe(400_000)
    expect(formatPhpCentavos(vatScPwd.totalCentavos)).toBe('₱4,000.00')
  })
})

describe('PHP peso formatting & input parsing helpers', () => {
  it('formats positive, zero, and negative centavos as PHP currency strings', () => {
    expect(formatPhpCentavos(0)).toBe('₱0.00')
    expect(formatPhpCentavos(5)).toBe('₱0.05')
    expect(formatPhpCentavos(123_456)).toBe('₱1,234.56')
    expect(formatPhpCentavos(1_000_000)).toBe('₱10,000.00')
    expect(formatPhpCentavos(-7_143)).toBe('-₱71.43')
  })

  it('parses decimal peso input strings into exact integer centavos', () => {
    expect(parsePesoInputToCentavos('1500')).toBe(150_000)
    expect(parsePesoInputToCentavos('1500.5')).toBe(150_050)
    expect(parsePesoInputToCentavos('1500.50')).toBe(150_050)
    expect(parsePesoInputToCentavos('₱1,250.75')).toBe(125_075)
    expect(parsePesoInputToCentavos('  0.05  ')).toBe(5)
    expect(parsePesoInputToCentavos('')).toBe(0)
    expect(parsePesoInputToCentavos('abc')).toBe(0)
    expect(parsePesoInputToCentavos('10.123')).toBe(0)
    expect(parsePesoInputToCentavos('-100')).toBe(0)
  })

  it('converts integer centavos back to fixed two-decimal peso input strings', () => {
    expect(centavosToPesoInput(0)).toBe('0.00')
    expect(centavosToPesoInput(5)).toBe('0.05')
    expect(centavosToPesoInput(150_050)).toBe('1500.50')
    expect(centavosToPesoInput(-250)).toBe('0.00')
  })
})
