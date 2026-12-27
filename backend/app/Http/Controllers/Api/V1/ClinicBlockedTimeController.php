<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreClinicBlockedTimeRequest;
use App\Models\AuditLog;
use App\Models\ClinicBlockedTime;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class ClinicBlockedTimeController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/clinic/blocked-times
     * Staff-only listing of clinic-wide holidays, lunch breaks, and practitioner leave blocks.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->isActiveStaff($user)) {
            return response()->json([
                'message' => 'Only clinic staff may view clinic blocked times.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = ClinicBlockedTime::query()->with('dentist:id,name');

        $dentistId = trim((string) $request->query('dentist_user_id', ''));
        if ($dentistId !== '') {
            if (! Str::isUuid($dentistId)) {
                return response()->json([
                    'message' => 'Invalid dentist_user_id filter.',
                    'errors' => ['dentist_user_id' => ['Must be a valid UUID.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('dentist_user_id', $dentistId);
        }

        $fromParam = trim((string) $request->query('from', ''));
        if ($fromParam !== '') {
            try {
                $from = Carbon::parse($fromParam);
                $query->where('ends_at', '>', $from);
            } catch (\Throwable) {
                return response()->json([
                    'message' => 'Invalid from date filter.',
                    'errors' => ['from' => ['Must be a valid date/datetime string.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $toParam = trim((string) $request->query('to', ''));
        if ($toParam !== '') {
            try {
                $to = Carbon::parse($toParam);
                $query->where('starts_at', '<', $to);
            } catch (\Throwable) {
                return response()->json([
                    'message' => 'Invalid to date filter.',
                    'errors' => ['to' => ['Must be a valid date/datetime string.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $blocks = $query
            ->orderBy('starts_at')
            ->limit(250)
            ->get();

        return response()->json([
            'data' => $blocks->map(fn (ClinicBlockedTime $b): array => $this->serializeBlockedTime($b))->values(),
            'meta' => [
                'total' => $blocks->count(),
                'timezone' => $clinic->resolvedTimezone(),
            ],
        ]);
    }

    /**
     * POST /api/v1/clinic/blocked-times
     * Staff-only creation of a clinic-wide or dentist-specific blocked time interval.
     */
    public function store(StoreClinicBlockedTimeRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->isActiveStaff($user)) {
            return response()->json([
                'message' => 'Only clinic staff may create clinic blocked times.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();
        $dentistUserId = $data['dentist_user_id'] ?? null;

        if ($dentistUserId !== null) {
            $isProvider = ClinicMembership::query()
                ->where('user_id', $dentistUserId)
                ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
                ->where('is_active', true)
                ->exists();

            if (! $isProvider) {
                return response()->json([
                    'message' => 'Selected dentist is not an active clinical provider in this clinic.',
                    'errors' => ['dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $startsAt = Carbon::parse((string) $data['starts_at'])->utc();
        $endsAt = Carbon::parse((string) $data['ends_at'])->utc();

        $block = ClinicBlockedTime::query()->create([
            'clinic_id' => $clinic->id,
            'dentist_user_id' => $dentistUserId,
            'starts_at' => $startsAt,
            'ends_at' => $endsAt,
            'reason' => $data['reason'],
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic_blocked_time.created',
            'auditable_type' => ClinicBlockedTime::class,
            'auditable_id' => $block->id,
            'metadata_json' => [
                'dentist_user_id' => $block->dentist_user_id,
                'starts_at' => $block->starts_at?->toIso8601String(),
                'ends_at' => $block->ends_at?->toIso8601String(),
                'reason' => $block->reason,
            ],
            'ip_address' => $request->ip(),
        ]);

        $block->load('dentist:id,name');

        return response()->json([
            'message' => 'Blocked time created.',
            'blocked_time' => $this->serializeBlockedTime($block),
        ], Response::HTTP_CREATED);
    }

    /**
     * DELETE /api/v1/clinic/blocked-times/{id}
     * Staff-only soft-delete of a blocked time interval.
     */
    public function destroy(Request $request, string $id): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->isActiveStaff($user)) {
            return response()->json([
                'message' => 'Only clinic staff may remove clinic blocked times.',
            ], Response::HTTP_FORBIDDEN);
        }

        $block = ClinicBlockedTime::query()->find($id);
        if ($block === null) {
            return response()->json(['message' => 'Blocked time not found.'], Response::HTTP_NOT_FOUND);
        }

        $block->delete(); // SoftDeletes

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic_blocked_time.deleted',
            'auditable_type' => ClinicBlockedTime::class,
            'auditable_id' => $block->id,
            'metadata_json' => [
                'reason' => $block->reason,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Blocked time removed.',
        ]);
    }

    private function isActiveStaff(User $user): bool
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
    private function serializeBlockedTime(ClinicBlockedTime $block): array
    {
        return [
            'id' => $block->id,
            'clinic_id' => $block->clinic_id,
            'dentist_user_id' => $block->dentist_user_id,
            'dentist' => $block->relationLoaded('dentist') && $block->dentist !== null
                ? [
                    'id' => $block->dentist->id,
                    'name' => $block->dentist->name,
                ]
                : null,
            'starts_at' => $block->starts_at?->toIso8601String(),
            'ends_at' => $block->ends_at?->toIso8601String(),
            'reason' => $block->reason,
            'created_at' => $block->created_at?->toIso8601String(),
            'updated_at' => $block->updated_at?->toIso8601String(),
        ];
    }
}
