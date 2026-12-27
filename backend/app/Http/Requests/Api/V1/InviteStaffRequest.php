<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\ClinicMembership;
use App\Support\PhoneNormalizer;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class InviteStaffRequest extends FormRequest
{
    private const AVAILABILITY_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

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

        foreach (['prc_license_number', 'specialty', 'chair_assignment'] as $field) {
            if (is_string($this->input($field))) {
                $trimmed = trim($this->input($field));
                $this->merge([$field => $trimmed === '' ? null : $trimmed]);
            }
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
            'prc_license_number' => ['nullable', 'string', 'max:64'],
            'specialty' => ['nullable', 'string', 'max:120'],
            'commission_rate_bps' => ['nullable', 'integer', 'min:0', 'max:10000'],
            'chair_assignment' => ['nullable', 'string', 'max:64'],
            'availability_json' => ['nullable', 'array', 'max:14'],
            'availability_json.*.day' => ['required', 'string', Rule::in(self::AVAILABILITY_DAYS)],
            'availability_json.*.start' => ['required', 'string', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
            'availability_json.*.end' => ['required', 'string', 'regex:/^([01]\d|2[0-3]):[0-5]\d$/'],
        ];
    }

    public function withValidator(Validator $validator): void
    {
        $validator->after(function (Validator $validator): void {
            $slots = $this->input('availability_json');
            if (! is_array($slots)) {
                return;
            }

            foreach ($slots as $idx => $slot) {
                if (! is_array($slot)) {
                    continue;
                }

                $start = $slot['start'] ?? null;
                $end = $slot['end'] ?? null;

                if (
                    is_string($start)
                    && is_string($end)
                    && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $start) === 1
                    && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $end) === 1
                    && $end <= $start
                ) {
                    $validator->errors()->add(
                        "availability_json.{$idx}.end",
                        'Availability end time must be after start time.'
                    );
                }
            }
        });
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
