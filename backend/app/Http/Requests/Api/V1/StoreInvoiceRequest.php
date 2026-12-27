<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Invoice;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreInvoiceRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $isSeniorOrPwd = filter_var($this->input('is_senior_or_pwd', false), FILTER_VALIDATE_BOOLEAN);
        $seniorId = is_string($this->input('senior_pwd_id_number'))
            ? trim($this->input('senior_pwd_id_number'))
            : null;

        $this->merge([
            'is_senior_or_pwd' => $isSeniorOrPwd,
            'senior_pwd_id_number' => $isSeniorOrPwd && $seniorId !== '' ? $seniorId : null,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'patient_id' => ['required', 'uuid'],
            'treatment_plan_id' => ['nullable', 'uuid'],
            'dentist_user_id' => ['nullable', 'uuid'],
            'appointment_id' => ['nullable', 'uuid'],
            'is_senior_or_pwd' => ['sometimes', 'boolean'],
            'senior_pwd_id_number' => ['nullable', 'string', 'max:80', 'required_if:is_senior_or_pwd,true'],
            'status' => ['sometimes', 'string', Rule::in([Invoice::STATUS_DRAFT, Invoice::STATUS_ISSUED])],
            'items' => ['required', 'array', 'min:1', 'max:50'],
            'items.*.description' => ['required', 'string', 'min:1', 'max:255'],
            'items.*.quantity' => ['required', 'integer', 'min:1', 'max:1000'],
            'items.*.unit_price_centavos' => ['required', 'integer', 'min:0', 'max:1000000000'],
            'items.*.procedure_id' => ['nullable', 'uuid'],
            'items.*.treatment_item_id' => ['nullable', 'uuid'],
            'items.*.dentist_user_id' => ['nullable', 'uuid'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'senior_pwd_id_number.required_if' => 'A Senior Citizen or PWD ID number is required to apply the RA 9994 / RA 10754 discount.',
            'items.min' => 'An invoice must contain at least one line item.',
        ];
    }
}
