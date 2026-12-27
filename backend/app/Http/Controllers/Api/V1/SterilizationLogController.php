<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreSterilizationLogRequest;
use App\Http\Requests\Api\V1\UpdateSterilizationLogRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\SterilizationLog;
use App\Models\User;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Symfony\Component\HttpFoundation\Response;

class SterilizationLogController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/sterilization-logs
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may view autoclave sterilization logs.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = SterilizationLog::query()->with('operator:id,name');

        $spore = trim((string) $request->query('spore_test_result', ''));
        if ($spore !== '' && in_array($spore, SterilizationLog::SPORE_RESULTS, true)) {
            $query->where('spore_test_result', $spore);
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(static function ($q) use ($like): void {
                $q->where('cycle_number', 'ilike', $like)
                    ->orWhere('autoclave_unit', 'ilike', $like)
                    ->orWhere('notes', 'ilike', $like);
            });
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderByDesc('completed_at')
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $logs = collect($paginator->items());

        $allCounts = SterilizationLog::query()
            ->selectRaw('spore_test_result, COUNT(*) AS cnt')
            ->groupBy('spore_test_result')
            ->pluck('cnt', 'spore_test_result');

        return response()->json([
            'data' => $logs->map(fn (SterilizationLog $log): array => $this->serializeLog($log))->values(),
            'meta' => [
                'total' => (int) $allCounts->sum(),
                'pass_count' => (int) ($allCounts[SterilizationLog::SPORE_PASS] ?? 0),
                'fail_count' => (int) ($allCounts[SterilizationLog::SPORE_FAIL] ?? 0),
                'pending_count' => (int) ($allCounts[SterilizationLog::SPORE_PENDING] ?? 0),
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * POST /api/v1/sterilization-logs
     */
    public function store(StoreSterilizationLogRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may log autoclave sterilization cycles.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $log = SterilizationLog::query()->create([
            'clinic_id' => $clinic->id,
            'cycle_number' => trim((string) $data['cycle_number']),
            'autoclave_unit' => trim((string) $data['autoclave_unit']),
            'temperature_c' => (float) $data['temperature_c'],
            'pressure_psi' => (float) $data['pressure_psi'],
            'duration_minutes' => (int) $data['duration_minutes'],
            'spore_test_result' => $data['spore_test_result'] ?? SterilizationLog::SPORE_PENDING,
            'operator_user_id' => $user->id,
            'completed_at' => isset($data['completed_at']) && $data['completed_at'] !== null
                ? Carbon::parse((string) $data['completed_at'])
                : now(),
            'notes' => isset($data['notes']) && trim((string) $data['notes']) !== ''
                ? trim((string) $data['notes'])
                : null,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'sterilization_log.created',
            'auditable_type' => SterilizationLog::class,
            'auditable_id' => $log->id,
            'metadata_json' => [
                'cycle_number' => $log->cycle_number,
                'autoclave_unit' => $log->autoclave_unit,
                'spore_test_result' => $log->spore_test_result,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Autoclave sterilization cycle logged.',
            'log' => $this->serializeLog($log->load('operator:id,name')),
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/sterilization-logs/{logId}
     */
    public function update(UpdateSterilizationLogRequest $request, string $logId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may update sterilization logs.',
            ], Response::HTTP_FORBIDDEN);
        }

        $log = SterilizationLog::query()->find($logId);
        if ($log === null) {
            return response()->json(['message' => 'Sterilization log not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        if (isset($data['completed_at'])) {
            $data['completed_at'] = Carbon::parse((string) $data['completed_at']);
        }

        $log->fill($data);
        $log->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'sterilization_log.updated',
            'auditable_type' => SterilizationLog::class,
            'auditable_id' => $log->id,
            'metadata_json' => [
                'updated_fields' => array_keys($data),
                'spore_test_result' => $log->spore_test_result,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Sterilization log updated.',
            'log' => $this->serializeLog($log->load('operator:id,name')),
        ]);
    }

    /**
     * DELETE /api/v1/sterilization-logs/{logId}
     */
    public function destroy(Request $request, string $logId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may archive sterilization logs.',
            ], Response::HTTP_FORBIDDEN);
        }

        $log = SterilizationLog::query()->find($logId);
        if ($log === null) {
            return response()->json(['message' => 'Sterilization log not found.'], Response::HTTP_NOT_FOUND);
        }

        $log->delete(); // SoftDeletes — RA 9484 clinical retention

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'sterilization_log.archived',
            'auditable_type' => SterilizationLog::class,
            'auditable_id' => $log->id,
            'metadata_json' => [
                'cycle_number' => $log->cycle_number,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Sterilization log archived.',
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
    private function serializeLog(SterilizationLog $log): array
    {
        return [
            'id' => $log->id,
            'clinic_id' => $log->clinic_id,
            'cycle_number' => $log->cycle_number,
            'autoclave_unit' => $log->autoclave_unit,
            'temperature_c' => (float) $log->temperature_c,
            'pressure_psi' => (float) $log->pressure_psi,
            'duration_minutes' => $log->duration_minutes,
            'spore_test_result' => $log->spore_test_result,
            'operator_user_id' => $log->operator_user_id,
            'operator_name' => $log->relationLoaded('operator') ? $log->operator?->name : null,
            'completed_at' => $log->completed_at?->toIso8601String(),
            'notes' => $log->notes,
            'created_at' => $log->created_at?->toIso8601String(),
            'updated_at' => $log->updated_at?->toIso8601String(),
        ];
    }
}
