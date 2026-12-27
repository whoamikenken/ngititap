<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Services\RecurringAppointmentService;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreAppointmentSeriesRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('chair_label'))) {
            $trimmed = trim($this->input('chair_label'));
            $this->merge(['chair_label' => $trimmed === '' ? null : $trimmed]);
        }

        if (is_string($this->input('notes'))) {
            $trimmed = trim($this->input('notes'));
            $this->merge(['notes' => $trimmed === '' ? null : $trimmed]);
        }

        if ($this->input('dentist_user_id') === '') {
            $this->merge(['dentist_user_id' => null]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'patient_id' => ['required', 'uuid'],
            'dentist_user_id' => ['nullable', 'uuid'],
            'chair_label' => ['nullable', 'string', 'max:64'],
            'scheduled_start' => ['required', 'date'],
            'scheduled_end' => ['required', 'date', 'after:scheduled_start'],
            'frequency' => ['required', 'string', Rule::in(RecurringAppointmentService::FREQUENCIES)],
            'interval' => ['required', 'integer', 'min:1', 'max:12'],
            'count' => ['required', 'integer', 'min:2', 'max:24'],
            'notes' => ['nullable', 'string', 'max:2000'],
            'create_braces_reminders' => ['sometimes', 'boolean'],
        ];
    }
}
