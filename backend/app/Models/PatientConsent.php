<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class PatientConsent extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public const UPDATED_AT = null;

    public const TYPE_RA10173_PRIVACY = 'ra10173_privacy';

    public const TYPE_ORAL_PROPHYLAXIS = 'oral_prophylaxis';

    public const TYPE_COMPOSITE_RESTORATION = 'composite_restoration';

    public const TYPE_CROWN_PREP = 'crown_prep';

    public const TYPE_SURGICAL_EXTRACTION = 'surgical_extraction';

    public const TYPE_ORTHODONTICS = 'orthodontics';

    public const TYPE_CUSTOM = 'custom';

    /**
     * @var list<string>
     */
    public const CONSENT_TYPES = [
        self::TYPE_RA10173_PRIVACY,
        self::TYPE_ORAL_PROPHYLAXIS,
        self::TYPE_COMPOSITE_RESTORATION,
        self::TYPE_CROWN_PREP,
        self::TYPE_SURGICAL_EXTRACTION,
        self::TYPE_ORTHODONTICS,
        self::TYPE_CUSTOM,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'consent_version',
        'consent_type',
        'procedure_title',
        'consented_at',
        'ip_address',
        'user_agent',
        'sealed_pdf_file_id',
        'signature_file_id',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'consented_at' => 'datetime',
            'created_at' => 'datetime',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function sealedPdfFile(): BelongsTo
    {
        return $this->belongsTo(PatientFile::class, 'sealed_pdf_file_id');
    }

    public function signatureFile(): BelongsTo
    {
        return $this->belongsTo(PatientFile::class, 'signature_file_id');
    }
}
