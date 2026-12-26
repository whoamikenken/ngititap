<?php

declare(strict_types=1);

namespace App\Tenancy;

use App\Models\Clinic;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class TenantContext
{
    /**
     * RFC 1035 DNS label limit: 1 to 63 lowercase alphanumeric characters or internal hyphens.
     */
    public const SLUG_REGEX = '/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/';

    /**
     * Reserved platform subdomains that cannot be claimed by tenant clinics.
     * Kept in sync with frontend/src/lib/tenant.ts.
     *
     * @var list<string>
     */
    public const RESERVED_SUBDOMAINS = [
        'www',
        'api',
        'app',
        'admin',
        'ngititap',
        'mail',
        'dev',
        'staging',
        'status',
        'docs',
        'support',
        'billing',
    ];

    private ?Clinic $clinic = null;

    public static function normalizeSlug(?string $value): ?string
    {
        if ($value === null) {
            return null;
        }

        $normalized = strtolower(trim($value));

        if ($normalized === '' || preg_match(self::SLUG_REGEX, $normalized) !== 1) {
            return null;
        }

        return $normalized;
    }

    public static function isReservedSlug(string $slug): bool
    {
        return in_array(strtolower(trim($slug)), self::RESERVED_SUBDOMAINS, true);
    }

    public function set(?Clinic $clinic): void
    {
        $this->clinic = $clinic;
    }

    public function clinic(): ?Clinic
    {
        return $this->clinic;
    }

    public function clinicId(): ?string
    {
        return $this->clinic?->id;
    }

    public function clear(): void
    {
        $this->clinic = null;
    }

    /**
     * Execute a callback inside a PostgreSQL transaction with transaction-local
     * app.current_clinic_id set so pooled/persistent connections never leak tenant context.
     *
     * @template TReturn
     *
     * @param  callable(Clinic): TReturn  $callback
     * @return TReturn
     */
    public function runInTransaction(Clinic $clinic, callable $callback, ?string $connection = null): mixed
    {
        $previous = $this->clinic;
        $this->clinic = $clinic;

        try {
            $db = DB::connection($connection);

            return $db->transaction(function () use ($db, $clinic, $callback) {
                if ($db->getDriverName() === 'pgsql') {
                    $db->selectOne("SELECT set_config('app.current_clinic_id', ?, true)", [$clinic->id]);
                }

                return $callback($clinic);
            });
        } finally {
            $this->clinic = $previous;
        }
    }

    /**
     * Resolve the active clinic slug from:
     * 1. Route parameter {slug}
     * 2. X-Clinic-Slug header (for local dev and API clients)
     * 3. Subdomain in Host header (e.g. smilecare.lvh.me, smilecare.ngititap.localhost)
     */
    public function resolveSlugFromRequest(Request $request): ?string
    {
        $routeSlug = $request->route('slug');
        if (is_string($routeSlug) && $routeSlug !== '') {
            return strtolower(trim($routeSlug));
        }

        $headerSlug = $request->header('X-Clinic-Slug');
        if (is_string($headerSlug) && trim($headerSlug) !== '') {
            return strtolower(trim($headerSlug));
        }

        $host = strtolower($request->getHost());
        if ($host === '' || $host === 'localhost' || filter_var($host, FILTER_VALIDATE_IP)) {
            return null;
        }

        $parts = explode('.', $host);
        if (count($parts) < 2) {
            return null;
        }

        // Support {slug}.localhost, {slug}.ngititap.localhost, {slug}.lvh.me, {slug}.ngititap.live, {slug}.ngititap.com
        $candidate = self::normalizeSlug($parts[0]);
        if ($candidate === null || self::isReservedSlug($candidate)) {
            return null;
        }

        return $candidate;
    }

    public function resolveFromRequest(Request $request): ?Clinic
    {
        $slug = $this->resolveSlugFromRequest($request);
        if ($slug === null) {
            return null;
        }

        return Clinic::query()->where('slug', $slug)->first();
    }
}
