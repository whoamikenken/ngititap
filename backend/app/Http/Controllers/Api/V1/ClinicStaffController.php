<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\InviteStaffRequest;
use App\Http\Requests\Api\V1\UpdateStaffMembershipRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class ClinicStaffController extends Controller
{
    /**
     * Display sort weight for staff roles (owners first).
     *
     * @var array<string, int>
     */
    private const ROLE_SORT_ORDER = [
        ClinicMembership::ROLE_OWNER => 0,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST => 1,
        ClinicMembership::ROLE_HYGIENIST => 2,
        ClinicMembership::ROLE_RECEPTIONIST => 3,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/clinic/staff
     * Owner-only listing of active & inactive clinic staff memberships joined with users.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($user->id)) {
            return response()->json([
                'message' => 'Only clinic owners may view the clinic staff roster.',
            ], Response::HTTP_FORBIDDEN);
        }

        $memberships = ClinicMembership::query()
            ->with('user:id,name,email,phone')
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->get()
            ->sortBy(static function (ClinicMembership $membership): array {
                return [
                    $membership->is_active ? 0 : 1,
                    self::ROLE_SORT_ORDER[$membership->role] ?? 99,
                    strtolower($membership->user?->name ?? ''),
                ];
            })
            ->values();

        $activeCount = $memberships->where('is_active', true)->count();
        $activeOwnerCount = $memberships
            ->where('is_active', true)
            ->where('role', ClinicMembership::ROLE_OWNER)
            ->count();

        return response()->json([
            'data' => $memberships
                ->map(fn (ClinicMembership $membership): array => $this->serializeMembership($membership))
                ->values(),
            'meta' => [
                'total' => $memberships->count(),
                'active_count' => $activeCount,
                'active_owner_count' => $activeOwnerCount,
            ],
        ]);
    }

    /**
     * POST /api/v1/clinic/staff/invite
     * Owner-only staff invitation. Creates or reuses global User, creates or reactivates
     * ClinicMembership inside active TenantContext, and writes audit_logs (staff.invited).
     */
    public function invite(InviteStaffRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $actor = $request->user();

        abort_if($clinic === null || $actor === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($actor->id)) {
            return response()->json([
                'message' => 'Only clinic owners may invite clinic staff.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $targetUser = User::query()->where('email', $data['email'])->first();
        $userCreated = false;
        $temporaryPassword = null;

        if ($targetUser === null) {
            $plainPassword = is_string($data['password'] ?? null) && $data['password'] !== ''
                ? $data['password']
                : Str::password(14);

            $targetUser = User::query()->create([
                'name' => $data['name'],
                'email' => $data['email'],
                'phone' => $data['phone'] ?? null,
                'password' => Hash::make($plainPassword),
            ]);

            $userCreated = true;
            $temporaryPassword = $plainPassword;
        }

        $existingMembership = ClinicMembership::query()
            ->where('user_id', $targetUser->id)
            ->first();

        $reactivated = false;
        $previousRole = null;

        if ($existingMembership !== null) {
            if ($existingMembership->is_active && in_array($existingMembership->role, ClinicMembership::STAFF_ROLES, true)) {
                return response()->json([
                    'message' => 'This user is already an active staff member of this clinic.',
                    'errors' => [
                        'email' => ['This user is already an active staff member of this clinic.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $previousRole = $existingMembership->role;
            $reactivated = ! $existingMembership->is_active;

            $existingMembership->role = $data['role'];
            $existingMembership->is_active = true;
            $existingMembership->save();

            $membership = $existingMembership;
        } else {
            $membership = ClinicMembership::query()->create([
                'clinic_id' => $clinic->id,
                'user_id' => $targetUser->id,
                'role' => $data['role'],
                'is_active' => true,
            ]);
        }

        $membership->setRelation('user', $targetUser);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'staff.invited',
            'auditable_type' => ClinicMembership::class,
            'auditable_id' => $membership->id,
            'metadata_json' => [
                'invited_user_id' => $targetUser->id,
                'invited_email' => $targetUser->email,
                'role' => $membership->role,
                'user_created' => $userCreated,
                'reactivated' => $reactivated,
                'previous_role' => $previousRole,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => $reactivated
                ? 'Staff membership reactivated successfully.'
                : 'Staff member invited successfully.',
            'staff' => $this->serializeMembership($membership),
            'user_created' => $userCreated,
            'reactivated' => $reactivated,
            'temporary_password' => $temporaryPassword,
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/clinic/staff/{membershipId}
     * Owner-only staff role update or activation/deactivation.
     * Strictly prevents demoting or deactivating the last active owner in the clinic (422).
     */
    public function update(UpdateStaffMembershipRequest $request, string $membershipId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $actor = $request->user();

        abort_if($clinic === null || $actor === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($actor->id)) {
            return response()->json([
                'message' => 'Only clinic owners may manage staff roles and status.',
            ], Response::HTTP_FORBIDDEN);
        }

        $membership = ClinicMembership::query()
            ->with('user:id,name,email,phone')
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->find($membershipId);

        if ($membership === null) {
            return response()->json([
                'message' => 'Staff membership not found.',
            ], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();

        $previousRole = $membership->role;
        $previousIsActive = $membership->is_active;

        $nextRole = $validated['role'] ?? $previousRole;
        $nextIsActive = array_key_exists('is_active', $validated)
            ? (bool) $validated['is_active']
            : $previousIsActive;

        $isCurrentlyActiveOwner = $previousRole === ClinicMembership::ROLE_OWNER && $previousIsActive;
        $willRemainActiveOwner = $nextRole === ClinicMembership::ROLE_OWNER && $nextIsActive;

        if ($isCurrentlyActiveOwner && ! $willRemainActiveOwner) {
            $activeOwnerCount = ClinicMembership::query()
                ->where('role', ClinicMembership::ROLE_OWNER)
                ->where('is_active', true)
                ->lockForUpdate()
                ->pluck('id')
                ->count();

            if ($activeOwnerCount <= 1) {
                $errors = [];
                if ($nextRole !== ClinicMembership::ROLE_OWNER) {
                    $errors['role'] = ['Cannot demote the last active owner of the clinic.'];
                }
                if (! $nextIsActive) {
                    $errors['is_active'] = ['Cannot deactivate the last active owner of the clinic.'];
                }

                return response()->json([
                    'message' => 'Cannot demote or deactivate the last active owner of the clinic.',
                    'errors' => $errors,
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $roleChanged = $nextRole !== $previousRole;
        $statusChanged = $nextIsActive !== $previousIsActive;

        $membership->role = $nextRole;
        $membership->is_active = $nextIsActive;
        $membership->save();

        if ($roleChanged) {
            AuditLog::query()->create([
                'clinic_id' => $clinic->id,
                'actor_user_id' => $actor->id,
                'action' => 'staff.role_updated',
                'auditable_type' => ClinicMembership::class,
                'auditable_id' => $membership->id,
                'metadata_json' => [
                    'target_user_id' => $membership->user_id,
                    'previous_role' => $previousRole,
                    'new_role' => $nextRole,
                ],
                'ip_address' => $request->ip(),
            ]);
        }

        if ($statusChanged) {
            AuditLog::query()->create([
                'clinic_id' => $clinic->id,
                'actor_user_id' => $actor->id,
                'action' => $nextIsActive ? 'staff.reactivated' : 'staff.deactivated',
                'auditable_type' => ClinicMembership::class,
                'auditable_id' => $membership->id,
                'metadata_json' => [
                    'target_user_id' => $membership->user_id,
                    'role' => $nextRole,
                    'previous_is_active' => $previousIsActive,
                    'is_active' => $nextIsActive,
                ],
                'ip_address' => $request->ip(),
            ]);
        }

        $remainingActiveOwners = ClinicMembership::query()
            ->where('role', ClinicMembership::ROLE_OWNER)
            ->where('is_active', true)
            ->count();

        return response()->json([
            'message' => 'Staff membership updated.',
            'staff' => $this->serializeMembership($membership),
            'meta' => [
                'active_owner_count' => $remainingActiveOwners,
            ],
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeMembership(ClinicMembership $membership): array
    {
        return [
            'id' => $membership->id,
            'clinic_id' => $membership->clinic_id,
            'user_id' => $membership->user_id,
            'role' => $membership->role,
            'is_active' => $membership->is_active,
            'user' => $membership->user !== null ? [
                'id' => $membership->user->id,
                'name' => $membership->user->name,
                'email' => $membership->user->email,
                'phone' => $membership->user->phone,
            ] : null,
            'created_at' => $membership->created_at?->toIso8601String(),
            'updated_at' => $membership->updated_at?->toIso8601String(),
        ];
    }
}
