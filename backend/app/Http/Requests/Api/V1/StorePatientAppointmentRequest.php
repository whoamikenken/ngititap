<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

class StorePatientAppointmentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $merge = [];

        if ($this->has('dentist_user_id') && is_string($this->input('dentist_user_id')) && trim($this->input('dentist_user_id')) === '') {
            $merge['dentist_user_id'] = null;
        }

        if ($this->has('notes')) {
            $notes = is_string($this->input('notes')) ? trim($this->input('notes')) : null;
            $merge['notes'] = ($notes === '' || $notes === null) ? null : $notes;
        }

        if ($merge !== []) {
            $this->merge($merge);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'scheduled_start' => ['required', 'date', 'after:now'],
            'scheduled_end' => ['required', 'date', 'after:scheduled_start'],
            'dentist_user_id' => ['nullable', 'uuid'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'scheduled_start.after' => 'Appointments must be booked for a future time slot.',
            'scheduled_end.after' => 'The scheduled end time must be after the start time.',
        ];
    }
}
