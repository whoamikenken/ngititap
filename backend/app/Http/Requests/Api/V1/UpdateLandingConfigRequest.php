<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\ClinicLandingConfig;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateLandingConfigRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * Strictly validate theme tokens (hex colors, allowlisted fonts, and allowlisted templates only — NO raw CSS/JS).
     *
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'theme_tokens' => ['sometimes', 'array'],
            'theme_tokens.primary' => ['sometimes', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'theme_tokens.accent' => ['sometimes', 'string', 'regex:/^#[0-9A-Fa-f]{6}$/'],
            'theme_tokens.font' => ['sometimes', 'string', Rule::in(ClinicLandingConfig::ALLOWED_FONTS)],
            'theme_tokens.template' => ['sometimes', 'string', Rule::in(ClinicLandingConfig::ALLOWED_TEMPLATES)],
            'hero_title' => ['sometimes', 'string', 'min:3', 'max:200'],
            'hero_subtitle' => ['sometimes', 'string', 'min:3', 'max:600'],
            'about_text' => ['sometimes', 'nullable', 'string', 'max:2000'],
            'services_json' => ['sometimes', 'array', 'max:30'],
            'services_json.*.name' => ['required_with:services_json', 'string', 'max:120'],
            'services_json.*.description' => ['required_with:services_json', 'string', 'max:400'],
            'services_json.*.duration_minutes' => ['nullable', 'integer', 'min:5', 'max:480'],
            'clinic_hours_json' => ['sometimes', 'array', 'max:14'],
            'clinic_hours_json.*.day' => ['required_with:clinic_hours_json', 'string', 'max:80'],
            'clinic_hours_json.*.hours' => ['required_with:clinic_hours_json', 'string', 'max:80'],
            'contact_info_json' => ['sometimes', 'array'],
            'contact_info_json.phone' => ['nullable', 'string', 'max:30'],
            'contact_info_json.email' => ['nullable', 'email', 'max:160'],
            'contact_info_json.address' => ['nullable', 'string', 'max:300'],
            'show_doctors_section' => ['sometimes', 'boolean'],
            'custom_sections_json' => ['sometimes', 'nullable', 'array', 'max:12'],
            'custom_sections_json.*.id' => ['required_with:custom_sections_json', 'string', 'max:64'],
            'custom_sections_json.*.title' => ['required_with:custom_sections_json', 'string', 'max:140'],
            'custom_sections_json.*.body' => ['required_with:custom_sections_json', 'string', 'max:1200'],
            'custom_sections_json.*.badge' => ['sometimes', 'nullable', 'string', 'max:60'],
        ];
    }
}
