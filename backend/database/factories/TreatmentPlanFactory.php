<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Clinic;
use App\Models\Patient;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<TreatmentPlan>
 */
class TreatmentPlanFactory extends Factory
{
    protected $model = TreatmentPlan::class;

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
            'created_by_user_id' => User::factory(),
            'title' => 'Comprehensive Dental Treatment Plan',
            'status' => TreatmentPlan::STATUS_DRAFT,
            'notes' => null,
            'approved_at' => null,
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

    public function createdBy(User|string $user): static
    {
        $userId = $user instanceof User ? $user->id : $user;

        return $this->state(fn (): array => [
            'created_by_user_id' => $userId,
        ]);
    }

    public function proposed(): static
    {
        return $this->state(fn (): array => [
            'status' => TreatmentPlan::STATUS_PROPOSED,
        ]);
    }

    public function approved(): static
    {
        return $this->state(fn (): array => [
            'status' => TreatmentPlan::STATUS_APPROVED,
            'approved_at' => now(),
        ]);
    }

    public function inProgress(): static
    {
        return $this->state(fn (): array => [
            'status' => TreatmentPlan::STATUS_IN_PROGRESS,
            'approved_at' => now()->subDay(),
        ]);
    }

    public function completed(): static
    {
        return $this->state(fn (): array => [
            'status' => TreatmentPlan::STATUS_COMPLETED,
            'approved_at' => now()->subWeek(),
        ]);
    }
}
