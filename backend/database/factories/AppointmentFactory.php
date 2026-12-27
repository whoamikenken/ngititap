<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\Patient;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Appointment>
 */
class AppointmentFactory extends Factory
{
    protected $model = Appointment::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $start = now()->addDay()->setTime(10, 0);

        return [
            'clinic_id' => static fn (): mixed => app(TenantContext::class)->clinicId() ?? Clinic::factory(),
            'patient_id' => static function (array $attributes): mixed {
                $clinicId = $attributes['clinic_id'] ?? app(TenantContext::class)->clinicId();

                return is_string($clinicId) && $clinicId !== ''
                    ? Patient::factory()->forClinic($clinicId)
                    : Patient::factory();
            },
            'dentist_user_id' => null,
            'chair_label' => 'Chair 1',
            'scheduled_start' => $start,
            'scheduled_end' => $start->copy()->addMinutes(45),
            'status' => Appointment::STATUS_SCHEDULED,
            'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
            'notes' => null,
            'decline_reason' => null,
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

    public function walkIn(): static
    {
        return $this->state(fn (): array => [
            'visit_type' => Appointment::VISIT_TYPE_WALK_IN,
            'status' => Appointment::STATUS_CHECKED_IN,
        ]);
    }

    public function pendingApproval(): static
    {
        return $this->state(fn (): array => [
            'status' => Appointment::STATUS_PENDING_APPROVAL,
        ]);
    }

    public function checkedIn(): static
    {
        return $this->state(fn (): array => [
            'status' => Appointment::STATUS_CHECKED_IN,
        ]);
    }

    public function inChair(): static
    {
        return $this->state(fn (): array => [
            'status' => Appointment::STATUS_IN_CHAIR,
        ]);
    }

    public function completed(): static
    {
        return $this->state(fn (): array => [
            'status' => Appointment::STATUS_COMPLETED,
        ]);
    }

    public function cancelled(?string $declineReason = null): static
    {
        return $this->state(fn (): array => [
            'status' => Appointment::STATUS_CANCELLED,
            'decline_reason' => $declineReason,
        ]);
    }
}
