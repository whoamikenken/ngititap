<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Services\PhilippineBillingCalculator;
use InvalidArgumentException;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

class PhilippineBillingCalculatorTest extends TestCase
{
    private PhilippineBillingCalculator $calculator;

    protected function setUp(): void
    {
        parent::setUp();
        $this->calculator = new PhilippineBillingCalculator;
    }

    public function test_non_vat_standard_applies_zero_vat_and_zero_discount(): void
    {
        // PHP 1,500.00 = 150,000 centavos
        $result = $this->calculator->calculate(150_000, 'non_vat', false);

        $this->assertSame('non_vat', $result->taxStatus);
        $this->assertFalse($result->isSeniorOrPwd);
        $this->assertSame(150_000, $result->subtotalCentavos);
        $this->assertSame(0, $result->vatableSalesCentavos);
        $this->assertSame(0, $result->vatExemptSalesCentavos);
        $this->assertSame(0, $result->lessVatCentavos);
        $this->assertSame(0, $result->vatCentavos);
        $this->assertSame(0, $result->discountCentavos);
        $this->assertSame(150_000, $result->totalCentavos);
    }

    public function test_non_vat_senior_or_pwd_applies_exact_20_percent_discount_with_zero_vat(): void
    {
        // PHP 1,500.00 -> 20% discount = PHP 300.00 -> total = PHP 1,200.00
        $result = $this->calculator->calculate(150_000, 'non_vat', true);

        $this->assertSame(150_000, $result->subtotalCentavos);
        $this->assertSame(0, $result->vatCentavos);
        $this->assertSame(30_000, $result->discountCentavos);
        $this->assertSame(120_000, $result->totalCentavos);
    }

    public function test_vat_registered_standard_extracts_12_percent_vat_from_inclusive_clinic_fee(): void
    {
        // Exact multiple of 1.12: PHP 1,120.00 -> VATable PHP 1,000.00 + VAT PHP 120.00 = PHP 1,120.00
        $exact = $this->calculator->calculate(112_000, 'vat_registered', false);

        $this->assertSame(112_000, $exact->subtotalCentavos);
        $this->assertSame(100_000, $exact->vatableSalesCentavos);
        $this->assertSame(0, $exact->vatExemptSalesCentavos);
        $this->assertSame(12_000, $exact->vatCentavos);
        $this->assertSame(0, $exact->discountCentavos);
        $this->assertSame(112_000, $exact->totalCentavos);

        // Non-divisible amount: PHP 100.00 (10,000 centavos)
        // 10000 / 1.12 = 8928.5714... -> 8929 centavos; VAT = 10000 - 8929 = 1071 centavos
        $rounded = $this->calculator->calculate(10_000, 'vat_registered', false);

        $this->assertSame(8_929, $rounded->vatableSalesCentavos);
        $this->assertSame(1_071, $rounded->vatCentavos);
        $this->assertSame(10_000, $rounded->totalCentavos);
        $this->assertSame($rounded->subtotalCentavos, $rounded->vatableSalesCentavos + $rounded->vatCentavos);
    }

    public function test_vat_registered_senior_or_pwd_removes_12_percent_vat_before_20_percent_discount(): void
    {
        // RA 9994 / RA 10754 canonical example: PHP 1,120.00 VAT-inclusive fee
        // Step 1: Remove 12% VAT -> VAT-exempt sales = PHP 1,000.00 (less VAT PHP 120.00)
        // Step 2: 20% SC/PWD discount on PHP 1,000.00 = PHP 200.00
        // Final Total = PHP 800.00, VAT = PHP 0.00
        $exact = $this->calculator->calculate(112_000, 'vat_registered', true);

        $this->assertSame(112_000, $exact->subtotalCentavos);
        $this->assertSame(0, $exact->vatableSalesCentavos);
        $this->assertSame(100_000, $exact->vatExemptSalesCentavos);
        $this->assertSame(12_000, $exact->lessVatCentavos);
        $this->assertSame(0, $exact->vatCentavos);
        $this->assertSame(20_000, $exact->discountCentavos);
        $this->assertSame(80_000, $exact->totalCentavos);

        // Non-divisible amount: PHP 100.00 (10,000 centavos)
        // Step 1: round(10000 / 1.12) = 8929; less VAT = 1071
        // Step 2: round(8929 * 0.20) = round(1785.8) = 1786
        // Final Total = 8929 - 1786 = 7143 (PHP 71.43)
        $rounded = $this->calculator->calculate(10_000, 'vat_registered', true);

        $this->assertSame(8_929, $rounded->vatExemptSalesCentavos);
        $this->assertSame(1_071, $rounded->lessVatCentavos);
        $this->assertSame(0, $rounded->vatCentavos);
        $this->assertSame(1_786, $rounded->discountCentavos);
        $this->assertSame(7_143, $rounded->totalCentavos);
    }

