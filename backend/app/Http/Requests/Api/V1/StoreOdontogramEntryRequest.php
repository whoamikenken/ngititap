<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\OdontogramEntry;
use App\Support\ToothNotation;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreOdontogramEntryRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $rawTooth = $this->input('tooth_fdi');
        if (is_string($rawTooth) && preg_match('/^\d+$/', trim($rawTooth)) === 1) {
            $this->merge(['tooth_fdi' => (int) trim($rawTooth)]);
        }

        if (is_string($this->input('surface'))) {
            $this->merge(['surface' => strtolower(trim($this->input('surface')))]);
        }

        if (is_string($this->input('condition_code'))) {
            $this->merge(['condition_code' => strtolower(trim($this->input('condition_code')))]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'tooth_fdi' => ['required', 'integer', Rule::in(ToothNotation::validFdiCodes())],
            'surface' => ['required', 'string', Rule::in(OdontogramEntry::SURFACES)],
            'condition_code' => ['required', 'string', Rule::in(OdontogramEntry::CONDITION_CODES)],
            'notes' => ['nullable', 'string', 'max:2000'],
            'recorded_at' => ['nullable', 'date'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'tooth_fdi.in' => 'Tooth code must be a valid FDI permanent (11–48) or primary (51–85) tooth number.',
            'surface.in' => 'Surface must be one of: occlusal, mesial, distal, buccal, lingual, or whole.',
            'condition_code.in' => 'Condition code is not a supported odontogram condition.',
        ];
    }
}
