<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Support\PhoneNormalizer;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StorePatientRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('email')) && trim($this->input('email')) !== '') {
            $this->merge([
                'email' => strtolower(trim($this->input('email'))),
            ]);
        }

        if (is_string($this->input('phone'))) {
            $trimmedPhone = trim($this->input('phone'));
            if ($trimmedPhone === '') {
                $this->merge(['phone' => null]);
            } else {
                $normalized = PhoneNormalizer::normalizePh($trimmedPhone);
                if ($normalized !== null) {
                    $this->merge(['phone' => $normalized]);
                }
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
            'phone' => ['nullable', 'string', 'regex:/^\+639\d{9}$/'],
            'email' => ['nullable', 'string', 'email:rfc', 'max:255'],
            'guardian_name' => ['nullable', 'string', 'max:160'],
            'life_threatening_allergies' => ['nullable', 'array', 'max:20'],
            'life_threatening_allergies.*' => ['string', 'max:120'],
            'medical_history_json' => ['nullable', 'array'],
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
