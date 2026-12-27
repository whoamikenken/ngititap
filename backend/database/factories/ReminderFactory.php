<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\Patient;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Reminder>
 */
class ReminderFactory extends Factory
{
    protected $model = Reminder::class;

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
            'appointment_id' => null,
            'type' => Reminder::TYPE_APPOINTMENT_24H,
            'channel' => Reminder::CHANNEL_EMAIL,
            'scheduled_for' => now()->addDay(),
            'sent_at' => null,
            'status' => Reminder::STATUS_PENDING,
            'message' => 'Friendly reminder for your upcoming dental appointment.',
            'failure_reason' => null,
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

    public function forAppointment(Appointment $appointment): static
    {
        return $this->state(fn (): array => [
            'clinic_id' => $appointment->clinic_id,
            'patient_id' => $appointment->patient_id,
            'appointment_id' => $appointment->id,
        ]);
    }

    public function email(): static
    {
        return $this->state(fn (): array => [
            'channel' => Reminder::CHANNEL_EMAIL,
        ]);
    }

    public function sms(): static
    {
        return $this->state(fn (): array => [
            'channel' => Reminder::CHANNEL_SMS,
        ]);
    }

    public function queued(): static
    {
        return $this->state(fn (): array => [
            'status' => Reminder::STATUS_QUEUED,
        ]);
    }

    public function sent(): static
    {
        return $this->state(fn (): array => [
            'status' => Reminder::STATUS_SENT,
            'sent_at' => now(),
            'failure_reason' => null,
        ]);
    }

    public function failed(string $reason = 'Delivery failed'): static
    {
        return $this->state(fn (): array => [
            'status' => Reminder::STATUS_FAILED,
            'failure_reason' => $reason,
        ]);
    }

    public function cancelled(): static
    {
        return $this->state(fn (): array => [
            'status' => Reminder::STATUS_CANCELLED,
        ]);
    }

    public function due(): static
    {
        return $this->state(fn (): array => [
            'scheduled_for' => now()->subMinutes(5),
        ]);
    }
}
