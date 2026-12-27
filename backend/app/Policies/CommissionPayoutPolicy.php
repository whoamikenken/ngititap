<?php

declare(strict_types=1);

namespace App\Policies;

use App\Models\ClinicMembership;
use App\Models\CommissionPayout;
use App\Models\User;

class CommissionPayoutPolicy
{
    public function viewAny(User $user): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->where('is_active', true)
            ->exists();
    }

    public function view(User $user, CommissionPayout $payout): bool
    {
        if (ClinicMembership::isActiveOwnerForUser($user->id)) {
            return true;
        }

        $isPractitioner = ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->where('is_active', true)
            ->exists();

        return $isPractitioner
            && $payout->dentist_user_id === $user->id
            && in_array($payout->status, [CommissionPayout::STATUS_FINALIZED, CommissionPayout::STATUS_PAID], true);
    }

    public function create(User $user): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    public function finalize(User $user, CommissionPayout $payout): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    public function markPaid(User $user, CommissionPayout $payout): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    public function delete(User $user, CommissionPayout $payout): bool
    {
        return ClinicMembership::isActiveOwnerForUser($user->id);
    }
}
