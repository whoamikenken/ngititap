<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicalNote;
use App\Models\ClinicMembership;
use App\Models\User;

/**
 * Strict RBAC for private clinical SOAP notes.
 *
 * Receptionists and patients are unconditionally blocked from BOTH reading
 * (`viewAny`, `view`) AND mutating (`create`, `update`, `delete`) private
 * clinical SOAP notes (`403 Forbidden`).
 */
class ClinicalNotePolicy
{
    /** @var list<string> */
    public const CLINICAL_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
    ];

    public function viewAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function view(User $user, ClinicalNote $clinicalNote): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function create(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function updateAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function update(User $user, ClinicalNote $clinicalNote): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function deleteAny(User $user): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
    }

    public function delete(User $user, ClinicalNote $clinicalNote): bool
    {
        return $this->hasActiveRole($user, self::CLINICAL_ROLES);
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
