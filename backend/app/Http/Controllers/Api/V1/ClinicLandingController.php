<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\UpdateLandingConfigRequest;
use App\Models\AuditLog;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Models\ClinicProcedure;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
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
                $publicProcedures = ClinicProcedure::query()
                    ->where('is_active', true)
                    ->where('is_public_on_landing', true)
                    ->orderBy('category')
                    ->orderBy('name')
                    ->get();

                $services = $publicProcedures->isNotEmpty()
                    ? $publicProcedures->map(static fn (ClinicProcedure $proc): array => [
                        'id' => $proc->id,
                        'code' => $proc->code,
                        'name' => $proc->name,
                        'category' => $proc->category,
                        'description' => $proc->description ?? $proc->category,
                        'duration_minutes' => $proc->default_duration_minutes,
                        'default_price_centavos' => $proc->default_price_centavos,
                    ])->values()->all()
                    : ($config?->services_json ?? []);

                return [
                    'clinic' => [
                        'id' => $clinic->id,
                        'slug' => $clinic->slug,
                        'name' => $clinic->name,
                        'default_tooth_notation' => $clinic->default_tooth_notation,
                        'plan_tier' => $clinic->plan_tier,
                        'logo_url' => $clinic->publicLogoUrl(),
                    ],
                    'landing' => [
                        'theme_tokens' => $this->sanitizeThemeTokens($config?->theme_tokens),
                        'hero_title' => $config?->hero_title ?? $clinic->name,
                        'hero_subtitle' => $config?->hero_subtitle ?? 'Modern dental care tailored to your family.',
                        'about_text' => $config?->about_text,
                        'services' => $services,
                        'clinic_hours' => $config?->clinic_hours_json ?? [],
                        'contact_info' => $config?->contact_info_json ?? [],
                        'show_doctors_section' => (bool) ($config?->show_doctors_section ?? true),
                        'custom_sections' => $this->sanitizeCustomSections($config?->custom_sections_json),
                        'updated_at' => $config?->updated_at?->toIso8601String(),
                    ],
                ];
            },
        );

        return response()->json($payload);
    }

    /**
     * GET /api/v1/clinics/{slug}/logo
     * Public tenant-scoped logo endpoint used for clinic brand headers and browser tab favicons.
     * Streams the file directly from disk with ETag / 304 Not Modified support.
     */
    public function logo(Request $request): Response
    {
        $clinic = $this->tenantContext->clinic();
        abort_if($clinic === null, Response::HTTP_NOT_FOUND, 'Clinic not found.');

        $logoPath = $clinic->logo_path;
        $disk = Storage::disk('public');

        if (! is_string($logoPath) || $logoPath === '' || ! $disk->exists($logoPath)) {
            abort(Response::HTTP_NOT_FOUND, 'Clinic logo not found.');
        }

        $versionStamp = $clinic->logo_updated_at?->timestamp ?? $disk->lastModified($logoPath);
        $etag = '"'.sha1($logoPath.'|'.$versionStamp).'"';

        if (trim((string) $request->headers->get('If-None-Match', '')) === $etag) {
            return response('', Response::HTTP_NOT_MODIFIED, [
                'ETag' => $etag,
                'Cache-Control' => 'public, max-age=86400',
            ]);
        }

        $mimeType = $disk->mimeType($logoPath) ?: 'image/png';

        return $disk->response($logoPath, null, [
            'Content-Type' => $mimeType,
            'Cache-Control' => 'public, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
            'ETag' => $etag,
        ]);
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

        if (array_key_exists('custom_sections_json', $validated)) {
            $validated['custom_sections_json'] = $this->sanitizeCustomSections($validated['custom_sections_json']);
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
                'custom_sections' => $this->sanitizeCustomSections($config->custom_sections_json),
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

    /**
     * Strip HTML/script tags from custom landing sections (plain text only).
     *
     * @return list<array{id: string, title: string, body: string, badge: ?string}>
     */
    public static function sanitizeCustomSections(mixed $raw): array
    {
        if (! is_array($raw)) {
            return [];
        }

        $clean = [];
        foreach (array_slice($raw, 0, 12) as $item) {
            if (! is_array($item)) {
                continue;
            }
            $id = trim(strip_tags((string) ($item['id'] ?? '')));
            $title = trim(strip_tags((string) ($item['title'] ?? '')));
            $body = trim(strip_tags((string) ($item['body'] ?? '')));
            $badgeRaw = isset($item['badge']) ? trim(strip_tags((string) $item['badge'])) : '';

            if ($id === '' || $title === '' || $body === '') {
                continue;
            }

            $clean[] = [
                'id' => $id,
                'title' => $title,
                'body' => $body,
                'badge' => $badgeRaw !== '' ? $badgeRaw : null,
            ];
        }

        return $clean;
    }
}
