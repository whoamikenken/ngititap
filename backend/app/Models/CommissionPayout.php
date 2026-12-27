<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

class CommissionPayout extends Model
{
    use BelongsToClinic;
    use HasUuids;
    use SoftDeletes;

    public const STATUS_DRAFT = 'draft';

    public const STATUS_FINALIZED = 'finalized';

    public const STATUS_PAID = 'paid';

    /** @var list<string> */
    public const STATUSES = [
        self::STATUS_DRAFT,
        self::STATUS_FINALIZED,
        self::STATUS_PAID,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'dentist_user_id',
        'period_start',
        'period_end',
        'commission_rate_bps_snapshot',
        'gross_collections_centavos',
        'lab_fee_deduction_centavos',
        'commission_centavos',
        'status',
        'finalized_at',
        'finalized_by_user_id',
        'paid_at',
        'payment_reference',
        'notes',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'period_start' => 'date',
            'period_end' => 'date',
            'commission_rate_bps_snapshot' => 'integer',
            'gross_collections_centavos' => 'integer',
            'lab_fee_deduction_centavos' => 'integer',
            'commission_centavos' => 'integer',
            'finalized_at' => 'datetime',
            'paid_at' => 'datetime',
        ];
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }

    public function finalizedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'finalized_by_user_id');
    }

    public function lines(): HasMany
    {
        return $this->hasMany(CommissionPayoutLine::class, 'commission_payout_id');
    }
}
