<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class ClinicProcedure extends Model
{
    use BelongsToClinic;
    use HasUuids;
    use SoftDeletes;

    /** @var list<string> */
    public const DEFAULT_CATEGORIES = [
        'Preventive & Hygiene',
        'Restorative',
        'Endodontics',
        'Oral Surgery',
        'Prosthodontics',
        'Orthodontics',
        'Cosmetic & Aesthetic',
        'Pediatric Dentistry',
        'Diagnostics & X-Ray',
        'General Dentistry',
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'code',
        'name',
        'category',
        'description',
        'default_price_centavos',
        'default_duration_minutes',
        'is_vat_exempt_eligible',
        'is_public_on_landing',
        'is_active',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'default_price_centavos' => 'integer',
            'default_duration_minutes' => 'integer',
            'is_vat_exempt_eligible' => 'boolean',
            'is_public_on_landing' => 'boolean',
            'is_active' => 'boolean',
        ];
    }
}
