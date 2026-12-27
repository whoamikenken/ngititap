<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\UpdateClinicSettingsRequest;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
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

        $config = ClinicLandingConfig::query()->first();

        return response()->json([
            'clinic' => $this->serializeClinic($clinic),
            'custom_sections_json' => ClinicLandingController::sanitizeCustomSections($config?->custom_sections_json),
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
            'timezone' => $clinic->resolvedTimezone(),
            'workflow_settings_json' => $clinic->workflowSettings(),
        ];

        $clinicFields = array_intersect_key($validated, array_flip(['name', 'tax_status', 'default_tooth_notation', 'timezone']));
        if (array_key_exists('workflow_settings_json', $validated) && is_array($validated['workflow_settings_json'])) {
            $clinicFields['workflow_settings_json'] = array_merge(
                $clinic->workflowSettings(),
                $validated['workflow_settings_json'],
            );
        }

        if ($clinicFields !== []) {
            $clinic->fill($clinicFields);
            $clinic->save();
        }

        $config = ClinicLandingConfig::query()->first();
        if (array_key_exists('custom_sections_json', $validated)) {
            $sanitizedSections = ClinicLandingController::sanitizeCustomSections($validated['custom_sections_json']);
            if ($config === null) {
                $config = new ClinicLandingConfig([
                    'clinic_id' => $clinic->id,
                    'theme_tokens' => [
                        'primary' => '#0F766E',
                        'accent' => '#14B8A6',
                        'font' => 'inter',
                        'template' => 'classic',
                    ],
                    'hero_title' => $clinic->name,
                    'hero_subtitle' => 'Modern dental care tailored to your family.',
                ]);
            }
            $config->custom_sections_json = $sanitizedSections;
            $config->save();
        }

        $after = [
            'name' => $clinic->name,
            'tax_status' => $clinic->tax_status,
            'default_tooth_notation' => $clinic->default_tooth_notation,
            'timezone' => $clinic->resolvedTimezone(),
            'workflow_settings_json' => $clinic->workflowSettings(),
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
        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Clinic profile settings updated.',
            'clinic' => $this->serializeClinic($clinic),
            'custom_sections_json' => ClinicLandingController::sanitizeCustomSections($config?->custom_sections_json),
        ]);
    }

    /**
     * POST /api/v1/clinic/logo
     * Owner-only clinic logo upload (PNG, JPG, WebP, ICO — max 2MB).
     * Automatically becomes the clinic's brand mark and browser tab favicon.
     */
    public function uploadLogo(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($user->id)) {
            return response()->json([
                'message' => 'Only clinic owners may upload the clinic logo.',
            ], Response::HTTP_FORBIDDEN);
        }

        $request->validate([
            'logo' => ['required', 'file', 'mimes:png,jpg,jpeg,webp,ico', 'max:2048'],
        ]);

        $file = $request->file('logo');
        $ext = strtolower($file->getClientOriginalExtension() ?: $file->extension() ?: 'png');
        $directory = sprintf('clinic-logos/%s', $clinic->id);
        $filename = sprintf('logo-%s.%s', Str::random(10), $ext);
        $path = sprintf('%s/%s', $directory, $filename);

        $disk = Storage::disk('public');
        $previousPath = $clinic->logo_path;

        $disk->putFileAs($directory, $file, $filename);

        $clinic->logo_path = $path;
        $clinic->logo_updated_at = now();
        $clinic->save();

        if (is_string($previousPath) && $previousPath !== '' && $previousPath !== $path) {
            $disk->delete($previousPath);
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic.logo_updated',
            'auditable_type' => Clinic::class,
            'auditable_id' => $clinic->id,
            'metadata_json' => [
                'logo_path' => $path,
                'mime_type' => $file->getMimeType(),
                'size_bytes' => $file->getSize(),
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Clinic logo updated. Brand mark and browser tab icon refreshed.',
            'logo_url' => $clinic->publicLogoUrl(),
            'clinic' => $this->serializeClinic($clinic),
        ]);
    }

    /**
     * DELETE /api/v1/clinic/logo
     * Owner-only reset of custom clinic logo back to the template default.
     */
    public function deleteLogo(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($user->id)) {
            return response()->json([
                'message' => 'Only clinic owners may remove the clinic logo.',
            ], Response::HTTP_FORBIDDEN);
        }

        $previousPath = $clinic->logo_path;
        if (is_string($previousPath) && $previousPath !== '') {
            Storage::disk('public')->delete($previousPath);
        }

        $clinic->logo_path = null;
        $clinic->logo_updated_at = null;
        $clinic->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic.logo_removed',
            'auditable_type' => Clinic::class,
            'auditable_id' => $clinic->id,
            'metadata_json' => [
                'removed_path' => $previousPath,
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Clinic logo reset to template default.',
            'logo_url' => null,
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
            'timezone' => $clinic->resolvedTimezone(),
            'workflow_settings_json' => $clinic->workflowSettings(),
            'plan_tier' => $clinic->plan_tier,
            'trial_ends_at' => $clinic->trial_ends_at?->toIso8601String(),
            'patient_cap' => $clinic->patient_cap,
            'logo_url' => $clinic->publicLogoUrl(),
            'updated_at' => $clinic->updated_at?->toIso8601String(),
        ];
    }
}
