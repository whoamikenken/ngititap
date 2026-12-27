<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Facades\Cache;

class Clinic extends Model
{
    use HasFactory;
    use HasUuids;

    public const TAX_STATUS_NON_VAT = 'non_vat';

    public const TAX_STATUS_VAT_REGISTERED = 'vat_registered';

    public const TAX_STATUSES = [
        self::TAX_STATUS_NON_VAT,
        self::TAX_STATUS_VAT_REGISTERED,
    ];

    public const TOOTH_NOTATION_FDI = 'fdi';

    public const TOOTH_NOTATION_UNIVERSAL = 'universal';

    public const TOOTH_NOTATION_PALMER = 'palmer';

    public const TOOTH_NOTATIONS = [
        self::TOOTH_NOTATION_FDI,
        self::TOOTH_NOTATION_UNIVERSAL,
        self::TOOTH_NOTATION_PALMER,
    ];

    public const DEFAULT_TIMEZONE = 'Asia/Manila';

    /**
     * Default clinic workflow automation preferences.
     * Note: require_online_booking_approval defaults to false to preserve
     * backwards-compatible immediate booking unless explicitly enabled by clinic owner.
     *
     * @var array{
     *     require_online_booking_approval: bool,
     *     auto_schedule_24h_reminder: bool,
     *     auto_schedule_6m_recall: bool,
     *     default_reminder_channel: string
     * }
     */
    public const DEFAULT_WORKFLOW_SETTINGS = [
        'require_online_booking_approval' => false,
        'auto_schedule_24h_reminder' => true,
        'auto_schedule_6m_recall' => true,
        'default_reminder_channel' => Reminder::CHANNEL_SMS,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'slug',
        'name',
        'tax_status',
        'default_tooth_notation',
        'timezone',
        'workflow_settings_json',
        'plan_tier',
        'trial_ends_at',
        'patient_cap',
        'logo_path',
        'logo_updated_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'trial_ends_at' => 'datetime',
            'patient_cap' => 'integer',
            'logo_updated_at' => 'datetime',
            'workflow_settings_json' => 'array',
        ];
    }

    public function landingConfig(): HasOne
    {
        return $this->hasOne(ClinicLandingConfig::class);
    }

    public function memberships(): HasMany
    {
        return $this->hasMany(ClinicMembership::class);
    }

    public function patients(): HasMany
    {
        return $this->hasMany(Patient::class);
    }

    public function landingCacheKey(): string
    {
        return sprintf('clinic:%s:landing', $this->id);
    }

    public function overviewCacheKey(): string
    {
        return sprintf('clinic:%s:overview:v1', $this->id);
    }

    public function dentistsCacheKey(): string
    {
        return sprintf('clinic:%s:dentists:v1', $this->id);
    }

    public function forgetOverviewCache(): void
    {
        Cache::forget($this->overviewCacheKey());
    }

    public function forgetDentistsCache(): void
    {
        Cache::forget($this->dentistsCacheKey());
    }

    public function publicLogoUrl(): ?string
    {
        if (! is_string($this->logo_path) || trim($this->logo_path) === '') {
            return null;
        }

        $version = $this->logo_updated_at?->timestamp ?? $this->updated_at?->timestamp ?? 1;

        return sprintf('/api/v1/clinics/%s/logo?v=%d', rawurlencode($this->slug), $version);
    }

    public function resolvedTimezone(): string
    {
        $tz = is_string($this->timezone) ? trim($this->timezone) : '';
        if ($tz !== '' && in_array($tz, \DateTimeZone::listIdentifiers(), true)) {
            return $tz;
        }

        return self::DEFAULT_TIMEZONE;
    }

    /**
     * @return array{
     *     require_online_booking_approval: bool,
     *     auto_schedule_24h_reminder: bool,
     *     auto_schedule_6m_recall: bool,
     *     default_reminder_channel: string
     * }
     */
    public function workflowSettings(): array
    {
        $raw = is_array($this->workflow_settings_json) ? $this->workflow_settings_json : [];
        $channel = $raw['default_reminder_channel'] ?? self::DEFAULT_WORKFLOW_SETTINGS['default_reminder_channel'];
        if (! is_string($channel) || ! in_array($channel, Reminder::CHANNELS, true)) {
            $channel = Reminder::CHANNEL_SMS;
        }

        return [
            'require_online_booking_approval' => (bool) ($raw['require_online_booking_approval'] ?? self::DEFAULT_WORKFLOW_SETTINGS['require_online_booking_approval']),
            'auto_schedule_24h_reminder' => (bool) ($raw['auto_schedule_24h_reminder'] ?? self::DEFAULT_WORKFLOW_SETTINGS['auto_schedule_24h_reminder']),
            'auto_schedule_6m_recall' => (bool) ($raw['auto_schedule_6m_recall'] ?? self::DEFAULT_WORKFLOW_SETTINGS['auto_schedule_6m_recall']),
            'default_reminder_channel' => $channel,
        ];
    }

    public function requiresOnlineBookingApproval(): bool
    {
        return $this->workflowSettings()['require_online_booking_approval'];
    }

    public function autoSchedules24hReminder(): bool
    {
        return $this->workflowSettings()['auto_schedule_24h_reminder'];
    }

    public function autoSchedules6mRecall(): bool
    {
        return $this->workflowSettings()['auto_schedule_6m_recall'];
    }

    public function defaultReminderChannel(): string
    {
        return $this->workflowSettings()['default_reminder_channel'];
    }
}
