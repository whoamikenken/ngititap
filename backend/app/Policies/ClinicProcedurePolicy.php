<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicMembership;
use App\Models\ClinicProcedure;
use App\Models\User;

class ClinicProcedurePolicy
{
    public function viewAny(User $user): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->where('is_active', true)
            ->exists();
    }

    public function view(User $user, ClinicProcedure $procedure): bool
    {
        return $this->viewAny($user);
    }

    public function create(User $user): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    public function update(User $user, ClinicProcedure $procedure): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    public function delete(User $user, ClinicProcedure $procedure): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }
}
