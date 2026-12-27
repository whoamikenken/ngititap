<?php

declare(strict_types=1);

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class InventoryLowStockDetected
{
    use Dispatchable;
    use SerializesModels;

    public function __construct(
        public readonly string $clinicId,
        public readonly string $inventoryItemId,
        public readonly int $quantityOnHand,
        public readonly int $reorderLevel,
    ) {}
}
