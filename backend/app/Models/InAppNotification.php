<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InAppNotification extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public const CATEGORY_APPOINTMENT = 'appointment';

    public const CATEGORY_CARE_RX = 'care_rx';

    public const CATEGORY_CONSENT = 'consent';

    public const CATEGORY_QUEUE = 'queue';

    public const CATEGORY_SYSTEM = 'system';

    /**
     * @var list<string>
     */
    public const CATEGORIES = [
        self::CATEGORY_APPOINTMENT,
        self::CATEGORY_CARE_RX,
        self::CATEGORY_CONSENT,
        self::CATEGORY_QUEUE,
        self::CATEGORY_SYSTEM,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'user_id',
        'title',
        'body',
        'category',
        'action_url',
        'read_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'read_at' => 'datetime',
        ];
    }

    public function user(): BelongsTo
    {
        return $this->belongsTo(User::class);
    }
}
