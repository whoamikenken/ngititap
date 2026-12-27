<?php

declare(strict_types=1);

namespace App\Listeners;

use App\Events\InventoryLowStockDetected;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\InAppNotification;
use App\Models\InventoryItem;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Queue\InteractsWithQueue;

class NotifyOwnerOfLowStock implements ShouldQueueAfterCommit
{
    use InteractsWithQueue;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(InventoryLowStockDetected $event): void
    {
        $clinic = Clinic::query()->find($event->clinicId);
        if ($clinic === null) {
            return;
        }

        $this->tenantContext->runInTransaction($clinic, function (Clinic $clinic) use ($event): void {
            $item = InventoryItem::query()->find($event->inventoryItemId);
            if ($item === null) {
                return;
            }

            $ownerUserIds = ClinicMembership::query()
                ->where('role', ClinicMembership::ROLE_OWNER)
                ->where('is_active', true)
                ->pluck('user_id')
                ->unique()
                ->values();

            $skuPart = is_string($item->sku) && trim($item->sku) !== '' ? sprintf(' (%s)', trim($item->sku)) : '';
            $body = sprintf(
                '%s%s dropped to %d %s (reorder threshold: %d).',
                $item->name,
                $skuPart,
                $event->quantityOnHand,
                $item->unit,
                $event->reorderLevel,
            );

            foreach ($ownerUserIds as $ownerUserId) {
                InAppNotification::query()->create([
                    'clinic_id' => $clinic->id,
                    'user_id' => (string) $ownerUserId,
                    'title' => 'Low Stock Alert',
                    'body' => $body,
                    'category' => InAppNotification::CATEGORY_SYSTEM,
                    'action_url' => '/app?tab=inventory',
                ]);
            }
        });
    }
}
