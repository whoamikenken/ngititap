<?php

declare(strict_types=1);

namespace App\Models;

use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

class Clinic extends Model
{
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

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'slug',
        'name',
        'tax_status',
        'default_tooth_notation',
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

    public function publicLogoUrl(): ?string
    {
        if (! is_string($this->logo_path) || trim($this->logo_path) === '') {
            return null;
        }

        $version = $this->logo_updated_at?->timestamp ?? $this->updated_at?->timestamp ?? 1;

        return sprintf('/api/v1/clinics/%s/logo?v=%d', rawurlencode($this->slug), $version);
    }
}
