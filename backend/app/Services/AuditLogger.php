<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\AuditLog;
use App\Tenancy\TenantContext;
use Illuminate\Database\Eloquent\Model;
use InvalidArgumentException;
use RuntimeException;

/**
 * Centralized append-only AuditLog writer.
 *
 * Automatically resolves clinic_id from TenantContext, actor_user_id from auth(),
 * and ip_address from the current HTTP request unless explicitly overridden.
 */
class AuditLogger
{
    /**
     * Record an append-only audit trail entry in the active tenant scope.
     *
     * @param  Model|class-string  $auditable
     * @param  array<string, mixed>  $metadata
     */
    public static function record(
        string $action,
        Model|string $auditable,
        array $metadata = [],
        ?string $auditableId = null,
        ?string $actorUserId = null,
        ?string $clinicId = null,
        ?string $ipAddress = null,
        bool $fromHttpContext = true,
    ): AuditLog {
        $tenantContext = app(TenantContext::class);

        if ($auditable instanceof Model) {
            $auditableType = $auditable::class;
            $resolvedAuditableId = $auditableId ?? (string) $auditable->getKey();
            $modelClinicId = $auditable->getAttribute('clinic_id');
            $resolvedClinicId = $clinicId
                ?? $tenantContext->clinicId()
                ?? (is_string($modelClinicId) && $modelClinicId !== '' ? $modelClinicId : null);
        } else {
            $auditableType = $auditable;
            $resolvedAuditableId = $auditableId ?? '';
            $resolvedClinicId = $clinicId ?? $tenantContext->clinicId();
        }

        if ($resolvedAuditableId === '') {
            throw new InvalidArgumentException('AuditLogger::record() requires a non-empty auditable ID.');
        }

        if ($resolvedClinicId === null || $resolvedClinicId === '') {
            throw new RuntimeException('AuditLogger::record() requires an active clinic tenant context.');
        }

        $resolvedActorId = $actorUserId;
        if ($resolvedActorId === null && $fromHttpContext) {
            $authId = auth()->id();
            $resolvedActorId = $authId !== null ? (string) $authId : null;
        }

        $resolvedIp = $ipAddress;
        if ($resolvedIp === null && $fromHttpContext && app()->bound('request')) {
            $resolvedIp = request()->ip();
        }

        return AuditLog::query()->create([
            'clinic_id' => $resolvedClinicId,
            'actor_user_id' => $resolvedActorId,
            'action' => $action,
            'auditable_type' => $auditableType,
            'auditable_id' => $resolvedAuditableId,
            'metadata_json' => $metadata,
            'ip_address' => $resolvedIp,
        ]);
    }
}
