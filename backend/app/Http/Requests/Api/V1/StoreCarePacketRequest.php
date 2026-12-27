<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Support\ToothNotation;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreCarePacketRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if ($this->has('medications') && ! $this->has('medications_json')) {
            $this->merge([
                'medications_json' => $this->input('medications'),
            ]);
        }

        if ($this->has('care_instructions') && ! $this->has('care_instructions_json')) {
            $this->merge([
                'care_instructions_json' => $this->input('care_instructions'),
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'procedure_title' => ['required', 'string', 'min:2', 'max:200'],
            'tooth_fdi' => ['nullable', 'integer', Rule::in(ToothNotation::validFdiCodes())],
            'dentist_user_id' => ['nullable', 'uuid'],
            'medications_json' => ['nullable', 'array', 'max:20'],
            'medications_json.*.name' => ['required', 'string', 'max:120'],
            'medications_json.*.dosage' => ['required', 'string', 'max:80'],
            'medications_json.*.frequency' => ['required', 'string', 'max:120'],
            'medications_json.*.duration' => ['required', 'string', 'max:80'],
            'medications_json.*.notes' => ['nullable', 'string', 'max:300'],
            'care_instructions_json' => ['nullable', 'array', 'max:30'],
            'care_instructions_json.*.title' => ['required', 'string', 'max:160'],
            'care_instructions_json.*.detail' => ['required', 'string', 'max:500'],
            'care_instructions_json.*.is_warning' => ['nullable', 'boolean'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
