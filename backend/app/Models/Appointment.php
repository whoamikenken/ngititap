<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class Appointment extends Model
{
    use BelongsToClinic;
    use HasFactory;
    use HasUuids;
    use SoftDeletes; // RA 9484 10-year clinical record retention — NEVER hard-delete

    public const STATUS_PENDING_APPROVAL = 'pending_approval';

    public const STATUS_SCHEDULED = 'scheduled';

    public const STATUS_CHECKED_IN = 'checked_in';

    public const STATUS_IN_CHAIR = 'in_chair';

    public const STATUS_COMPLETED = 'completed';

    public const STATUS_CANCELLED = 'cancelled';

    public const STATUS_NO_SHOW = 'no_show';

    /**
     * @var list<string>
     */
    public const STATUSES = [
        self::STATUS_PENDING_APPROVAL,
        self::STATUS_SCHEDULED,
        self::STATUS_CHECKED_IN,
        self::STATUS_IN_CHAIR,
        self::STATUS_COMPLETED,
        self::STATUS_CANCELLED,
        self::STATUS_NO_SHOW,
    ];

    /**
     * Statuses that actively occupy a dentist or chair slot.
     *
     * @var list<string>
     */
    public const ACTIVE_CONFLICT_STATUSES = [
        self::STATUS_SCHEDULED,
        self::STATUS_CHECKED_IN,
        self::STATUS_IN_CHAIR,
    ];

    public const VISIT_TYPE_APPOINTMENT = 'appointment';

    public const VISIT_TYPE_WALK_IN = 'walk_in';

    /**
     * @var list<string>
     */
    public const VISIT_TYPES = [
        self::VISIT_TYPE_APPOINTMENT,
        self::VISIT_TYPE_WALK_IN,
    ];

    /**
     * Valid workflow status transitions for clinic schedule & walk-in queue operations.
     *
     * @var array<string, list<string>>
     */
    public const ALLOWED_TRANSITIONS = [
        self::STATUS_PENDING_APPROVAL => [
            self::STATUS_SCHEDULED,
            self::STATUS_CANCELLED,
        ],
        self::STATUS_SCHEDULED => [
            self::STATUS_CHECKED_IN,
            self::STATUS_IN_CHAIR,
            self::STATUS_CANCELLED,
            self::STATUS_NO_SHOW,
        ],
        self::STATUS_CHECKED_IN => [
            self::STATUS_IN_CHAIR,
            self::STATUS_CANCELLED,
            self::STATUS_NO_SHOW,
        ],
        self::STATUS_IN_CHAIR => [
            self::STATUS_COMPLETED,
            self::STATUS_CHECKED_IN,
            self::STATUS_CANCELLED,
        ],
        self::STATUS_COMPLETED => [],
        self::STATUS_CANCELLED => [],
        self::STATUS_NO_SHOW => [],
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'dentist_user_id',
        'chair_label',
        'scheduled_start',
        'scheduled_end',
        'status',
        'visit_type',
        'notes',
        'decline_reason',
        'appointment_series_id',
        'recurrence_rule',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'scheduled_start' => 'datetime',
            'scheduled_end' => 'datetime',
            'recurrence_rule' => 'array',
        ];
    }

    public static function canTransition(string $fromStatus, string $toStatus): bool
    {
        return in_array($toStatus, self::ALLOWED_TRANSITIONS[$fromStatus] ?? [], true);
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }
}
