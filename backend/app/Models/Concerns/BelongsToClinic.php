<?php

declare(strict_types=1);

namespace App\Models\Concerns;

use App\Models\Clinic;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Application-layer defense-in-depth paired with PostgreSQL FORCE ROW LEVEL SECURITY.
 */
trait BelongsToClinic
{
    public static function bootBelongsToClinic(): void
    {
        static::addGlobalScope('clinic', function (Builder $builder): void {
            $clinicId = app(TenantContext::class)->clinicId();

            if ($clinicId !== null) {
                $builder->where($builder->getModel()->qualifyColumn('clinic_id'), $clinicId);
            }
        });

        static::creating(function (Model $model): void {
            if (empty($model->getAttribute('clinic_id'))) {
                $clinicId = app(TenantContext::class)->clinicId();
                if ($clinicId !== null) {
                    $model->setAttribute('clinic_id', $clinicId);
                }
            }
        });
    }

    public function clinic(): BelongsTo
    {
        return $this->belongsTo(Clinic::class);
    }
}
