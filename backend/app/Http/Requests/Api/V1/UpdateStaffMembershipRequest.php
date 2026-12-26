<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\ClinicMembership;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateStaffMembershipRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        if ($user === null) {
            return false;
        }

        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    protected function failedAuthorization(): void
    {
        throw new AuthorizationException('Only clinic owners may manage staff roles and status.');
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'role' => ['sometimes', 'required', 'string', Rule::in(ClinicMembership::STAFF_ROLES)],
            'is_active' => ['sometimes', 'required', 'boolean'],
        ];
    }
}
