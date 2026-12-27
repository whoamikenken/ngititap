<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class SterilizationLog extends Model
{
    use BelongsToClinic;
    use HasUuids;
    use SoftDeletes; // RA 9484 clinical/sterilization retention — NEVER hard-delete

    public const SPORE_PASS = 'pass';

    public const SPORE_FAIL = 'fail';

    public const SPORE_PENDING = 'pending';

    /**
     * @var list<string>
     */
    public const SPORE_RESULTS = [
        self::SPORE_PASS,
        self::SPORE_FAIL,
        self::SPORE_PENDING,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'cycle_number',
        'autoclave_unit',
        'temperature_c',
        'pressure_psi',
        'duration_minutes',
        'spore_test_result',
        'operator_user_id',
        'completed_at',
        'notes',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'temperature_c' => 'float',
            'pressure_psi' => 'float',
            'duration_minutes' => 'integer',
            'completed_at' => 'datetime',
        ];
    }

    public function operator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'operator_user_id');
    }
}
