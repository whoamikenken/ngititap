<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\UpdateLandingConfigRequest;
use App\Models\AuditLog;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Cache;
use Symfony\Component\HttpFoundation\Response;

class ClinicLandingController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/clinics/{slug}/landing
     * Public, cached per clinic_id (`clinic:{id}:landing`).
     */
    public function show(): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        abort_if($clinic === null, Response::HTTP_NOT_FOUND, 'Clinic not found.');

        $payload = Cache::remember(
            $clinic->landingCacheKey(),
            now()->addMinutes(15),
            function () use ($clinic): array {
                $config = ClinicLandingConfig::query()->first();

                return [
                    'clinic' => [
                        'id' => $clinic->id,
                        'slug' => $clinic->slug,
                        'name' => $clinic->name,
                        'default_tooth_notation' => $clinic->default_tooth_notation,
                        'plan_tier' => $clinic->plan_tier,
                    ],
                    'landing' => [
                        'theme_tokens' => $this->sanitizeThemeTokens($config?->theme_tokens),
                        'hero_title' => $config?->hero_title ?? $clinic->name,
                        'hero_subtitle' => $config?->hero_subtitle ?? 'Modern dental care tailored to your family.',
                        'about_text' => $config?->about_text,
                        'services' => $config?->services_json ?? [],
                        'clinic_hours' => $config?->clinic_hours_json ?? [],
                        'contact_info' => $config?->contact_info_json ?? [],
                        'show_doctors_section' => (bool) ($config?->show_doctors_section ?? true),
                        'updated_at' => $config?->updated_at?->toIso8601String(),
                    ],
                ];
            },
        );

        return response()->json($payload);
    }

    /**
     * PATCH /api/v1/clinic/landing-config
     * Authenticated (owner role only) endpoint to update landing JSON tokens and bust cache.
     */
    public function update(UpdateLandingConfigRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $isOwner = ClinicMembership::query()
            ->where('user_id', $user->id)
            ->where('role', ClinicMembership::ROLE_OWNER)
            ->where('is_active', true)
            ->exists();

        if (! $isOwner) {
            return response()->json([
                'message' => 'Only clinic owners may update the landing page configuration.',
            ], Response::HTTP_FORBIDDEN);
        }

        $validated = $request->validated();

        $config = ClinicLandingConfig::query()->first();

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

        if (isset($validated['theme_tokens'])) {
            $existingTokens = is_array($config->theme_tokens) ? $config->theme_tokens : [];
            $validated['theme_tokens'] = array_merge($existingTokens, array_intersect_key(
                $validated['theme_tokens'],
                array_flip(['primary', 'accent', 'font', 'template']),
            ));
        }

        $config->fill($validated);
        $config->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'landing_config.updated',
            'auditable_type' => ClinicLandingConfig::class,
            'auditable_id' => $config->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Clinic landing configuration updated.',
            'landing' => [
                'theme_tokens' => $this->sanitizeThemeTokens($config->theme_tokens),
                'hero_title' => $config->hero_title,
                'hero_subtitle' => $config->hero_subtitle,
                'about_text' => $config->about_text,
                'services' => $config->services_json,
                'clinic_hours' => $config->clinic_hours_json,
                'contact_info' => $config->contact_info_json,
                'show_doctors_section' => $config->show_doctors_section,
                'updated_at' => $config->updated_at?->toIso8601String(),
            ],
        ]);
    }

    /**
     * @return array{primary: string, accent: string, font: string, template: string}
     */
    private function sanitizeThemeTokens(mixed $rawTokens): array
    {
        $themeTokens = is_array($rawTokens) ? $rawTokens : [];
        $font = is_string($themeTokens['font'] ?? null) ? $themeTokens['font'] : 'inter';
        $template = is_string($themeTokens['template'] ?? null) ? $themeTokens['template'] : 'classic';

        return [
            'primary' => $this->sanitizeHex($themeTokens['primary'] ?? '#0F766E', '#0F766E'),
            'accent' => $this->sanitizeHex($themeTokens['accent'] ?? '#14B8A6', '#14B8A6'),
            'font' => in_array($font, ClinicLandingConfig::ALLOWED_FONTS, true)
                ? $font
                : 'inter',
            'template' => in_array($template, ClinicLandingConfig::ALLOWED_TEMPLATES, true)
                ? $template
                : 'classic',
        ];
    }

    private function sanitizeHex(mixed $value, string $fallback): string
    {
        if (is_string($value) && preg_match('/^#[0-9A-Fa-f]{6}$/', $value) === 1) {
            return strtoupper($value);
        }

        return $fallback;
    }
}
