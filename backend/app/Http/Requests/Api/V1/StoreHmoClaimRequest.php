<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\HmoClaim;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreHmoClaimRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'patient_id' => ['required', 'uuid'],
            'invoice_id' => ['sometimes', 'nullable', 'uuid'],
            'hmo_provider' => ['required', 'string', 'min:2', 'max:120'],
            'loa_number' => ['sometimes', 'nullable', 'string', 'max:80'],
            'claim_amount_centavos' => ['required', 'integer', 'min:0', 'max:500000000'],
            'approved_amount_centavos' => ['sometimes', 'integer', 'min:0', 'max:500000000'],
            'status' => ['sometimes', 'string', Rule::in(HmoClaim::STATUSES)],
            'submitted_at' => ['sometimes', 'nullable', 'date'],
            'settled_at' => ['sometimes', 'nullable', 'date'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
