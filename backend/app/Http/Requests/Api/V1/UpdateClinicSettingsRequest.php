<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateClinicSettingsRequest extends FormRequest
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
        throw new AuthorizationException('Only clinic owners may update clinic profile settings.');
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('name'))) {
            $this->merge([
                'name' => trim($this->input('name')),
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['sometimes', 'required', 'string', 'min:2', 'max:160'],
            'tax_status' => ['sometimes', 'required', 'string', Rule::in(Clinic::TAX_STATUSES)],
            'default_tooth_notation' => ['sometimes', 'required', 'string', Rule::in(Clinic::TOOTH_NOTATIONS)],
        ];
    }
}
