<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\UpdateClinicSettingsRequest;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

class ClinicSettingsController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/clinic/settings
     * Owner-only read of clinic profile settings (name, tax_status, default_tooth_notation).
     */
    public function show(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($user->id)) {
            return response()->json([
                'message' => 'Only clinic owners may view clinic profile settings.',
            ], Response::HTTP_FORBIDDEN);
        }

        return response()->json([
            'clinic' => $this->serializeClinic($clinic),
        ]);
    }

    /**
     * PATCH /api/v1/clinic/settings
     * Owner-only update of clinic profile settings with landing cache busting and audit logging.
     */
    public function update(UpdateClinicSettingsRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($user->id)) {
            return response()->json([
                'message' => 'Only clinic owners may update clinic profile settings.',
            ], Response::HTTP_FORBIDDEN);
        }

        $validated = $request->validated();

        $before = [
            'name' => $clinic->name,
            'tax_status' => $clinic->tax_status,
            'default_tooth_notation' => $clinic->default_tooth_notation,
        ];

        $clinic->fill($validated);
        $clinic->save();

        $after = [
            'name' => $clinic->name,
            'tax_status' => $clinic->tax_status,
            'default_tooth_notation' => $clinic->default_tooth_notation,
        ];

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic.settings_updated',
            'auditable_type' => Clinic::class,
            'auditable_id' => $clinic->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
                'before' => $before,
                'after' => $after,
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Clinic profile settings updated.',
            'clinic' => $this->serializeClinic($clinic),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeClinic(Clinic $clinic): array
    {
        return [
            'id' => $clinic->id,
            'slug' => $clinic->slug,
            'name' => $clinic->name,
            'tax_status' => $clinic->tax_status,
            'default_tooth_notation' => $clinic->default_tooth_notation,
            'plan_tier' => $clinic->plan_tier,
            'trial_ends_at' => $clinic->trial_ends_at?->toIso8601String(),
            'patient_cap' => $clinic->patient_cap,
            'updated_at' => $clinic->updated_at?->toIso8601String(),
        ];
    }
}
