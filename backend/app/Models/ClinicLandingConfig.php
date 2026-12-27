<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class ClinicLandingConfig extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public const ALLOWED_FONTS = [
        'inter',
        'plus-jakarta',
        'dm-sans',
        'lora',
        'alata-instrument',
    ];

    public const ALLOWED_TEMPLATES = [
        'classic',
        'family_general',
        'cosmetic_aesthetic',
        'orthodontics_implants',
        'pediatric_care',
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'theme_tokens',
        'hero_title',
        'hero_subtitle',
        'about_text',
        'services_json',
        'clinic_hours_json',
        'contact_info_json',
        'show_doctors_section',
        'custom_sections_json',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'theme_tokens' => 'array',
            'services_json' => 'array',
            'clinic_hours_json' => 'array',
            'contact_info_json' => 'array',
            'show_doctors_section' => 'boolean',
            'custom_sections_json' => 'array',
        ];
    }
}
