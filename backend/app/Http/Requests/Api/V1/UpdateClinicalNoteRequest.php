<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\ClinicalNote;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Facades\Gate;

class UpdateClinicalNoteRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        return $user !== null && Gate::forUser($user)->allows('updateAny', ClinicalNote::class);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'appointment_id' => ['nullable', 'uuid'],
            'subjective' => ['sometimes', 'required', 'string', 'max:10000'],
            'objective' => ['sometimes', 'required', 'string', 'max:10000'],
            'assessment' => ['sometimes', 'required', 'string', 'max:10000'],
            'plan' => ['sometimes', 'required', 'string', 'max:10000'],
            'recorded_at' => ['nullable', 'date'],
        ];
    }
}
