<?php

declare(strict_types=1);

namespace App\Services;

final readonly class BillingCalculationResult
{
    public function __construct(
        public string $taxStatus,
        public bool $isSeniorOrPwd,
        public int $subtotalCentavos,
        public int $vatableSalesCentavos,
        public int $vatExemptSalesCentavos,
        public int $lessVatCentavos,
        public int $vatCentavos,
        public int $discountCentavos,
        public int $totalCentavos,
    ) {}

    /**
     * @return array<string, int|string|bool>
     */
    public function toArray(): array
    {
        return [
            'tax_status' => $this->taxStatus,
            'is_senior_or_pwd' => $this->isSeniorOrPwd,
            'subtotal_centavos' => $this->subtotalCentavos,
            'vatable_sales_centavos' => $this->vatableSalesCentavos,
            'vat_exempt_sales_centavos' => $this->vatExemptSalesCentavos,
            'less_vat_centavos' => $this->lessVatCentavos,
            'vat_centavos' => $this->vatCentavos,
            'discount_centavos' => $this->discountCentavos,
            'total_centavos' => $this->totalCentavos,
        ];
    }
}
