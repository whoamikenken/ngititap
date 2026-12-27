<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\ClinicMembership;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class UpdateStaffMembershipRequest extends FormRequest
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
        throw new AuthorizationException('Only clinic owners may manage staff roles and status.');
    }

    protected function prepareForValidation(): void
    {
        foreach (['prc_license_number', 'specialty', 'chair_assignment'] as $field) {
            if ($this->has($field) && is_string($this->input($field))) {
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
            'role' => ['sometimes', 'required', 'string', Rule::in(ClinicMembership::STAFF_ROLES)],
            'is_active' => ['sometimes', 'required', 'boolean'],
            'prc_license_number' => ['sometimes', 'nullable', 'string', 'max:64'],
            'specialty' => ['sometimes', 'nullable', 'string', 'max:120'],
            'commission_rate_bps' => ['sometimes', 'required', 'integer', 'min:0', 'max:10000'],
            'chair_assignment' => ['sometimes', 'nullable', 'string', 'max:64'],
            'availability_json' => ['sometimes', 'nullable', 'array', 'max:14'],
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
}
