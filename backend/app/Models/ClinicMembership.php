<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ClinicMembership extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public const ROLE_OWNER = 'owner';

    public const ROLE_ASSOCIATE_DENTIST = 'associate_dentist';

    public const ROLE_HYGIENIST = 'hygienist';

    public const ROLE_RECEPTIONIST = 'receptionist';

    public const ROLE_PATIENT = 'patient';

    public const PRACTITIONER_ROLES = [
        self::ROLE_OWNER,
        self::ROLE_ASSOCIATE_DENTIST,
        self::ROLE_HYGIENIST,
    ];

    public const STAFF_ROLES = [
        self::ROLE_OWNER,
        self::ROLE_ASSOCIATE_DENTIST,
        self::ROLE_HYGIENIST,
        self::ROLE_RECEPTIONIST,
    ];

    public const ROLES = [
        self::ROLE_OWNER,
        self::ROLE_ASSOCIATE_DENTIST,
        self::ROLE_HYGIENIST,
        self::ROLE_RECEPTIONIST,
        self::ROLE_PATIENT,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'user_id',
        'role',
        'is_active',
        'prc_license_number',
        'specialty',
        'commission_rate_bps',
        'chair_assignment',
        'availability_json',
        'avatar_url',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'is_active' => 'boolean',
            'commission_rate_bps' => 'integer',
            'availability_json' => 'array',
        ];
    }

    public static function isActiveOwnerForUser(string $userId): bool
    {
        return self::query()
            ->where('user_id', $userId)
            ->where('role', self::ROLE_OWNER)
            ->where('is_active', true)
            ->exists();
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
