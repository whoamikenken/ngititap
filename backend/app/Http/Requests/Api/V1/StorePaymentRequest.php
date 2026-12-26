<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Payment;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StorePaymentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('reference_number'))) {
            $trimmed = trim($this->input('reference_number'));
            $this->merge(['reference_number' => $trimmed !== '' ? $trimmed : null]);
        }

        if (is_string($this->input('notes'))) {
            $trimmed = trim($this->input('notes'));
            $this->merge(['notes' => $trimmed !== '' ? $trimmed : null]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'amount_centavos' => ['required', 'integer', 'min:1', 'max:1000000000'],
            'method' => ['required', 'string', Rule::in(Payment::METHODS)],
            'reference_number' => ['nullable', 'string', 'max:120'],
            'paid_at' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:500'],
        ];
    }
}
