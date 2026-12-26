<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicMembership;
use App\Models\PatientFile;
use App\Models\User;

class PatientFilePolicy
{
    /** @var list<string> */
    public const STAFF_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    /** @var list<string> */
    public const ARCHIVE_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
    ];

    public function viewAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::STAFF_ROLES);
    }

    public function view(User $user, PatientFile $file): bool
    {
        return $this->hasActiveRole($user, self::STAFF_ROLES);
    }

    public function create(User $user): bool
    {
        return $this->hasActiveRole($user, self::STAFF_ROLES);
    }

    public function deleteAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::ARCHIVE_ROLES);
    }

    public function delete(User $user, PatientFile $file): bool
    {
        return $this->hasActiveRole($user, self::ARCHIVE_ROLES);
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
