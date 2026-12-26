<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class OdontogramEntry extends Model
{
    use BelongsToClinic;
    use HasUuids;
    use SoftDeletes; // RA 9484 10-year clinical record retention — NEVER hard-delete

    public const SURFACE_OCCLUSAL = 'occlusal';

    public const SURFACE_MESIAL = 'mesial';

    public const SURFACE_DISTAL = 'distal';

    public const SURFACE_BUCCAL = 'buccal';

    public const SURFACE_LINGUAL = 'lingual';

    public const SURFACE_WHOLE = 'whole';

    /** @var list<string> */
    public const SURFACES = [
        self::SURFACE_OCCLUSAL,
        self::SURFACE_MESIAL,
        self::SURFACE_DISTAL,
        self::SURFACE_BUCCAL,
        self::SURFACE_LINGUAL,
        self::SURFACE_WHOLE,
    ];

    /** @var list<string> */
    public const CONDITION_CODES = [
        'caries',
        'composite_filling',
        'amalgam_filling',
        'crown',
        'missing',
        'root_canal',
        'sealant',
        'healthy',
        'implant',
        'extraction_indicated',
        'fracture',
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'recorded_by_user_id',
        'tooth_fdi',
        'surface',
        'condition_code',
        'notes',
        'recorded_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'tooth_fdi' => 'integer',
            'recorded_at' => 'datetime',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function recordedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'recorded_by_user_id');
    }
}
