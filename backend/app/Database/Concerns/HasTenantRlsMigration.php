<?php

declare(strict_types=1);

namespace App\Database\Concerns;

use Illuminate\Database\Connection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use InvalidArgumentException;

/**
 * Reusable helper for PostgreSQL migrations creating tenant-scoped tables.
 *
 * Enforces NgitiTap's mandatory Row-Level Security invariant:
 * - ENABLE ROW LEVEL SECURITY
 * - FORCE ROW LEVEL SECURITY
 * - tenant_isolation_policy using transaction-local `app.current_clinic_id`
 */
trait HasTenantRlsMigration
{
    /**
     * Enable & FORCE PostgreSQL Row-Level Security and attach `tenant_isolation_policy` on a table.
     */
    protected function enableTenantRls(string $table, ?string $connectionName = null): void
    {
        $validatedTable = $this->validateRlsTableIdentifier($table);
        $connection = $this->resolveRlsConnection($connectionName);

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<SQL
            ALTER TABLE {$validatedTable} ENABLE ROW LEVEL SECURITY;
            ALTER TABLE {$validatedTable} FORCE ROW LEVEL SECURITY;
            DROP POLICY IF EXISTS tenant_isolation_policy ON {$validatedTable};
            CREATE POLICY tenant_isolation_policy ON {$validatedTable}
                USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
        SQL);
    }

    /**
     * Enable & FORCE PostgreSQL Row-Level Security across multiple tenant-scoped tables.
     *
     * @param  list<string>  $tables
     */
    protected function enableTenantRlsForTables(array $tables, ?string $connectionName = null): void
    {
        foreach ($tables as $table) {
            $this->enableTenantRls($table, $connectionName);
        }
    }

    /**
     * Drop `tenant_isolation_policy` and disable PostgreSQL Row-Level Security on a table (for `down()`).
     */
    protected function disableTenantRls(string $table, ?string $connectionName = null): void
    {
        $validatedTable = $this->validateRlsTableIdentifier($table);
        $connection = $this->resolveRlsConnection($connectionName);

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        if (! Schema::connection($connection->getName())->hasTable($validatedTable)) {
            return;
        }

        $connection->unprepared(<<<SQL
            DROP POLICY IF EXISTS tenant_isolation_policy ON {$validatedTable};
            ALTER TABLE {$validatedTable} NO FORCE ROW LEVEL SECURITY;
            ALTER TABLE {$validatedTable} DISABLE ROW LEVEL SECURITY;
        SQL);
    }

    /**
     * Drop `tenant_isolation_policy` and disable PostgreSQL Row-Level Security across multiple tables (in reverse order).
     *
     * @param  list<string>  $tables
     */
    protected function disableTenantRlsForTables(array $tables, ?string $connectionName = null): void
    {
        foreach (array_reverse($tables) as $table) {
            $this->disableTenantRls($table, $connectionName);
        }
    }

    private function resolveRlsConnection(?string $connectionName = null): Connection
    {
        $resolvedName = $connectionName;

        if ($resolvedName === null && method_exists($this, 'getConnection')) {
            $resolvedName = $this->getConnection();
        }

        return DB::connection($resolvedName);
    }

    private function validateRlsTableIdentifier(string $table): string
    {
        $trimmed = trim($table);

        if ($trimmed === '' || preg_match('/^[a-z_][a-z0-9_]*$/', $trimmed) !== 1) {
            throw new InvalidArgumentException(sprintf('Invalid PostgreSQL table identifier for RLS: "%s".', $table));
        }

        return $trimmed;
    }
}
