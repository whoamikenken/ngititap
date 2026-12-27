<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Appointment;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;

class StoreAppointmentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $visitType = is_string($this->input('visit_type')) && trim($this->input('visit_type')) !== ''
            ? trim($this->input('visit_type'))
            : Appointment::VISIT_TYPE_APPOINTMENT;

        $merge = ['visit_type' => $visitType];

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

        // Walk-ins default to immediate 30-minute window and checked_in status when omitted
        if ($visitType === Appointment::VISIT_TYPE_WALK_IN) {
            $startInput = $this->input('scheduled_start');
            if ($startInput === null || (is_string($startInput) && trim($startInput) === '')) {
                $defaultStart = now()->startOfMinute();
                $merge['scheduled_start'] = $defaultStart->toIso8601String();
                $startInput = $merge['scheduled_start'];
            }

            $endInput = $this->input('scheduled_end');
            if ($endInput === null || (is_string($endInput) && trim($endInput) === '')) {
                try {
                    $merge['scheduled_end'] = Carbon::parse((string) $startInput)->addMinutes(30)->toIso8601String();
                } catch (\Throwable) {
                    // Let standard date validation report invalid scheduled_start
                }
            }

            if (! $this->filled('status')) {
                $merge['status'] = Appointment::STATUS_CHECKED_IN;
            }
        } elseif (! $this->filled('status')) {
            $merge['status'] = Appointment::STATUS_SCHEDULED;
        }

        $this->merge($merge);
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
            'visit_type' => ['required', 'string', Rule::in(Appointment::VISIT_TYPES)],
            'status' => [
                'required',
                'string',
                Rule::in([
                    Appointment::STATUS_PENDING_APPROVAL,
                    Appointment::STATUS_SCHEDULED,
                    Appointment::STATUS_CHECKED_IN,
                ]),
            ],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'scheduled_end.after' => 'The scheduled end time must be after the start time.',
            'status.in' => 'New appointments must start in scheduled or checked_in status.',
        ];
    }
}