    /**
     * @return array<string, array{int, string, bool, int, int, int}>
     */
    public static function centavoRoundingEdgeCasesProvider(): array
    {
        return [
            // subtotal, taxStatus, isScPwd, expectedVat, expectedDiscount, expectedTotal
            'zero non_vat standard' => [0, 'non_vat', false, 0, 0, 0],
            'zero non_vat sc_pwd' => [0, 'non_vat', true, 0, 0, 0],
            'zero vat standard' => [0, 'vat_registered', false, 0, 0, 0],
            'zero vat sc_pwd' => [0, 'vat_registered', true, 0, 0, 0],
            '1 centavo non_vat sc_pwd (0.2 -> 0)' => [1, 'non_vat', true, 0, 0, 1],
            '2 centavos non_vat sc_pwd (0.4 -> 0)' => [2, 'non_vat', true, 0, 0, 2],
            '3 centavos non_vat sc_pwd (0.6 -> 1)' => [3, 'non_vat', true, 0, 1, 2],
            '4 centavos non_vat sc_pwd (0.8 -> 1)' => [4, 'non_vat', true, 0, 1, 3],
            '14 centavos vat standard exact half (14/1.12 = 12.5 -> 13, vat=1)' => [14, 'vat_registered', false, 1, 0, 14],
            '14 centavos vat sc_pwd exact half (13 -> 20% = 2.6 -> 3, total=10)' => [14, 'vat_registered', true, 0, 3, 10],
            '1999 centavos non_vat sc_pwd (399.8 -> 400)' => [1_999, 'non_vat', true, 0, 400, 1_599],
            '100000 centavos (PHP 1,000) vat standard (89285.71 -> 89286, vat=10714)' => [100_000, 'vat_registered', false, 10_714, 0, 100_000],
            '100000 centavos (PHP 1,000) vat sc_pwd (89286 * 0.2 = 17857.2 -> 17857, total=71429)' => [100_000, 'vat_registered', true, 0, 17_857, 71_429],
            'large value PHP 50M (5,000,000,000 centavos) vat sc_pwd' => [5_000_000_000, 'vat_registered', true, 0, 892_857_143, 3_571_428_571],
            'large exact multiple PHP 112M (11,200,000,000 centavos) vat standard' => [11_200_000_000, 'vat_registered', false, 1_200_000_000, 0, 11_200_000_000],
            'large exact multiple PHP 112M (11,200,000,000 centavos) vat sc_pwd' => [11_200_000_000, 'vat_registered', true, 0, 2_000_000_000, 8_000_000_000],
        ];
    }

    #[DataProvider('centavoRoundingEdgeCasesProvider')]
    public function test_centavo_rounding_and_large_value_edge_cases(
        int $subtotalCentavos,
        string $taxStatus,
        bool $isSeniorOrPwd,
        int $expectedVat,
        int $expectedDiscount,
        int $expectedTotal,
    ): void {
        $result = $this->calculator->calculate($subtotalCentavos, $taxStatus, $isSeniorOrPwd);

        $this->assertSame($expectedVat, $result->vatCentavos);
        $this->assertSame($expectedDiscount, $result->discountCentavos);
        $this->assertSame($expectedTotal, $result->totalCentavos);
    }

    public function test_calculate_from_line_items_aggregates_quantities_and_prices(): void
    {
        $computed = $this->calculator->calculateFromLineItems(
            items: [
                ['description' => 'Oral Prophylaxis', 'quantity' => 1, 'unit_price_centavos' => 150_000],
                ['description' => 'Composite Restoration (Surface M/O)', 'quantity' => 2, 'unit_price_centavos' => 205_000],
            ],
            taxStatus: 'vat_registered',
            isSeniorOrPwd: true,
        );

        // Subtotal = 150,000 + 410,000 = 560,000 (PHP 5,600.00 = 5 * 112,000)
        // VAT-exempt = 500,000; 20% discount = 100,000; total = 400,000 (PHP 4,000.00)
        $this->assertCount(2, $computed['items']);
        $this->assertSame(150_000, $computed['items'][0]['line_total_centavos']);
        $this->assertSame(410_000, $computed['items'][1]['line_total_centavos']);

        $calc = $computed['calculation'];
        $this->assertSame(560_000, $calc->subtotalCentavos);
        $this->assertSame(500_000, $calc->vatExemptSalesCentavos);
        $this->assertSame(60_000, $calc->lessVatCentavos);
        $this->assertSame(0, $calc->vatCentavos);
        $this->assertSame(100_000, $calc->discountCentavos);
        $this->assertSame(400_000, $calc->totalCentavos);
    }

    public function test_rejects_negative_subtotal(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->calculator->calculate(-1, 'non_vat', false);
    }

    public function test_rejects_unknown_tax_status(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->calculator->calculate(10_000, 'invalid_regime', false);
    }

    public function test_rejects_empty_line_items(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->calculator->calculateFromLineItems([], 'non_vat', false);
    }
}
