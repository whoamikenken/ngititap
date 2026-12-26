<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicMembership;
use App\Models\TreatmentPlan;
use App\Models\User;

/**
 * RBAC for phased treatment plans.
 *
 * Clinic staff (`owner`, `associate_dentist`, `hygienist`, `receptionist`) may
 * view treatment plans for scheduling and billing coordination, while clinical
 * mutations (`create`, `update`, `delete`) are restricted to `owner`,
 * `associate_dentist`, and `hygienist`.
 */
class TreatmentPlanPolicy
{
    /** @var list<string> */
    public const READ_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    /** @var list<string> */
    public const CLINICAL_MUTATION_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
    ];

    public function viewAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::READ_ROLES);
    }

    public function view(User $user, TreatmentPlan $treatmentPlan): bool
    {
        return $this->hasActiveRole($user, self::READ_ROLES);
    }

    public function create(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
    }

    public function updateAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
    }

    public function update(User $user, TreatmentPlan $treatmentPlan): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
    }

    public function deleteAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
    }

    public function delete(User $user, TreatmentPlan $treatmentPlan): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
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
