<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Support\PhoneNormalizer;
use Illuminate\Foundation\Http\FormRequest;

class UpdatePatientSelfProfileRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if ($this->has('email') && is_string($this->input('email'))) {
            $trimmed = strtolower(trim($this->input('email')));
            $this->merge([
                'email' => $trimmed !== '' ? $trimmed : null,
            ]);
        }

        if ($this->has('guardian_name') && is_string($this->input('guardian_name'))) {
            $trimmed = trim($this->input('guardian_name'));
            $this->merge([
                'guardian_name' => $trimmed !== '' ? $trimmed : null,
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
            'phone' => ['sometimes', 'string', 'regex:/^\+639\d{9}$/'],
            'email' => ['sometimes', 'nullable', 'string', 'email:rfc', 'max:255'],
            'guardian_name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'life_threatening_allergies' => ['sometimes', 'array', 'max:20'],
            'life_threatening_allergies.*' => ['string', 'max:120'],
            'medical_history_json' => ['sometimes', 'array'],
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
