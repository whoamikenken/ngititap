<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreHmoClaimRequest;
use App\Http\Requests\Api\V1\UpdateHmoClaimRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\HmoClaim;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\User;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class HmoClaimController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/hmo-claims
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may view HMO claims.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = HmoClaim::query()->with(['patient', 'invoice:id,invoice_number,total_centavos,status']);

        $status = trim((string) $request->query('status', ''));
        if ($status !== '' && in_array($status, HmoClaim::STATUSES, true)) {
            $query->where('status', $status);
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(static function ($q) use ($like): void {
                $q->where('hmo_provider', 'ilike', $like)
                    ->orWhere('loa_number', 'ilike', $like)
                    ->orWhereHas('patient', static function ($pq) use ($like): void {
                        $pq->withTrashed()->where(static function ($inner) use ($like): void {
                            $inner->where('first_name', 'ilike', $like)
                                ->orWhere('last_name', 'ilike', $like);
                        });
                    });
            });
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $claims = collect($paginator->items());

        $claimAgg = DB::table('hmo_claims')
            ->where('clinic_id', $clinic->id)
            ->whereNull('deleted_at')
            ->selectRaw('
                COUNT(*) AS total,
                COALESCE(SUM(claim_amount_centavos), 0) AS total_claimed_centavos,
                COALESCE(SUM(approved_amount_centavos), 0) AS total_approved_centavos,
                COUNT(*) FILTER (WHERE status IN (?, ?)) AS pending_count,
                COUNT(*) FILTER (WHERE status = ?) AS approved_count,
                COUNT(*) FILTER (WHERE status = ?) AS paid_count,
                COUNT(*) FILTER (WHERE status = ?) AS denied_count
            ', [
                HmoClaim::STATUS_DRAFT,
                HmoClaim::STATUS_SUBMITTED,
                HmoClaim::STATUS_APPROVED,
                HmoClaim::STATUS_PAID,
                HmoClaim::STATUS_DENIED,
            ])
            ->first();

        return response()->json([
            'data' => $claims->map(fn (HmoClaim $claim): array => $this->serializeClaim($claim))->values(),
            'meta' => [
                'total' => (int) ($claimAgg->total ?? 0),
                'total_claimed_centavos' => (int) ($claimAgg->total_claimed_centavos ?? 0),
                'total_approved_centavos' => (int) ($claimAgg->total_approved_centavos ?? 0),
                'pending_count' => (int) ($claimAgg->pending_count ?? 0),
                'approved_count' => (int) ($claimAgg->approved_count ?? 0),
                'paid_count' => (int) ($claimAgg->paid_count ?? 0),
                'denied_count' => (int) ($claimAgg->denied_count ?? 0),
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * POST /api/v1/hmo-claims
     */
    public function store(StoreHmoClaimRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may create HMO claims.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $patient = Patient::query()->find($data['patient_id']);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found in this clinic.'], Response::HTTP_NOT_FOUND);
        }

        $invoiceId = $data['invoice_id'] ?? null;
        if ($invoiceId !== null && ! Invoice::query()->where('id', $invoiceId)->exists()) {
            return response()->json(['message' => 'Invoice not found in this clinic.'], Response::HTTP_NOT_FOUND);
        }

        $status = (string) ($data['status'] ?? HmoClaim::STATUS_DRAFT);
        $submittedAt = isset($data['submitted_at']) && $data['submitted_at'] !== null
            ? Carbon::parse((string) $data['submitted_at'])
            : ($status === HmoClaim::STATUS_SUBMITTED ? now() : null);
        $settledAt = isset($data['settled_at']) && $data['settled_at'] !== null
            ? Carbon::parse((string) $data['settled_at'])
            : ($status === HmoClaim::STATUS_PAID ? now() : null);

        $claim = HmoClaim::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'invoice_id' => $invoiceId,
            'hmo_provider' => trim((string) $data['hmo_provider']),
            'loa_number' => isset($data['loa_number']) && trim((string) $data['loa_number']) !== ''
                ? trim((string) $data['loa_number'])
                : null,
            'claim_amount_centavos' => (int) $data['claim_amount_centavos'],
            'approved_amount_centavos' => (int) ($data['approved_amount_centavos'] ?? 0),
            'status' => $status,
            'submitted_at' => $submittedAt,
            'settled_at' => $settledAt,
            'notes' => isset($data['notes']) && trim((string) $data['notes']) !== ''
                ? trim((string) $data['notes'])
                : null,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'hmo_claim.created',
            'auditable_type' => HmoClaim::class,
            'auditable_id' => $claim->id,
            'metadata_json' => [
                'patient_id' => $claim->patient_id,
                'invoice_id' => $claim->invoice_id,
                'hmo_provider' => $claim->hmo_provider,
                'loa_number' => $claim->loa_number,
                'claim_amount_centavos' => $claim->claim_amount_centavos,
                'status' => $claim->status,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'HMO claim recorded.',
            'claim' => $this->serializeClaim($claim->load(['patient', 'invoice:id,invoice_number,total_centavos,status'])),
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/hmo-claims/{claimId}
     */
    public function update(UpdateHmoClaimRequest $request, string $claimId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may update HMO claims.',
            ], Response::HTTP_FORBIDDEN);
        }

        $claim = HmoClaim::query()->find($claimId);
        if ($claim === null) {
            return response()->json(['message' => 'HMO claim not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();

        if (array_key_exists('invoice_id', $data) && $data['invoice_id'] !== null) {
            if (! Invoice::query()->where('id', $data['invoice_id'])->exists()) {
                return response()->json(['message' => 'Invoice not found in this clinic.'], Response::HTTP_NOT_FOUND);
            }
        }

        if (isset($data['submitted_at']) && $data['submitted_at'] !== null) {
            $data['submitted_at'] = Carbon::parse((string) $data['submitted_at']);
        }
        if (isset($data['settled_at']) && $data['settled_at'] !== null) {
            $data['settled_at'] = Carbon::parse((string) $data['settled_at']);
        }

        if (isset($data['status'])) {
            if ($data['status'] === HmoClaim::STATUS_SUBMITTED && $claim->submitted_at === null && ! isset($data['submitted_at'])) {
                $data['submitted_at'] = now();
            }
            if ($data['status'] === HmoClaim::STATUS_PAID && $claim->settled_at === null && ! isset($data['settled_at'])) {
                $data['settled_at'] = now();
            }
        }

        $claim->fill($data);
        $claim->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'hmo_claim.updated',
            'auditable_type' => HmoClaim::class,
            'auditable_id' => $claim->id,
            'metadata_json' => [
                'updated_fields' => array_keys($data),
                'status' => $claim->status,
                'approved_amount_centavos' => $claim->approved_amount_centavos,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'HMO claim updated.',
            'claim' => $this->serializeClaim($claim->load(['patient', 'invoice:id,invoice_number,total_centavos,status'])),
        ]);
    }

    /**
     * DELETE /api/v1/hmo-claims/{claimId}
     */
    public function destroy(Request $request, string $claimId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may archive HMO claims.',
            ], Response::HTTP_FORBIDDEN);
        }

        $claim = HmoClaim::query()->find($claimId);
        if ($claim === null) {
            return response()->json(['message' => 'HMO claim not found.'], Response::HTTP_NOT_FOUND);
        }

        $claim->delete();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'hmo_claim.archived',
            'auditable_type' => HmoClaim::class,
            'auditable_id' => $claim->id,
            'metadata_json' => [
                'hmo_provider' => $claim->hmo_provider,
                'loa_number' => $claim->loa_number,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'HMO claim archived.',
        ]);
    }

    private function hasStaffRole(User $user): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->where('is_active', true)
            ->exists();
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeClaim(HmoClaim $claim): array
    {
        return [
            'id' => $claim->id,
            'clinic_id' => $claim->clinic_id,
            'patient_id' => $claim->patient_id,
            'patient_name' => $claim->relationLoaded('patient') && $claim->patient !== null
                ? trim($claim->patient->first_name.' '.$claim->patient->last_name)
                : null,
            'invoice_id' => $claim->invoice_id,
            'invoice_number' => $claim->relationLoaded('invoice') ? $claim->invoice?->invoice_number : null,
            'hmo_provider' => $claim->hmo_provider,
            'loa_number' => $claim->loa_number,
            'claim_amount_centavos' => $claim->claim_amount_centavos,
            'approved_amount_centavos' => $claim->approved_amount_centavos,
            'status' => $claim->status,
            'submitted_at' => $claim->submitted_at?->toIso8601String(),
            'settled_at' => $claim->settled_at?->toIso8601String(),
            'notes' => $claim->notes,
            'created_at' => $claim->created_at?->toIso8601String(),
            'updated_at' => $claim->updated_at?->toIso8601String(),
        ];
    }
}
