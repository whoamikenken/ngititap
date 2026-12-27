<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\SterilizationLog;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreSterilizationLogRequest extends FormRequest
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
            'cycle_number' => ['required', 'string', 'min:1', 'max:64'],
            'autoclave_unit' => ['required', 'string', 'min:1', 'max:120'],
            'temperature_c' => ['required', 'numeric', 'min:80', 'max:200'],
            'pressure_psi' => ['required', 'numeric', 'min:5', 'max:60'],
            'duration_minutes' => ['required', 'integer', 'min:1', 'max:240'],
            'spore_test_result' => ['sometimes', 'string', Rule::in(SterilizationLog::SPORE_RESULTS)],
            'completed_at' => ['sometimes', 'nullable', 'date'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:1000'],
        ];
    }
}
