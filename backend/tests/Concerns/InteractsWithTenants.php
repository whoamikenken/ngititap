<?php

declare(strict_types=1);

namespace Tests\Concerns;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Shared test helpers for multi-tenant PostgreSQL RLS test suites.
 *
 * - Dynamic `pg_tables` truncation on `pgsql_migrations` so newly added migrations
 *   never break test cleanup or require maintaining brittle hardcoded table lists.
 * - `actingAsClinicRole()` helper that provisions an active membership, mints a real
 *   Sanctum bearer token, resets cached auth guards, and binds `X-Clinic-Slug`.
 */
trait InteractsWithTenants
{
    /**
     * Dynamically truncate all public PostgreSQL tables (excluding migrations) via `pgsql_migrations`,
     * flush cache, and clear TenantContext.
     *
     * @param  list<string>  $exclude
     */
    protected function truncateAllTenantTables(array $exclude = ['migrations']): void
    {
        $migrator = DB::connection('pgsql_migrations');

        $rows = $migrator->select(
            "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename ASC"
        );

        $tables = [];
        foreach ($rows as $row) {
            $tableName = (string) $row->tablename;
            if (in_array($tableName, $exclude, true)) {
                continue;
            }

            if (preg_match('/^[a-z_][a-z0-9_]*$/', $tableName) === 1) {
                $tables[] = '"'.$tableName.'"';
            }
        }

        if ($tables !== []) {
            $migrator->statement('TRUNCATE TABLE '.implode(', ', $tables).' RESTART IDENTITY CASCADE');
        }

        Cache::flush();
        app(TenantContext::class)->clear();
    }

    /**
     * Execute a callback inside a PostgreSQL transaction-scoped RLS context as `ngititap_app`.
     *
     * @template TReturn
     *
     * @param  callable(Clinic): TReturn  $callback
     * @return TReturn
     */
    protected function inTenantContext(Clinic $clinic, callable $callback, bool $readOnly = false): mixed
    {
        return app(TenantContext::class)->runInTransaction($clinic, $callback, readOnly: $readOnly);
    }

    /**
     * Create (or attach) a user with an active clinic membership of the given role,
     * configure Sanctum bearer authentication + `X-Clinic-Slug` headers on this test case,
     * and return the authenticated User.
     *
     * @param  array<string, mixed>  $userAttributes
     * @param  array<string, mixed>  $membershipAttributes
     */
    protected function actingAsClinicRole(
        Clinic $clinic,
        string $role = ClinicMembership::ROLE_OWNER,
        ?User $user = null,
        array $userAttributes = [],
        array $membershipAttributes = [],
    ): User {
        $resolvedUser = $user ?? User::factory()->create($userAttributes);

        $migrator = DB::connection('pgsql_migrations');
        $existingMembershipId = $migrator->table('clinic_memberships')
            ->where('clinic_id', $clinic->id)
            ->where('user_id', $resolvedUser->id)
            ->value('id');

        if ($existingMembershipId !== null) {
            $migrator->table('clinic_memberships')
                ->where('id', $existingMembershipId)
                ->update([
                    'role' => $role,
                    'is_active' => true,
                    ...$membershipAttributes,
                    'updated_at' => now(),
                ]);
        } else {
            $migrator->table('clinic_memberships')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $clinic->id,
                'user_id' => $resolvedUser->id,
                'role' => $role,
                'is_active' => true,
                ...$membershipAttributes,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }

        $this->app['auth']->forgetGuards();
        app(TenantContext::class)->clear();

        $token = $resolvedUser->createToken('test-'.$role)->plainTextToken;
        $this->withToken($token)->withHeader('X-Clinic-Slug', $clinic->slug);

        return $resolvedUser;
    }

    /**
     * Assert that the default runtime DB connection is executing as non-superuser `ngititap_app`
     * with NOBYPASSRLS so every RLS assertion is genuine.
     */
    protected function assertRunningAsAppRole(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );

        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);
    }
}
