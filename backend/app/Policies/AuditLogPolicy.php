<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicMembership;
use App\Models\User;

/**
 * RA 10173 Compliance Audit Trail RBAC.
 *
 * - Clinic owners may inspect and export the full clinic-wide audit trail.
 * - Clinical staff (owner, associate dentist, hygienist) may view a patient-scoped
 *   activity timeline with sensitive staff authentication metadata omitted.
 * - Receptionists and patients are blocked from audit log endpoints (403 Forbidden).
 */
class AuditLogPolicy
{
    /** @var list<string> */
    public const CLINICAL_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
    ];

    public function viewAny(User $user): bool
    {
        return $this->hasActiveRole($user, [ClinicMembership::ROLE_OWNER]);
    }

    public function viewPatientTimeline(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function export(User $user): bool
    {
        return $this->hasActiveRole($user, [ClinicMembership::ROLE_OWNER]);
    }

    /**
     * @param  list<string>  $roles
     */
    private function hasActiveRole(User $user, array $roles): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', $roles)
            ->where('is_active', true)
            ->exists();
    }
}
