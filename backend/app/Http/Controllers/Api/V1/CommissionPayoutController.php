<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\MarkCommissionPayoutPaidRequest;
use App\Http\Requests\Api\V1\StoreCommissionPayoutRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\CommissionPayout;
use App\Models\CommissionPayoutLine;
use App\Services\CommissionSettlementService;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class CommissionPayoutController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly CommissionSettlementService $settlementService,
    ) {}

    /**
     * GET /api/v1/reports/commission-payouts
     * Owners see all clinic payouts; associate dentists & hygienists see only their own finalized/paid statements.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', CommissionPayout::class)) {
            return response()->json([
                'message' => 'Only clinic owners and practitioners may view commission payout settlements.',
            ], Response::HTTP_FORBIDDEN);
        }

        $isOwner = ClinicMembership::isActiveOwnerForUser($user->id);

        $query = CommissionPayout::query()
            ->with(['dentist:id,name', 'finalizedBy:id,name', 'lines']);

        if (! $isOwner) {
            $query->where('dentist_user_id', $user->id)
                ->whereIn('status', [CommissionPayout::STATUS_FINALIZED, CommissionPayout::STATUS_PAID]);
        } else {
            $dentistFilter = trim((string) $request->query('dentist_user_id', ''));
            if ($dentistFilter !== '' && Str::isUuid($dentistFilter)) {
                $query->where('dentist_user_id', $dentistFilter);
            }

            $mineOnly = filter_var($request->query('mine', false), FILTER_VALIDATE_BOOLEAN);
            if ($mineOnly) {
                $query->where('dentist_user_id', $user->id)
                    ->whereIn('status', [CommissionPayout::STATUS_FINALIZED, CommissionPayout::STATUS_PAID]);
            }
        }

        $statusFilter = strtolower(trim((string) $request->query('status', '')));
        if ($statusFilter !== '' && in_array($statusFilter, CommissionPayout::STATUSES, true)) {
            $query->where('status', $statusFilter);
        }

        $payouts = $query
            ->orderByDesc('period_end')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => $payouts->map(fn (CommissionPayout $payout): array => $this->serialize($payout))->values(),
            'meta' => [
                'total' => $payouts->count(),
                'draft_count' => $payouts->where('status', CommissionPayout::STATUS_DRAFT)->count(),
                'finalized_count' => $payouts->where('status', CommissionPayout::STATUS_FINALIZED)->count(),
                'paid_count' => $payouts->where('status', CommissionPayout::STATUS_PAID)->count(),
                'total_commission_centavos' => (int) $payouts->sum('commission_centavos'),
                'total_paid_centavos' => (int) $payouts
                    ->where('status', CommissionPayout::STATUS_PAID)
                    ->sum('commission_centavos'),
            ],
        ]);
    }

    /**
     * GET /api/v1/reports/commission-payouts/{payoutId}
     */
    public function show(Request $request, string $payoutId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $payout = CommissionPayout::query()
            ->with(['dentist:id,name', 'finalizedBy:id,name', 'lines'])
            ->find($payoutId);

        if ($payout === null) {
            return response()->json(['message' => 'Commission payout not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('view', $payout)) {
            return response()->json([
                'message' => 'You do not have permission to view this commission payout statement.',
            ], Response::HTTP_FORBIDDEN);
        }

        return response()->json([
            'payout' => $this->serialize($payout),
        ]);
    }

    /**
     * POST /api/v1/reports/commission-payouts
     * Owner-only draft creation for a practitioner pay period.
     */
    public function store(StoreCommissionPayoutRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('create', CommissionPayout::class)) {
            return response()->json([
                'message' => 'Only clinic owners may create commission payout settlements.',
            ], Response::HTTP_FORBIDDEN);
        }

        $payout = $this->settlementService->createDraft(
            clinic: $clinic,
            actor: $user,
            payload: $request->validated(),
            ipAddress: $request->ip(),
        );

        return response()->json([
            'message' => 'Draft commission payout settlement created.',
            'payout' => $this->serialize($payout),
        ], Response::HTTP_CREATED);
    }

    /**
     * POST /api/v1/reports/commission-payouts/{payoutId}/finalize
     * Owner-only lock & publish of a draft payout statement.
     */
    public function finalize(Request $request, string $payoutId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $payout = CommissionPayout::query()->find($payoutId);
        if ($payout === null) {
            return response()->json(['message' => 'Commission payout not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('finalize', $payout)) {
            return response()->json([
                'message' => 'Only clinic owners may finalize commission payout settlements.',
            ], Response::HTTP_FORBIDDEN);
        }

        $finalized = $this->settlementService->finalize(
            clinic: $clinic,
            actor: $user,
            payout: $payout,
            ipAddress: $request->ip(),
        );

        return response()->json([
            'message' => 'Commission payout statement finalized and locked.',
            'payout' => $this->serialize($finalized),
        ]);
    }

    /**
     * POST /api/v1/reports/commission-payouts/{payoutId}/mark-paid
     * Owner-only disbursement recording for a finalized payout statement.
     */
    public function markPaid(MarkCommissionPayoutPaidRequest $request, string $payoutId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $payout = CommissionPayout::query()->find($payoutId);
        if ($payout === null) {
            return response()->json(['message' => 'Commission payout not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('markPaid', $payout)) {
            return response()->json([
                'message' => 'Only clinic owners may mark commission payouts as paid.',
            ], Response::HTTP_FORBIDDEN);
        }

        $paid = $this->settlementService->markPaid(
            clinic: $clinic,
            actor: $user,
            payout: $payout,
            payload: $request->validated(),
            ipAddress: $request->ip(),
        );

        return response()->json([
            'message' => 'Commission payout marked as paid.',
            'payout' => $this->serialize($paid),
        ]);
    }

    /**
     * DELETE /api/v1/reports/commission-payouts/{payoutId}
     * Owner-only soft-delete for DRAFT payouts only (finalized/paid statements are immutable).
     */
    public function destroy(Request $request, string $payoutId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $payout = CommissionPayout::query()->find($payoutId);
        if ($payout === null) {
            return response()->json(['message' => 'Commission payout not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('delete', $payout)) {
            return response()->json([
                'message' => 'Only clinic owners may archive draft commission payouts.',
            ], Response::HTTP_FORBIDDEN);
        }

        if ($payout->status !== CommissionPayout::STATUS_DRAFT) {
            return response()->json([
                'message' => 'Finalized or paid commission payout statements are immutable and cannot be archived.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $payout->delete();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'commission_payout.archived',
            'auditable_type' => CommissionPayout::class,
            'auditable_id' => $payout->id,
            'metadata_json' => [
                'dentist_user_id' => $payout->dentist_user_id,
                'period_start' => $payout->period_start?->toDateString(),
                'period_end' => $payout->period_end?->toDateString(),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Draft commission payout archived.',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serialize(CommissionPayout $payout): array
    {
        $lines = $payout->relationLoaded('lines') ? $payout->lines : collect();

        return [
            'id' => $payout->id,
            'clinic_id' => $payout->clinic_id,
            'dentist_user_id' => $payout->dentist_user_id,
            'dentist_name' => $payout->relationLoaded('dentist') ? $payout->dentist?->name : null,
            'period_start' => $payout->period_start?->toDateString(),
            'period_end' => $payout->period_end?->toDateString(),
            'commission_rate_bps_snapshot' => $payout->commission_rate_bps_snapshot,
            'gross_collections_centavos' => $payout->gross_collections_centavos,
            'lab_fee_deduction_centavos' => $payout->lab_fee_deduction_centavos,
            'net_commissionable_centavos' => max(0, $payout->gross_collections_centavos - $payout->lab_fee_deduction_centavos),
            'commission_centavos' => $payout->commission_centavos,
            'status' => $payout->status,
            'finalized_at' => $payout->finalized_at?->toIso8601String(),
            'finalized_by_user_id' => $payout->finalized_by_user_id,
            'finalized_by_name' => $payout->relationLoaded('finalizedBy') ? $payout->finalizedBy?->name : null,
            'paid_at' => $payout->paid_at?->toIso8601String(),
            'payment_reference' => $payout->payment_reference,
            'notes' => $payout->notes,
            'line_count' => $lines->count(),
            'lines' => $lines->map(static fn (CommissionPayoutLine $line): array => [
                'id' => $line->id,
                'payment_id' => $line->payment_id,
                'invoice_id' => $line->invoice_id,
                'invoice_item_id' => $line->invoice_item_id,
                'description' => $line->description,
                'attributed_amount_centavos' => $line->attributed_amount_centavos,
                'attribution_source' => $line->attribution_source,
                'paid_at' => $line->paid_at?->toIso8601String(),
            ])->values()->all(),
            'created_at' => $payout->created_at?->toIso8601String(),
            'updated_at' => $payout->updated_at?->toIso8601String(),
        ];
    }
}
