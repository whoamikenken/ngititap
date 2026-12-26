<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Support\ToothNotation;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;
use Illuminate\Validation\Rule;

class UpdateTreatmentPlanRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && Gate::forUser($user)->allows('updateAny', TreatmentPlan::class);
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('status'))) {
            $this->merge(['status' => strtolower(trim($this->input('status')))]);
        }

        $items = $this->input('items');
        if (is_array($items)) {
            $normalized = [];
            foreach ($items as $item) {
                if (! is_array($item)) {
                    $normalized[] = $item;

                    continue;
                }

                if (isset($item['tooth_fdi']) && is_string($item['tooth_fdi'])) {
                    $trimmed = trim($item['tooth_fdi']);
                    $item['tooth_fdi'] = $trimmed === ''
                        ? null
                        : (preg_match('/^\d+$/', $trimmed) === 1 ? (int) $trimmed : $item['tooth_fdi']);
                }

                if (isset($item['status']) && is_string($item['status'])) {
                    $item['status'] = strtolower(trim($item['status']));
                }

                $normalized[] = $item;
            }
            $this->merge(['items' => $normalized]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'title' => ['sometimes', 'required', 'string', 'max:255'],
            'status' => ['sometimes', 'string', Rule::in(TreatmentPlan::STATUSES)],
            'notes' => ['nullable', 'string', 'max:5000'],
            'approved_at' => ['nullable', 'date'],
            'items' => ['sometimes', 'array', 'max:100'],
            'items.*.id' => ['nullable', 'uuid'],
            'items.*.phase_number' => ['sometimes', 'integer', 'min:1', 'max:20'],
            'items.*.tooth_fdi' => ['nullable', 'integer', Rule::in(ToothNotation::validFdiCodes())],
            'items.*.procedure_code' => ['nullable', 'string', 'max:64'],
            'items.*.description' => ['required', 'string', 'max:255'],
            'items.*.estimated_cost_centavos' => ['sometimes', 'integer', 'min:0', 'max:1000000000'],
            'items.*.status' => ['sometimes', 'string', Rule::in(TreatmentItem::STATUSES)],
            'items.*.sort_order' => ['sometimes', 'integer', 'min:0', 'max:10000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'items.*.tooth_fdi.in' => 'Tooth code must be a valid FDI permanent (11–48) or primary (51–85) tooth number.',
            'items.*.estimated_cost_centavos.min' => 'Estimated cost must be zero or a positive integer in centavos.',
        ];
    }
}
