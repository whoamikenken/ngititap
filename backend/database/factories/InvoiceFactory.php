<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Clinic;
use App\Models\Invoice;
use App\Models\Patient;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Invoice>
 */
class InvoiceFactory extends Factory
{
    protected $model = Invoice::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $subtotal = 150000; // PHP 1,500.00

        return [
            'clinic_id' => static fn (): mixed => app(TenantContext::class)->clinicId() ?? Clinic::factory(),
            'patient_id' => static function (array $attributes): mixed {
                $clinicId = $attributes['clinic_id'] ?? app(TenantContext::class)->clinicId();

                return is_string($clinicId) && $clinicId !== ''
                    ? Patient::factory()->forClinic($clinicId)
                    : Patient::factory();
            },
            'invoice_number' => static fn (): string => sprintf('INV-%s-%s', now()->format('Y'), strtoupper(Str::random(6))),
            'tax_status_snapshot' => Invoice::TAX_STATUS_NON_VAT,
            'is_senior_or_pwd' => false,
            'senior_pwd_id_number' => null,
            'subtotal_centavos' => $subtotal,
            'vat_centavos' => 0,
            'discount_centavos' => 0,
            'total_centavos' => $subtotal,
            'status' => Invoice::STATUS_ISSUED,
            'void_reason' => null,
            'issued_at' => now(),
            'voided_at' => null,
            'official_receipt_number' => null,
            'official_receipt_issued_at' => null,
        ];
    }

    public function forClinic(Clinic|string $clinic): static
    {
        $clinicId = $clinic instanceof Clinic ? $clinic->id : $clinic;

        return $this->state(fn (): array => [
            'clinic_id' => $clinicId,
        ]);
    }

    public function forPatient(Patient $patient): static
    {
        return $this->state(fn (): array => [
            'clinic_id' => $patient->clinic_id,
            'patient_id' => $patient->id,
        ]);
    }

    public function draft(): static
    {
        return $this->state(fn (): array => [
            'status' => Invoice::STATUS_DRAFT,
            'issued_at' => null,
        ]);
    }

    public function partiallyPaid(): static
    {
        return $this->state(fn (): array => [
            'status' => Invoice::STATUS_PARTIALLY_PAID,
        ]);
    }

    public function paid(): static
    {
        return $this->state(fn (): array => [
            'status' => Invoice::STATUS_PAID,
        ]);
    }

    public function voided(string $reason = 'Billing correction'): static
    {
        return $this->state(fn (): array => [
            'status' => Invoice::STATUS_VOIDED,
            'void_reason' => $reason,
            'voided_at' => now(),
        ]);
    }

    public function seniorCitizen(string $idNumber = 'OSCA-2026-0001'): static
    {
        return $this->state(function (array $attributes) use ($idNumber): array {
            $subtotal = (int) ($attributes['subtotal_centavos'] ?? 150000);
            $discount = (int) round($subtotal * 0.20);

            return [
                'is_senior_or_pwd' => true,
                'senior_pwd_id_number' => $idNumber,
                'vat_centavos' => 0,
                'discount_centavos' => $discount,
                'total_centavos' => $subtotal - $discount,
            ];
        });
    }

    public function vatRegistered(): static
    {
        return $this->state(function (array $attributes): array {
            $subtotal = (int) ($attributes['subtotal_centavos'] ?? 150000);
            $vat = (int) round($subtotal * 0.12);

            return [
                'tax_status_snapshot' => Invoice::TAX_STATUS_VAT_REGISTERED,
                'vat_centavos' => $vat,
                'discount_centavos' => 0,
                'total_centavos' => $subtotal + $vat,
            ];
        });
    }
}
