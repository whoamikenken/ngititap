<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Events\InventoryLowStockDetected;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\AdjustInventoryItemRequest;
use App\Http\Requests\Api\V1\StoreInventoryItemRequest;
use App\Http\Requests\Api\V1\UpdateInventoryItemRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\InventoryItem;
use App\Models\User;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class InventoryController extends Controller
{
    private const STAFF_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/inventory
     * Staff-only inventory list with search, category, and low_stock filters plus valuation KPIs.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view clinic inventory.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = InventoryItem::query();

        $category = strtolower(trim((string) $request->query('category', '')));
        if ($category !== '') {
            if (! in_array($category, InventoryItem::CATEGORIES, true)) {
                return response()->json([
                    'message' => 'Invalid category filter.',
                    'errors' => [
                        'category' => ['Category must be one of: '.implode(', ', InventoryItem::CATEGORIES).'.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('category', $category);
        }

        $lowStockParam = strtolower(trim((string) $request->query('low_stock', '')));
        if ($lowStockParam !== '') {
            if (in_array($lowStockParam, ['true', '1'], true)) {
                $query->whereColumn('quantity_on_hand', '<=', 'reorder_level');
            } elseif (in_array($lowStockParam, ['false', '0'], true)) {
                $query->whereColumn('quantity_on_hand', '>', 'reorder_level');
            } else {
                return response()->json([
                    'message' => 'Invalid low_stock filter.',
                    'errors' => [
                        'low_stock' => ['low_stock must be true or false.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(function ($q) use ($like): void {
                $q->where('name', 'ilike', $like)
                    ->orWhere('sku', 'ilike', $like)
                    ->orWhere('supplier_name', 'ilike', $like)
                    ->orWhere('notes', 'ilike', $like);
            });
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderBy('name')
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $items = collect($paginator->items());

        $lowStockCount = InventoryItem::query()
            ->whereColumn('quantity_on_hand', '<=', 'reorder_level')
            ->count();

        $totalValueCentavos = (int) (InventoryItem::query()
            ->selectRaw('COALESCE(SUM(CAST(quantity_on_hand AS BIGINT) * unit_cost_centavos), 0) AS total_value_centavos')
            ->value('total_value_centavos') ?? 0);

        return response()->json([
            'data' => $items->map(fn (InventoryItem $item): array => $this->serializeItem($item))->values(),
            'meta' => [
                'total' => $items->count(),
                'low_stock_count' => $lowStockCount,
                'total_value_centavos' => $totalValueCentavos,
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * GET /api/v1/inventory/{itemId}
     * Staff-only single inventory item view (PostgreSQL RLS returns 404 for other clinics' UUIDs).
     */
    public function show(Request $request, string $itemId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view clinic inventory.',
            ], Response::HTTP_FORBIDDEN);
        }

        $item = InventoryItem::query()->find($itemId);
        if ($item === null) {
            return response()->json(['message' => 'Inventory item not found.'], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'item' => $this->serializeItem($item),
        ]);
    }

    /**
     * POST /api/v1/inventory
     * Staff-only inventory item creation with append-only audit logging.
     */
    public function store(StoreInventoryItemRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may create inventory items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $item = InventoryItem::query()->create([
            'clinic_id' => $clinic->id,
            'sku' => $data['sku'] ?? null,
            'name' => $data['name'],
            'category' => $data['category'],
            'unit' => $data['unit'],
            'quantity_on_hand' => (int) $data['quantity_on_hand'],
            'reorder_level' => (int) $data['reorder_level'],
            'unit_cost_centavos' => (int) $data['unit_cost_centavos'],
            'supplier_name' => $data['supplier_name'] ?? null,
            'expires_at' => $data['expires_at'] ?? null,
            'notes' => $data['notes'] ?? null,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'inventory_item.created',
            'auditable_type' => InventoryItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'sku' => $item->sku,
                'name' => $item->name,
                'category' => $item->category,
                'quantity_on_hand' => $item->quantity_on_hand,
                'reorder_level' => $item->reorder_level,
                'unit_cost_centavos' => $item->unit_cost_centavos,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Inventory item created successfully.',
            'item' => $this->serializeItem($item),
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/inventory/{itemId}
     * Staff-only update of inventory item metadata and reorder thresholds.
     */
    public function update(UpdateInventoryItemRequest $request, string $itemId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may update inventory items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $item = InventoryItem::query()->find($itemId);
        if ($item === null) {
            return response()->json(['message' => 'Inventory item not found.'], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();
        $item->fill($validated);
        $item->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'inventory_item.updated',
            'auditable_type' => InventoryItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Inventory item updated.',
            'item' => $this->serializeItem($item),
        ]);
    }

    /**
     * POST /api/v1/inventory/{itemId}/adjust
     * Staff-only stock restock/consumption adjustment with negative-stock 422 guard and full audit trail.
     */
    public function adjust(AdjustInventoryItemRequest $request, string $itemId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may adjust inventory stock.',
            ], Response::HTTP_FORBIDDEN);
        }

        $item = InventoryItem::query()->lockForUpdate()->find($itemId);
        if ($item === null) {
            return response()->json(['message' => 'Inventory item not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        $delta = (int) $data['delta'];
        $quantityBefore = $item->quantity_on_hand;
        $quantityAfter = $quantityBefore + $delta;

        if ($quantityAfter < 0) {
            return response()->json([
                'message' => 'Insufficient stock on hand for this adjustment.',
                'errors' => [
                    'delta' => ["Adjustment of {$delta} would result in negative stock (current on-hand: {$quantityBefore})."],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $item->quantity_on_hand = $quantityAfter;
        $item->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'inventory_item.adjusted',
            'auditable_type' => InventoryItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'sku' => $item->sku,
                'name' => $item->name,
                'delta' => $delta,
                'quantity_before' => $quantityBefore,
                'quantity_after' => $quantityAfter,
                'reason' => $data['reason'],
                'is_low_stock' => $item->isLowStock(),
            ],
            'ip_address' => $request->ip(),
        ]);

        if ($delta < 0 && $item->isLowStock()) {
            InventoryLowStockDetected::dispatch(
                $clinic->id,
                $item->id,
                $item->quantity_on_hand,
                $item->reorder_level,
            );
        }

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Inventory stock adjusted.',
            'item' => $this->serializeItem($item),
        ]);
    }

    /**
     * DELETE /api/v1/inventory/{itemId}
     * Staff-only soft-delete (NEVER hard-delete) with append-only audit log.
     */
    public function destroy(Request $request, string $itemId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may archive inventory items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $item = InventoryItem::query()->find($itemId);
        if ($item === null) {
            return response()->json(['message' => 'Inventory item not found.'], Response::HTTP_NOT_FOUND);
        }

        $item->delete(); // SoftDeletes tombstone — never hard-delete

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'inventory_item.archived',
            'auditable_type' => InventoryItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'sku' => $item->sku,
                'name' => $item->name,
                'quantity_on_hand' => $item->quantity_on_hand,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Inventory item archived.',
        ]);
    }

    /**
     * @param  list<string>  $roles
     */
    private function hasRole(User $user, array $roles): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', $roles)
            ->where('is_active', true)
            ->exists();
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeItem(InventoryItem $item): array
    {
        return [
            'id' => $item->id,
            'clinic_id' => $item->clinic_id,
            'sku' => $item->sku,
            'name' => $item->name,
            'category' => $item->category,
            'unit' => $item->unit,
            'quantity_on_hand' => $item->quantity_on_hand,
            'reorder_level' => $item->reorder_level,
            'is_low_stock' => $item->isLowStock(),
            'unit_cost_centavos' => $item->unit_cost_centavos,
            'total_value_centavos' => $item->totalValueCentavos(),
            'supplier_name' => $item->supplier_name,
            'expires_at' => $item->expires_at?->toDateString(),
            'notes' => $item->notes,
            'created_at' => $item->created_at?->toIso8601String(),
            'updated_at' => $item->updated_at?->toIso8601String(),
            'deleted_at' => $item->deleted_at?->toIso8601String(),
        ];
    }
}
