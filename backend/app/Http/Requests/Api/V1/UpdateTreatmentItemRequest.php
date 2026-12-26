<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Support\ToothNotation;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

class UpdateTreatmentItemRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && Gate::forUser($user)->allows('updateAny', TreatmentPlan::class);
    }

    protected function prepareForValidation(): void
    {
        $rawTooth = $this->input('tooth_fdi');
        if (is_string($rawTooth)) {
            $trimmed = trim($rawTooth);
            if ($trimmed === '') {
                $this->merge(['tooth_fdi' => null]);
            } elseif (preg_match('/^\d+$/', $trimmed) === 1) {
                $this->merge(['tooth_fdi' => (int) $trimmed]);
            }
        }

        if (is_string($this->input('status'))) {
            $this->merge(['status' => strtolower(trim($this->input('status')))]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'phase_number' => ['sometimes', 'integer', 'min:1', 'max:20'],
            'tooth_fdi' => ['nullable', 'integer', Rule::in(ToothNotation::validFdiCodes())],
            'procedure_code' => ['nullable', 'string', 'max:64'],
            'description' => ['sometimes', 'required', 'string', 'max:255'],
            'estimated_cost_centavos' => ['sometimes', 'integer', 'min:0', 'max:1000000000'],
            'status' => ['sometimes', 'string', Rule::in(TreatmentItem::STATUSES)],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:10000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'tooth_fdi.in' => 'Tooth code must be a valid FDI permanent (11–48) or primary (51–85) tooth number.',
            'estimated_cost_centavos.min' => 'Estimated cost must be zero or a positive integer in centavos.',
        ];
    }
}
