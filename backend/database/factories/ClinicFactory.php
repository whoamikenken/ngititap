<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Clinic;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<Clinic>
 */
class ClinicFactory extends Factory
{
    protected $model = Clinic::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        $suffix = strtolower(Str::random(8));

        return [
            'slug' => "clinic-{$suffix}",
            'name' => fake()->company().' Dental Studio',
            'tax_status' => Clinic::TAX_STATUS_NON_VAT,
            'default_tooth_notation' => Clinic::TOOTH_NOTATION_FDI,
            'plan_tier' => 'reverse_trial',
            'trial_ends_at' => now()->addDays(14),
            'patient_cap' => 50,
            'logo_path' => null,
            'logo_updated_at' => null,
        ];
    }

    public function withSlug(string $slug): static
    {
        return $this->state(fn (): array => [
            'slug' => strtolower(trim($slug)),
        ]);
    }

    public function vatRegistered(): static
    {
        return $this->state(fn (): array => [
            'tax_status' => Clinic::TAX_STATUS_VAT_REGISTERED,
        ]);
    }

    public function nonVat(): static
    {
        return $this->state(fn (): array => [
            'tax_status' => Clinic::TAX_STATUS_NON_VAT,
        ]);
    }

    public function solo(): static
    {
        return $this->state(fn (): array => [
            'plan_tier' => 'solo',
            'trial_ends_at' => null,
            'patient_cap' => 500,
        ]);
    }

    public function clinicTier(): static
    {
        return $this->state(fn (): array => [
            'plan_tier' => 'clinic',
            'trial_ends_at' => null,
            'patient_cap' => 2500,
        ]);
    }
}
