<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Clinic;
use App\Models\Patient;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * @extends Factory<Patient>
 */
class PatientFactory extends Factory
{
    protected $model = Patient::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'clinic_id' => static fn (): mixed => app(TenantContext::class)->clinicId() ?? Clinic::factory(),
            'user_id' => null,
            'first_name' => fake()->firstName(),
            'last_name' => fake()->lastName(),
            'birthdate' => fake()->dateTimeBetween('-50 years', '-20 years')->format('Y-m-d'),
            'sex' => fake()->randomElement(['male', 'female']),
            'phone' => '+63917'.fake()->numerify('#######'),
            'email' => fake()->unique()->safeEmail(),
            'guardian_name' => null,
            'life_threatening_allergies' => [],
            'medical_history_json' => [],
        ];
    }

    public function forClinic(Clinic|string $clinic): static
    {
        $clinicId = $clinic instanceof Clinic ? $clinic->id : $clinic;

        return $this->state(fn (): array => [
            'clinic_id' => $clinicId,
        ]);
    }

    public function forUser(User|string $user): static
    {
        $userId = $user instanceof User ? $user->id : $user;

        return $this->state(fn (): array => [
            'user_id' => $userId,
        ]);
    }

    public function walkIn(): static
    {
        return $this->state(fn (): array => [
            'user_id' => null,
        ]);
    }

    public function seniorCitizen(): static
    {
        return $this->state(fn (): array => [
            'birthdate' => now()->subYears(67)->format('Y-m-d'),
        ]);
    }

    public function pediatric(string $guardianName = 'Parent Guardian'): static
    {
        return $this->state(fn (): array => [
            'birthdate' => now()->subYears(8)->format('Y-m-d'),
            'guardian_name' => $guardianName,
        ]);
    }

    /**
     * @param  list<string>  $allergies
     */
    public function withAllergies(array $allergies): static
    {
        return $this->state(fn (): array => [
            'life_threatening_allergies' => $allergies,
        ]);
    }

    public function withoutEmail(): static
    {
        return $this->state(fn (): array => [
            'email' => null,
        ]);
    }
}
