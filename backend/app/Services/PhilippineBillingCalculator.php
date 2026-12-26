<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\Invoice;
use InvalidArgumentException;

/**
 * Exact integer centavo calculator for Philippine BIR VAT / Non-VAT and
 * Senior Citizen (RA 9994) / PWD (RA 10754) billing rules.
 *
 * All clinic service fees are treated as VAT-inclusive when the clinic is
 * `vat_registered`, matching standard Philippine dental clinic pricing.
 *
 * Exact half-up integer arithmetic is used throughout (no floating-point
 * rounding drift even on large peso totals):
 * - Dividing by 1.12 == multiplying by 25 / 28:
 *     q = intdiv(n, 28), r = n % 28 => q * 25 + intdiv(r * 25 + 14, 28)
 * - Taking 20% discount == dividing by 5:
 *     q = intdiv(n, 5), r = n % 5 => q + (r >= 3 ? 1 : 0)
 */
class PhilippineBillingCalculator
{
    public const TAX_STATUS_NON_VAT = Invoice::TAX_STATUS_NON_VAT;

    public const TAX_STATUS_VAT_REGISTERED = Invoice::TAX_STATUS_VAT_REGISTERED;

    /**
     * Calculate exact BIR & SC/PWD centavo breakdown from an integer subtotal.
     */
    public function calculate(
        int $subtotalCentavos,
        string $taxStatus,
        bool $isSeniorOrPwd = false,
    ): BillingCalculationResult {
        if ($subtotalCentavos < 0) {
            throw new InvalidArgumentException('Subtotal centavos must be zero or positive.');
        }

        if (! in_array($taxStatus, [self::TAX_STATUS_NON_VAT, self::TAX_STATUS_VAT_REGISTERED], true)) {
            throw new InvalidArgumentException("Unsupported tax status: {$taxStatus}");
        }

        if ($taxStatus === self::TAX_STATUS_NON_VAT) {
            if (! $isSeniorOrPwd) {
                return new BillingCalculationResult(
                    taxStatus: $taxStatus,
                    isSeniorOrPwd: false,
                    subtotalCentavos: $subtotalCentavos,
                    vatableSalesCentavos: 0,
                    vatExemptSalesCentavos: 0,
                    lessVatCentavos: 0,
                    vatCentavos: 0,
                    discountCentavos: 0,
                    totalCentavos: $subtotalCentavos,
                );
            }

            $discountCentavos = $this->roundTwentyPercent($subtotalCentavos);
            $totalCentavos = $subtotalCentavos - $discountCentavos;

            return new BillingCalculationResult(
                taxStatus: $taxStatus,
                isSeniorOrPwd: true,
                subtotalCentavos: $subtotalCentavos,
                vatableSalesCentavos: 0,
                vatExemptSalesCentavos: 0,
                lessVatCentavos: 0,
                vatCentavos: 0,
                discountCentavos: $discountCentavos,
                totalCentavos: $totalCentavos,
            );
        }

        // VAT-registered (12% VAT-inclusive clinic pricing)
        if (! $isSeniorOrPwd) {
            $vatableSalesCentavos = $this->roundDivideByOnePointTwelve($subtotalCentavos);
            $vatCentavos = $subtotalCentavos - $vatableSalesCentavos;

            return new BillingCalculationResult(
                taxStatus: $taxStatus,
                isSeniorOrPwd: false,
                subtotalCentavos: $subtotalCentavos,
                vatableSalesCentavos: $vatableSalesCentavos,
                vatExemptSalesCentavos: 0,
                lessVatCentavos: 0,
                vatCentavos: $vatCentavos,
                discountCentavos: 0,
                totalCentavos: $subtotalCentavos,
            );
        }

        // VAT-registered + Senior Citizen (RA 9994) / PWD (RA 10754):
        // Step 1: Exempt from 12% VAT -> remove embedded 12% VAT first
        $vatExemptSalesCentavos = $this->roundDivideByOnePointTwelve($subtotalCentavos);
        $lessVatCentavos = $subtotalCentavos - $vatExemptSalesCentavos;
        // Step 2: Apply statutory 20% discount to the VAT-exempt amount
        $discountCentavos = $this->roundTwentyPercent($vatExemptSalesCentavos);
        $totalCentavos = $vatExemptSalesCentavos - $discountCentavos;

        return new BillingCalculationResult(
            taxStatus: $taxStatus,
            isSeniorOrPwd: true,
            subtotalCentavos: $subtotalCentavos,
            vatableSalesCentavos: 0,
            vatExemptSalesCentavos: $vatExemptSalesCentavos,
            lessVatCentavos: $lessVatCentavos,
            vatCentavos: 0,
            discountCentavos: $discountCentavos,
            totalCentavos: $totalCentavos,
        );
    }

    /**
     * Compute line totals and full BIR/SC-PWD breakdown from invoice line items.
     *
     * @param  list<array{description: string, quantity: int, unit_price_centavos: int}>  $items
     * @return array{
     *     items: list<array{description: string, quantity: int, unit_price_centavos: int, line_total_centavos: int}>,
     *     calculation: BillingCalculationResult
     * }
     */
    public function calculateFromLineItems(
        array $items,
        string $taxStatus,
        bool $isSeniorOrPwd = false,
    ): array {
        if ($items === []) {
            throw new InvalidArgumentException('At least one invoice line item is required.');
        }

        $normalizedItems = [];
        $subtotalCentavos = 0;

        foreach ($items as $item) {
            $quantity = (int) $item['quantity'];
            $unitPriceCentavos = (int) $item['unit_price_centavos'];

            if ($quantity < 1) {
                throw new InvalidArgumentException('Line item quantity must be at least 1.');
            }
            if ($unitPriceCentavos < 0) {
                throw new InvalidArgumentException('Line item unit price must be zero or positive.');
            }

            $lineTotalCentavos = $quantity * $unitPriceCentavos;
            $subtotalCentavos += $lineTotalCentavos;

            $normalizedItems[] = [
                'description' => trim((string) $item['description']),
                'quantity' => $quantity,
                'unit_price_centavos' => $unitPriceCentavos,
                'line_total_centavos' => $lineTotalCentavos,
            ];
        }

        return [
            'items' => $normalizedItems,
            'calculation' => $this->calculate($subtotalCentavos, $taxStatus, $isSeniorOrPwd),
        ];
    }

    /**
     * Exact half-up rounding of ($amount / 1.12) == ($amount * 25 / 28) without overflow or floats.
     */
    private function roundDivideByOnePointTwelve(int $amountCentavos): int
    {
        $quotient = intdiv($amountCentavos, 28);
        $remainder = $amountCentavos % 28;

        return ($quotient * 25) + intdiv(($remainder * 25) + 14, 28);
    }

    /**
     * Exact half-up rounding of ($amount * 0.20) == ($amount / 5) without overflow or floats.
     */
    private function roundTwentyPercent(int $amountCentavos): int
    {
        $quotient = intdiv($amountCentavos, 5);
        $remainder = $amountCentavos % 5;

        return $quotient + ($remainder >= 3 ? 1 : 0);
    }
}
