<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * All tenant-scoped tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const TENANT_TABLES = [
        'clinic_memberships',
        'clinic_landing_configs',
        'patients',
        'patient_consents',
        'audit_logs',
    ];

    public function up(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        // 1. Enable and FORCE Row-Level Security on every tenant-scoped table
        foreach (self::TENANT_TABLES as $table) {
            $connection->unprepared(<<<SQL
                ALTER TABLE {$table} ENABLE ROW LEVEL SECURITY;
                ALTER TABLE {$table} FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                CREATE POLICY tenant_isolation_policy ON {$table}
                    USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                    WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
            SQL);
        }

        // 2. Append-only immutability trigger on audit_logs (blocks UPDATE and DELETE)
        $connection->unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION prevent_audit_logs_mutation()
            RETURNS trigger AS $$
            BEGIN
                RAISE EXCEPTION 'audit_logs is append-only: % operations are forbidden', TG_OP
                    USING ERRCODE = 'P0001';
            END;
            $$ LANGUAGE plpgsql;

            DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;
            CREATE TRIGGER audit_logs_append_only
            BEFORE UPDATE OR DELETE ON audit_logs
            FOR EACH ROW
            EXECUTE FUNCTION prevent_audit_logs_mutation();
        SQL);

        // 3. Controlled SECURITY DEFINER helper so /api/v1/auth/login can return a user's
        //    own active clinic memberships across clinics without relaxing table-level RLS.
        $connection->unprepared(<<<'SQL'
            CREATE OR REPLACE FUNCTION get_user_clinic_memberships(p_user_id uuid)
            RETURNS TABLE (
                membership_id uuid,
                clinic_id uuid,
                clinic_slug varchar,
                clinic_name varchar,
                role varchar,
                is_active boolean
            )
            LANGUAGE sql
            STABLE
            SECURITY DEFINER
            SET search_path = public
            AS $$
                SELECT
                    cm.id AS membership_id,
                    c.id AS clinic_id,
                    c.slug AS clinic_slug,
                    c.name AS clinic_name,
                    cm.role AS role,
                    cm.is_active AS is_active
                FROM clinic_memberships cm
                INNER JOIN clinics c ON c.id = cm.clinic_id
                WHERE cm.user_id = p_user_id
                  AND cm.is_active = true
                ORDER BY c.name ASC;
            $$;

            GRANT EXECUTE ON FUNCTION get_user_clinic_memberships(uuid) TO ngititap_app;
        SQL);
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared('DROP FUNCTION IF EXISTS get_user_clinic_memberships(uuid);');
        $connection->unprepared('DROP TRIGGER IF EXISTS audit_logs_append_only ON audit_logs;');
        $connection->unprepared('DROP FUNCTION IF EXISTS prevent_audit_logs_mutation();');

        foreach (self::TENANT_TABLES as $table) {
            $connection->unprepared(<<<SQL
                DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY;
            SQL);
        }
    }
};
