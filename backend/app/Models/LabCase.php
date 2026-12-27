<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class LabCase extends Model
{
    use BelongsToClinic;
    use HasFactory;
    use HasUuids;
    use SoftDeletes; // RA 9484 clinical record retention — NEVER hard-delete

    public const STATUS_ORDERED = 'ordered';

    public const STATUS_IN_PRODUCTION = 'in_production';

    public const STATUS_RECEIVED = 'received';

    public const STATUS_DELIVERED = 'delivered';

    public const STATUS_CANCELLED = 'cancelled';

    /**
     * @var list<string>
     */
    public const STATUSES = [
        self::STATUS_ORDERED,
        self::STATUS_IN_PRODUCTION,
        self::STATUS_RECEIVED,
        self::STATUS_DELIVERED,
        self::STATUS_CANCELLED,
    ];

    /**
     * Statuses representing an active (in-flight) dental lab case.
     *
     * @var list<string>
     */
    public const ACTIVE_STATUSES = [
        self::STATUS_ORDERED,
        self::STATUS_IN_PRODUCTION,
        self::STATUS_RECEIVED,
    ];

    /**
     * Statuses that are still awaiting delivery back from the external lab.
     *
     * @var list<string>
     */
    public const PENDING_LAB_RETURN_STATUSES = [
        self::STATUS_ORDERED,
        self::STATUS_IN_PRODUCTION,
    ];

    /**
     * Valid workflow status transitions for dental lab cases.
     *
     * @var array<string, list<string>>
     */
    public const ALLOWED_TRANSITIONS = [
        self::STATUS_ORDERED => [
            self::STATUS_IN_PRODUCTION,
            self::STATUS_RECEIVED,
            self::STATUS_CANCELLED,
        ],
        self::STATUS_IN_PRODUCTION => [
            self::STATUS_RECEIVED,
            self::STATUS_CANCELLED,
        ],
        self::STATUS_RECEIVED => [
            self::STATUS_DELIVERED,
            self::STATUS_CANCELLED,
        ],
        self::STATUS_DELIVERED => [],
        self::STATUS_CANCELLED => [],
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'dentist_user_id',
        'lab_name',
        'case_type',
        'tooth_fdi',
        'shade',
        'status',
        'sent_at',
        'due_at',
        'received_at',
        'delivered_at',
        'lab_fee_centavos',
        'notes',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'tooth_fdi' => 'integer',
            'lab_fee_centavos' => 'integer',
            'sent_at' => 'datetime',
            'due_at' => 'datetime',
            'received_at' => 'datetime',
            'delivered_at' => 'datetime',
        ];
    }

    public static function canTransition(string $fromStatus, string $toStatus): bool
    {
        return in_array($toStatus, self::ALLOWED_TRANSITIONS[$fromStatus] ?? [], true);
    }

    public function isActive(): bool
    {
        return in_array($this->status, self::ACTIVE_STATUSES, true);
    }

    public function isOverdue(): bool
    {
        return in_array($this->status, self::PENDING_LAB_RETURN_STATUSES, true)
            && $this->due_at !== null
            && $this->due_at->isPast();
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
