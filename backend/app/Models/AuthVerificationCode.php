<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;

class AuthVerificationCode extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public const PURPOSE_PATIENT_SIGNUP_OTP = 'patient_signup_otp';

    public const PURPOSE_PASSWORD_RESET = 'password_reset';

    /**
     * @var list<string>
     */
    public const PURPOSES = [
        self::PURPOSE_PATIENT_SIGNUP_OTP,
        self::PURPOSE_PASSWORD_RESET,
    ];

    public const MAX_ATTEMPTS = 5;

    public const RESEND_COOLDOWN_SECONDS = 45;

    public const OTP_TTL_MINUTES = 5;

    public const PASSWORD_RESET_TTL_MINUTES = 10;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'purpose',
        'identifier',
        'code_hash',
        'expires_at',
        'consumed_at',
        'attempts',
    ];

    /**
     * @var list<string>
     */
    protected $hidden = [
        'code_hash',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'expires_at' => 'datetime',
            'consumed_at' => 'datetime',
            'attempts' => 'integer',
        ];
    }
}
