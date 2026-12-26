<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Reminder;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreReminderRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $merge = [];

        if ($this->has('appointment_id') && is_string($this->input('appointment_id')) && trim($this->input('appointment_id')) === '') {
            $merge['appointment_id'] = null;
        }

        if ($this->has('message')) {
            $message = is_string($this->input('message')) ? trim($this->input('message')) : null;
            $merge['message'] = ($message === '' || $message === null) ? null : $message;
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
            'patient_id' => ['required', 'uuid'],
            'appointment_id' => ['nullable', 'uuid'],
            'type' => ['required', 'string', Rule::in(Reminder::TYPES)],
            'channel' => ['required', 'string', Rule::in(Reminder::CHANNELS)],
            'scheduled_for' => ['required', 'date'],
            'message' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'type.in' => 'Reminder type must be appointment_24h, recall_6m, or braces_adjustment.',
            'channel.in' => 'Reminder channel must be email or sms.',
        ];
    }
}
