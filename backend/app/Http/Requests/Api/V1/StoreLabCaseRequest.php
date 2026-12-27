<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\LabCase;
use App\Support\ToothNotation;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreLabCaseRequest extends FormRequest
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

        if (is_string($this->input('lab_name'))) {
            $merge['lab_name'] = trim($this->input('lab_name'));
        }

        if (is_string($this->input('case_type'))) {
            $merge['case_type'] = trim($this->input('case_type'));
        }

        if (! $this->filled('status')) {
            $merge['status'] = LabCase::STATUS_ORDERED;
        } elseif (is_string($this->input('status'))) {
            $merge['status'] = strtolower(trim($this->input('status')));
        }

        if (! $this->has('lab_fee_centavos') || $this->input('lab_fee_centavos') === null || $this->input('lab_fee_centavos') === '') {
            $merge['lab_fee_centavos'] = 0;
        }

        $this->merge($merge);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        $dueAtRules = ['nullable', 'date'];
        if ($this->filled('sent_at')) {
            $dueAtRules[] = 'after_or_equal:sent_at';
        }

        return [
            'patient_id' => ['required', 'uuid'],
            'dentist_user_id' => ['nullable', 'uuid'],
            'lab_name' => ['required', 'string', 'max:160'],
            'case_type' => ['required', 'string', 'max:120'],
            'tooth_fdi' => ['nullable', 'integer', Rule::in(ToothNotation::validFdiCodes())],
            'shade' => ['nullable', 'string', 'max:32'],
            'status' => [
                'required',
                'string',
                Rule::in([
                    LabCase::STATUS_ORDERED,
                    LabCase::STATUS_IN_PRODUCTION,
                ]),
            ],
            'sent_at' => ['nullable', 'date'],
            'due_at' => $dueAtRules,
            'lab_fee_centavos' => ['required', 'integer', 'min:0'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'tooth_fdi.in' => 'Tooth code must be a valid ISO 3950 FDI permanent (11-48) or primary (51-85) tooth number.',
            'status.in' => 'New lab cases must start in ordered or in_production status.',
            'due_at.after_or_equal' => 'The due date must be on or after the sent date.',
        ];
    }
}
