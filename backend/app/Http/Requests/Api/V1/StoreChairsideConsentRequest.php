<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\PatientConsent;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

class StoreChairsideConsentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('consent_version'))) {
            $trimmed = trim($this->input('consent_version'));
            $this->merge([
                'consent_version' => $trimmed !== '' ? $trimmed : null,
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'ra_10173_privacy_consent' => ['required', 'boolean'],
            'consent_version' => ['nullable', 'string', 'min:1', 'max:64'],
            'consent_type' => ['sometimes', 'string', Rule::in(PatientConsent::CONSENT_TYPES)],
            'procedure_title' => ['sometimes', 'nullable', 'string', 'max:200'],
            'signature_data_url' => ['sometimes', 'nullable', 'string', 'max:700000'],
            'life_threatening_allergies' => ['sometimes', 'nullable', 'array', 'max:20'],
            'life_threatening_allergies.*' => ['string', 'max:120'],
            'medical_history_updates' => ['sometimes', 'nullable', 'array'],
            'medical_history_json' => ['sometimes', 'nullable', 'array'],
        ];
    }

    /**
     * @return list<callable(Validator): void>
     */
    public function after(): array
    {
        return [
            function (Validator $validator): void {
                if ($this->boolean('ra_10173_privacy_consent') !== true) {
                    $validator->errors()->add(
                        'ra_10173_privacy_consent',
                        'Explicit consent under the Philippine Data Privacy Act of 2012 (RA 10173) is required.',
                    );
                }
            },
        ];
    }
}
