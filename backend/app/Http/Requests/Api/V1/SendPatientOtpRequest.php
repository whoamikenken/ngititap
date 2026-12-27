<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Support\PhoneNormalizer;
use Illuminate\Foundation\Http\FormRequest;

class SendPatientOtpRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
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
            'phone' => ['required', 'string', 'regex:/^\+639\d{9}$/'],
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
