<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicMembership;
use App\Models\OdontogramEntry;
use App\Models\User;

class OdontogramEntryPolicy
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

    public function create(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
    }

    public function deleteAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_MUTATION_ROLES);
    }

    public function delete(User $user, OdontogramEntry $entry): bool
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
