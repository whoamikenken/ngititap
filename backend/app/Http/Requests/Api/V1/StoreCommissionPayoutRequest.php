<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

class StoreCommissionPayoutRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $notes = is_string($this->input('notes')) ? trim($this->input('notes')) : null;

        $this->merge([
            'deduct_lab_fees' => filter_var($this->input('deduct_lab_fees', false), FILTER_VALIDATE_BOOLEAN),
            'notes' => ($notes !== null && $notes !== '') ? $notes : null,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'dentist_user_id' => ['required', 'uuid'],
            'period_start' => ['required', 'date_format:Y-m-d'],
            'period_end' => ['required', 'date_format:Y-m-d', 'after_or_equal:period_start'],
            'deduct_lab_fees' => ['sometimes', 'boolean'],
            'lab_fee_deduction_centavos' => ['sometimes', 'nullable', 'integer', 'min:0', 'max:1000000000'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ];
    }
}
