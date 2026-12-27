<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\Reminder;
use Illuminate\Auth\Access\AuthorizationException;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateClinicSettingsRequest extends FormRequest
{
    public function authorize(): bool
    {
        $user = $this->user();

        if ($user === null) {
            return false;
        }

        return ClinicMembership::isActiveOwnerForUser($user->id);
    }

    protected function failedAuthorization(): void
    {
        throw new AuthorizationException('Only clinic owners may update clinic profile settings.');
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('name'))) {
            $this->merge([
                'name' => trim($this->input('name')),
            ]);
        }

        if (is_string($this->input('timezone'))) {
            $this->merge([
                'timezone' => trim($this->input('timezone')),
            ]);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['sometimes', 'required', 'string', 'min:2', 'max:160'],
            'tax_status' => ['sometimes', 'required', 'string', Rule::in(Clinic::TAX_STATUSES)],
            'default_tooth_notation' => ['sometimes', 'required', 'string', Rule::in(Clinic::TOOTH_NOTATIONS)],
            'timezone' => ['sometimes', 'required', 'string', 'max:64', Rule::in(\DateTimeZone::listIdentifiers())],
            'workflow_settings_json' => ['sometimes', 'required', 'array'],
            'workflow_settings_json.require_online_booking_approval' => ['sometimes', 'boolean'],
            'workflow_settings_json.auto_schedule_24h_reminder' => ['sometimes', 'boolean'],
            'workflow_settings_json.auto_schedule_6m_recall' => ['sometimes', 'boolean'],
            'workflow_settings_json.default_reminder_channel' => ['sometimes', 'string', Rule::in(Reminder::CHANNELS)],
            'custom_sections_json' => ['sometimes', 'nullable', 'array', 'max:12'],
            'custom_sections_json.*.id' => ['required_with:custom_sections_json', 'string', 'max:64'],
            'custom_sections_json.*.title' => ['required_with:custom_sections_json', 'string', 'max:140'],
            'custom_sections_json.*.body' => ['required_with:custom_sections_json', 'string', 'max:1200'],
            'custom_sections_json.*.badge' => ['sometimes', 'nullable', 'string', 'max:60'],
        ];
    }
}
