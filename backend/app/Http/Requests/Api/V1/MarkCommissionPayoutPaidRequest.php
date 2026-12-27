<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

class MarkCommissionPayoutPaidRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $reference = is_string($this->input('payment_reference'))
            ? trim($this->input('payment_reference'))
            : null;
        $notes = is_string($this->input('notes'))
            ? trim($this->input('notes'))
            : null;

        $this->merge([
            'payment_reference' => ($reference !== null && $reference !== '') ? $reference : null,
            'notes' => ($notes !== null && $notes !== '') ? $notes : null,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'paid_at' => ['nullable', 'date'],
            'payment_reference' => ['nullable', 'string', 'max:120'],
            'notes' => ['nullable', 'string', 'max:1000'],
        ];
    }
}
