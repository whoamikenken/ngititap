<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\SterilizationLog;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateSterilizationLogRequest extends FormRequest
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
            'cycle_number' => ['sometimes', 'string', 'min:1', 'max:64'],
            'autoclave_unit' => ['sometimes', 'string', 'min:1', 'max:120'],
            'temperature_c' => ['sometimes', 'numeric', 'min:80', 'max:200'],
            'pressure_psi' => ['sometimes', 'numeric', 'min:5', 'max:60'],
            'duration_minutes' => ['sometimes', 'integer', 'min:1', 'max:240'],
            'spore_test_result' => ['sometimes', 'string', Rule::in(SterilizationLog::SPORE_RESULTS)],
            'completed_at' => ['sometimes', 'date'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
