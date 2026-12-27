<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Support\ToothNotation;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateLabCaseRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $merge = [];

        foreach (['dentist_user_id', 'shade', 'sent_at', 'due_at', 'notes'] as $nullableField) {
            if ($this->has($nullableField)) {
                $val = is_string($this->input($nullableField)) ? trim($this->input($nullableField)) : null;
                $merge[$nullableField] = ($val === '' || $val === null) ? null : $val;
            }
        }

        if ($this->has('tooth_fdi') && $this->input('tooth_fdi') === '') {
            $merge['tooth_fdi'] = null;
        }

        if ($this->has('lab_name') && is_string($this->input('lab_name'))) {
            $merge['lab_name'] = trim($this->input('lab_name'));
        }

        if ($this->has('case_type') && is_string($this->input('case_type'))) {
            $merge['case_type'] = trim($this->input('case_type'));
        }

        if ($merge !== []) {
            $this->merge($merge);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'dentist_user_id' => ['sometimes', 'nullable', 'uuid'],
            'lab_name' => ['sometimes', 'required', 'string', 'max:160'],
            'case_type' => ['sometimes', 'required', 'string', 'max:120'],
            'tooth_fdi' => ['sometimes', 'nullable', 'integer', Rule::in(ToothNotation::validFdiCodes())],
            'shade' => ['sometimes', 'nullable', 'string', 'max:32'],
            'sent_at' => ['sometimes', 'nullable', 'date'],
            'due_at' => ['sometimes', 'nullable', 'date'],
            'lab_fee_centavos' => ['sometimes', 'required', 'integer', 'min:0'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'tooth_fdi.in' => 'Tooth code must be a valid ISO 3950 FDI permanent (11-48) or primary (51-85) tooth number.',
        ];
    }
}
