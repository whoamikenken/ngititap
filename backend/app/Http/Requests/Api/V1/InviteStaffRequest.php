<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\ClinicMembership;
use App\Support\PhoneNormalizer;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class InviteStaffRequest extends FormRequest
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
        throw new AuthorizationException('Only clinic owners may invite clinic staff.');
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('email'))) {
            $this->merge([
                'email' => strtolower(trim($this->input('email'))),
            ]);
        }

        if (is_string($this->input('name'))) {
            $this->merge([
                'name' => trim($this->input('name')),
            ]);
        }

        if (is_string($this->input('phone')) && trim($this->input('phone')) !== '') {
            $normalized = PhoneNormalizer::normalizePh($this->input('phone'));
            if ($normalized !== null) {
                $this->merge(['phone' => $normalized]);
            }
        }

        if (is_string($this->input('password')) && trim($this->input('password')) === '') {
            $this->merge(['password' => null]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'min:2', 'max:160'],
            'email' => ['required', 'string', 'email:rfc', 'max:255'],
            'role' => ['required', 'string', Rule::in(ClinicMembership::STAFF_ROLES)],
            'phone' => ['nullable', 'string', 'regex:/^\+639\d{9}$/'],
            'password' => ['nullable', 'string', 'min:8', 'max:128'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'phone.regex' => 'Phone number must be a valid Philippine mobile number (+639XXXXXXXXX or 09XXXXXXXXX).',
        ];
    }
}
