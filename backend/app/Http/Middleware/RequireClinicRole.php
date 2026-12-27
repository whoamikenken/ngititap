<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Enforces active clinic membership & role requirements inside an active tenant request,
 * caching the resolved ClinicMembership on TenantContext for downstream controllers/policies.
 *
 * Supports named role groups (`staff`, `clinical`, `practitioner`, `dentist`, `any`/`member`)
 * as well as explicit role names (`owner`, `associate_dentist`, `hygienist`, `receptionist`, `patient`).
 *
 * Examples:
 * - middleware('clinic.role:owner')
 * - middleware('clinic.role:staff')
 * - middleware('clinic.role:clinical')
 * - middleware('clinic.role:owner,associate_dentist')
 */
class RequireClinicRole
{
    /**
     * Named role group expansions.
     *
     * @var array<string, list<string>>
     */
    private const ROLE_GROUPS = [
        'staff' => ClinicMembership::STAFF_ROLES,
        'clinical' => ClinicMembership::PRACTITIONER_ROLES,
        'practitioner' => ClinicMembership::PRACTITIONER_ROLES,
        'dentist' => [
            ClinicMembership::ROLE_OWNER,
            ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ],
        'any' => ClinicMembership::ROLES,
        'member' => ClinicMembership::ROLES,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(Request $request, Closure $next, string ...$roles): Response
    {
        $user = $request->user();
        if (! $user instanceof User) {
            return response()->json([
                'message' => 'Unauthenticated.',
            ], Response::HTTP_UNAUTHORIZED);
        }

        $clinic = $this->tenantContext->clinic();
        if ($clinic === null) {
            return response()->json([
                'message' => 'Clinic tenant context is required.',
            ], Response::HTTP_NOT_FOUND);
        }

        $membership = $this->tenantContext->resolveMembership($user);
        if ($membership === null) {
            return response()->json([
                'message' => 'You do not have an active membership in this clinic.',
            ], Response::HTTP_FORBIDDEN);
        }

        $allowedRoles = self::expandRoles($roles);
        if ($allowedRoles !== [] && ! in_array($membership->role, $allowedRoles, true)) {
            return response()->json([
                'message' => 'You do not have the required clinic role to perform this action.',
            ], Response::HTTP_FORBIDDEN);
        }

        return $next($request);
    }

    /**
     * Expand role group aliases and explicit role names into a flat list of ClinicMembership roles.
     *
     * @param  list<string>  $roles
     * @return list<string>
     */
    public static function expandRoles(array $roles): array
    {
        $expanded = [];

        foreach ($roles as $token) {
            foreach (explode('|', $token) as $part) {
                $normalized = strtolower(trim($part));
                if ($normalized === '') {
                    continue;
                }

                if (isset(self::ROLE_GROUPS[$normalized])) {
                    foreach (self::ROLE_GROUPS[$normalized] as $role) {
                        $expanded[] = $role;
                    }
                } else {
                    $expanded[] = $normalized;
                }
            }
        }

        return array_values(array_unique($expanded));
    }
}
