<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\LoginRequest;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Services\AuditLogger;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpFoundation\Response;

class AuthController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function login(LoginRequest $request): JsonResponse
    {
        $credentials = $request->validated();

        $user = User::query()->where('email', $credentials['email'])->first();

        if ($user === null || ! Hash::check($credentials['password'], $user->password)) {
            if ($user !== null) {
                $this->recordStaffAuthEvent(
                    request: $request,
                    user: $user,
                    memberships: $user->activeClinicMemberships(),
                    action: 'auth.staff_login_failed',
                    metadata: [
                        'email' => $user->email,
                        'reason' => 'invalid_credentials',
                    ],
                );
            }

            return response()->json([
                'message' => 'Invalid email or password.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        $deviceName = $credentials['device_name'] ?? 'web-pwa';
        $token = $user->createToken($deviceName)->plainTextToken;
        $memberships = $user->activeClinicMemberships();

        $this->recordStaffAuthEvent(
            request: $request,
            user: $user,
            memberships: $memberships,
            action: 'auth.staff_login',
            metadata: [
                'email' => $user->email,
                'device_name' => $deviceName,
            ],
        );

        return response()->json([
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone,
            ],
            'memberships' => $memberships,
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        /** @var User $user */
        $user = $request->user();

        return response()->json([
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone,
            ],
            'memberships' => $user->activeClinicMemberships(),
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        /** @var User|null $user */
        $user = $request->user();
        $token = $user?->currentAccessToken();
        $tokenName = is_object($token) && isset($token->name) ? (string) $token->name : null;

        $token?->delete();

        if ($user !== null) {
            $this->recordStaffAuthEvent(
                request: $request,
                user: $user,
                memberships: $user->activeClinicMemberships(),
                action: 'auth.staff_logout',
                metadata: [
                    'email' => $user->email,
                    'device_name' => $tokenName,
                ],
            );
        }

        return response()->json([
            'message' => 'Logged out successfully.',
        ]);
    }

    /**
     * Safely record staff authentication audit events inside transaction-scoped PostgreSQL RLS.
     *
     * When a clinic slug is provided via request header/subdomain, logs only if the user holds an
     * active staff membership in that clinic (preventing cross-tenant writes). Otherwise logs for
     * each clinic where the user holds an active staff role. Patient-only users are skipped.
     *
     * @param  list<array{membership_id: string, clinic_id: string, clinic_slug: string, clinic_name: string, role: string, is_active: bool}>  $memberships
     * @param  array<string, mixed>  $metadata
     */
    private function recordStaffAuthEvent(
        Request $request,
        User $user,
        array $memberships,
        string $action,
        array $metadata,
    ): void {
        $staffMemberships = array_values(array_filter(
            $memberships,
            static fn (array $membership): bool => $membership['is_active']
                && in_array($membership['role'], ClinicMembership::STAFF_ROLES, true),
        ));

        if ($staffMemberships === []) {
            return;
        }

        $requestedSlug = $this->tenantContext->resolveSlugFromRequest($request);
        if ($requestedSlug !== null) {
            $staffMemberships = array_values(array_filter(
                $staffMemberships,
                static fn (array $membership): bool => $membership['clinic_slug'] === $requestedSlug,
            ));
        }

        foreach ($staffMemberships as $membership) {
            $clinic = Clinic::query()->find($membership['clinic_id']);
            if ($clinic === null) {
                continue;
            }

            $this->tenantContext->runInTransaction($clinic, static function () use ($request, $user, $membership, $action, $metadata): void {
                AuditLogger::record(
                    action: $action,
                    auditable: $user,
                    metadata: [
                        ...$metadata,
                        'role' => $membership['role'],
                        'clinic_slug' => $membership['clinic_slug'],
                    ],
                    actorUserId: $user->id,
                    ipAddress: $request->ip(),
                );
            });
        }
    }
}
