<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Support\PhoneNormalizer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class RegisterPatientRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('email'))) {
            $this->merge([
                'email' => strtolower(trim($this->input('email'))),
            ]);
        }

        if (is_string($this->input('phone'))) {
            $normalized = PhoneNormalizer::normalizePh($this->input('phone'));
            if ($normalized !== null) {
                $this->merge(['phone' => $normalized]);
            }
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'first_name' => ['required', 'string', 'min:1', 'max:100'],
            'last_name' => ['required', 'string', 'min:1', 'max:100'],
            'birthdate' => ['required', 'date', 'before:today', 'after:1900-01-01'],
            'sex' => ['required', 'string', Rule::in(['male', 'female', 'other', 'prefer_not_to_say'])],
            'phone' => ['required', 'string', 'regex:/^\+639\d{9}$/'],
            'email' => ['required', 'string', 'email:rfc', 'max:255'],
            'password' => ['required', 'string', 'min:8', 'max:128'],
            'guardian_name' => ['nullable', 'string', 'max:160'],
            'life_threatening_allergies' => ['nullable', 'array', 'max:20'],
            'life_threatening_allergies.*' => ['string', 'max:120'],
            'medical_history_json' => ['nullable', 'array'],
            'ra_10173_privacy_consent' => ['required', 'boolean'],
            'consent_version' => ['nullable', 'string', 'max:64'],
            'otp_code' => ['nullable', 'string', 'regex:/^\d{6}$/'],
            'claim_token' => ['nullable', 'string', 'min:16', 'max:128'],
        ];
    }

    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($this->boolean('ra_10173_privacy_consent') !== true) {
                    $validator->errors()->add(
                        'ra_10173_privacy_consent',
                        'Explicit consent under the Philippine Data Privacy Act of 2012 (RA 10173) is required to register.',
                    );
                }
            },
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
