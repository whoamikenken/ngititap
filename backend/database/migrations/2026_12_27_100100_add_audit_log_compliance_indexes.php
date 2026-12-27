<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        // Add compliance query indexes without mutating the append-only trigger or RLS policy.
        $connection->unprepared(<<<'SQL'
            CREATE INDEX IF NOT EXISTS audit_logs_clinic_actor_created_idx
                ON audit_logs (clinic_id, actor_user_id, created_at DESC);

            CREATE INDEX IF NOT EXISTS audit_logs_clinic_auditable_idx
                ON audit_logs (clinic_id, auditable_type, auditable_id);
        SQL);
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            DROP INDEX IF EXISTS audit_logs_clinic_auditable_idx;
            DROP INDEX IF EXISTS audit_logs_clinic_actor_created_idx;
        SQL);
    }
};
