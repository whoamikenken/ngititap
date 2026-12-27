<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Clinic;
use App\Models\LabCase;
use App\Models\Patient;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<LabCase>
 */
class LabCaseFactory extends Factory
{
    protected $model = LabCase::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'clinic_id' => static fn (): mixed => app(TenantContext::class)->clinicId() ?? Clinic::factory(),
            'patient_id' => static function (array $attributes): mixed {
                $clinicId = $attributes['clinic_id'] ?? app(TenantContext::class)->clinicId();

                return is_string($clinicId) && $clinicId !== ''
                    ? Patient::factory()->forClinic($clinicId)
                    : Patient::factory();
            },
            'dentist_user_id' => null,
            'lab_name' => 'Manila Prosthodontic Lab',
            'case_type' => 'Zirconia Crown',
            'tooth_fdi' => 16,
            'shade' => 'A2',
            'status' => LabCase::STATUS_ORDERED,
            'sent_at' => now(),
            'due_at' => now()->addDays(7),
            'received_at' => null,
            'delivered_at' => null,
            'lab_fee_centavos' => 350000,
            'notes' => null,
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

    public function forDentist(User|string $dentist): static
    {
        $dentistId = $dentist instanceof User ? $dentist->id : $dentist;

        return $this->state(fn (): array => [
            'dentist_user_id' => $dentistId,
        ]);
    }

    public function inProduction(): static
    {
        return $this->state(fn (): array => [
            'status' => LabCase::STATUS_IN_PRODUCTION,
        ]);
    }

    public function received(): static
    {
        return $this->state(fn (): array => [
            'status' => LabCase::STATUS_RECEIVED,
            'received_at' => now(),
        ]);
    }

    public function delivered(): static
    {
        return $this->state(fn (): array => [
            'status' => LabCase::STATUS_DELIVERED,
            'received_at' => now()->subDay(),
            'delivered_at' => now(),
        ]);
    }

    public function overdue(): static
    {
        return $this->state(fn (): array => [
            'status' => LabCase::STATUS_IN_PRODUCTION,
            'sent_at' => now()->subDays(10),
            'due_at' => now()->subDays(2),
        ]);
    }
}
