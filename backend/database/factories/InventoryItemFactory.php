<?php

declare(strict_types=1);

namespace Database\Factories;

use App\Models\Clinic;
use App\Models\InventoryItem;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Factories\Factory;
use Illuminate\Support\Str;

/**
 * @extends Factory<InventoryItem>
 */
class InventoryItemFactory extends Factory
{
    protected $model = InventoryItem::class;

    /**
     * @return array<string, mixed>
     */
    public function definition(): array
    {
        return [
            'clinic_id' => static fn (): mixed => app(TenantContext::class)->clinicId() ?? Clinic::factory(),
            'sku' => static fn (): string => 'SKU-'.strtoupper(Str::random(6)),
            'name' => 'Composite Resin A2 Syringe',
            'category' => InventoryItem::CATEGORY_CONSUMABLE,
            'unit' => 'pcs',
            'quantity_on_hand' => 25,
            'reorder_level' => 5,
            'unit_cost_centavos' => 85000,
            'supplier_name' => 'PhilDent Supply Corp.',
            'expires_at' => now()->addYear()->toDateString(),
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

    public function lowStock(int $quantityOnHand = 2, int $reorderLevel = 5): static
    {
        return $this->state(fn (): array => [
            'quantity_on_hand' => $quantityOnHand,
            'reorder_level' => $reorderLevel,
        ]);
    }

    public function expiringSoon(int $days = 15): static
    {
        return $this->state(fn (): array => [
            'expires_at' => now()->addDays($days)->toDateString(),
        ]);
    }

    public function category(string $category): static
    {
        return $this->state(fn (): array => [
            'category' => $category,
        ]);
    }
}
