<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Reminder extends Model
{
    use BelongsToClinic;
    use HasFactory;
    use HasUuids;

    public const TYPE_APPOINTMENT_24H = 'appointment_24h';

    public const TYPE_RECALL_6M = 'recall_6m';

    public const TYPE_BRACES_ADJUSTMENT = 'braces_adjustment';

    /**
     * @var list<string>
     */
    public const TYPES = [
        self::TYPE_APPOINTMENT_24H,
        self::TYPE_RECALL_6M,
        self::TYPE_BRACES_ADJUSTMENT,
    ];

    public const CHANNEL_EMAIL = 'email';

    public const CHANNEL_SMS = 'sms';

    /**
     * @var list<string>
     */
    public const CHANNELS = [
        self::CHANNEL_EMAIL,
        self::CHANNEL_SMS,
    ];

    public const STATUS_PENDING = 'pending';

    public const STATUS_QUEUED = 'queued';

    public const STATUS_SENT = 'sent';

    public const STATUS_FAILED = 'failed';

    public const STATUS_CANCELLED = 'cancelled';

    /**
     * @var list<string>
     */
    public const STATUSES = [
        self::STATUS_PENDING,
        self::STATUS_QUEUED,
        self::STATUS_SENT,
        self::STATUS_FAILED,
        self::STATUS_CANCELLED,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'appointment_id',
        'type',
        'channel',
        'scheduled_for',
        'sent_at',
        'status',
        'message',
        'failure_reason',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'scheduled_for' => 'datetime',
            'sent_at' => 'datetime',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class);
    }

    public static function buildDefaultMessage(
        string $type,
        Clinic $clinic,
        Patient $patient,
        ?Appointment $appointment = null,
    ): string {
        $firstName = trim($patient->first_name) !== '' ? trim($patient->first_name) : 'Patient';

        return match ($type) {
            self::TYPE_APPOINTMENT_24H => $appointment?->scheduled_start !== null
                ? sprintf(
                    'Hi %s, this is a friendly reminder from %s about your dental appointment on %s. Please contact our clinic if you need to reschedule.',
                    $firstName,
                    $clinic->name,
                    $appointment->scheduled_start->copy()->timezone($clinic->resolvedTimezone())->format('M j, Y \a\t g:i A')
                )
                : sprintf(
                    'Hi %s, this is a friendly reminder from %s about your upcoming dental appointment. Please contact our clinic if you need to reschedule.',
                    $firstName,
                    $clinic->name,
                ),
            self::TYPE_RECALL_6M => sprintf(
                'Hi %s, it is time for your 6-month preventive dental checkup and oral prophylaxis at %s. Message or call us to book your visit!',
                $firstName,
                $clinic->name,
            ),
            self::TYPE_BRACES_ADJUSTMENT => sprintf(
                'Hi %s, your scheduled orthodontic braces adjustment at %s is coming up. Please confirm your visit with our front desk.',
                $firstName,
                $clinic->name,
            ),
            default => sprintf(
                'Hi %s, you have a dental care reminder from %s.',
                $firstName,
                $clinic->name,
            ),
        };
    }
}
