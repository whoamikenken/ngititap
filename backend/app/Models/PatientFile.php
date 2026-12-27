<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class PatientFile extends Model
{
    use BelongsToClinic;
    use HasUuids;
    use SoftDeletes; // RA 9484 10-year clinical record retention — NEVER hard-delete

    public const CATEGORY_INTRAORAL_PHOTO = 'intraoral_photo';

    public const CATEGORY_XRAY = 'xray';

    public const CATEGORY_SCANNED_CHART = 'scanned_chart';

    public const CATEGORY_SEALED_CONSENT_PDF = 'sealed_consent_pdf';

    public const CATEGORY_CONSENT_SIGNATURE = 'consent_signature';

    /** @var list<string> */
    public const CATEGORIES = [
        self::CATEGORY_INTRAORAL_PHOTO,
        self::CATEGORY_XRAY,
        self::CATEGORY_SCANNED_CHART,
        self::CATEGORY_SEALED_CONSENT_PDF,
        self::CATEGORY_CONSENT_SIGNATURE,
    ];

    /** @var array<string, string> */
    public const ALLOWED_MIME_EXTENSIONS = [
        'image/jpeg' => 'jpg',
        'image/png' => 'png',
        'image/webp' => 'webp',
        'application/pdf' => 'pdf',
    ];

    /** @var list<string> */
    public const ALLOWED_MIME_TYPES = [
        'image/jpeg',
        'image/png',
        'image/webp',
        'application/pdf',
    ];

    public const MAX_FILE_SIZE_KB = 15360; // 15 MB

    public const SIGNED_URL_TTL_SECONDS = 300; // 5 minutes

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'id',
        'clinic_id',
        'patient_id',
        'uploaded_by_user_id',
        'category',
        'original_filename',
        'storage_key',
        'mime_type',
        'size_bytes',
        'sha256_hash',
        'notes',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'size_bytes' => 'integer',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function uploadedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'uploaded_by_user_id');
    }
}
