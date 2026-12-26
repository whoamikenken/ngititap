<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Appointment;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class TransitionAppointmentStatusRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $merge = [];

        if ($this->has('chair_label')) {
            $chair = is_string($this->input('chair_label')) ? trim($this->input('chair_label')) : null;
            $merge['chair_label'] = ($chair === '' || $chair === null) ? null : $chair;
        }

        if ($this->has('notes')) {
            $notes = is_string($this->input('notes')) ? trim($this->input('notes')) : null;
            $merge['notes'] = ($notes === '' || $notes === null) ? null : $notes;
        }

        if ($this->has('dentist_user_id') && is_string($this->input('dentist_user_id')) && trim($this->input('dentist_user_id')) === '') {
            $merge['dentist_user_id'] = null;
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
            'status' => ['required', 'string', Rule::in(Appointment::STATUSES)],
            'dentist_user_id' => ['sometimes', 'nullable', 'uuid'],
            'chair_label' => ['sometimes', 'nullable', 'string', 'max:64'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ];
    }
}
