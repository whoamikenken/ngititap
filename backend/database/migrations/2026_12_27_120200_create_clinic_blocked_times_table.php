<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('clinic_blocked_times', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('dentist_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('starts_at');
            $table->timestampTz('ends_at');
            $table->string('reason', 255);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'starts_at', 'ends_at']);
            $table->index(['clinic_id', 'dentist_user_id', 'starts_at']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE clinic_blocked_times
                    ADD CONSTRAINT clinic_blocked_times_range_check CHECK (ends_at > starts_at);

                ALTER TABLE clinic_blocked_times ENABLE ROW LEVEL SECURITY;
                ALTER TABLE clinic_blocked_times FORCE ROW LEVEL SECURITY;

                DROP POLICY IF EXISTS tenant_isolation_policy ON clinic_blocked_times;
                CREATE POLICY tenant_isolation_policy ON clinic_blocked_times
                    USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                    WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
            SQL);
        }
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql' && Schema::hasTable('clinic_blocked_times')) {
            $connection->unprepared(<<<'SQL'
                DROP POLICY IF EXISTS tenant_isolation_policy ON clinic_blocked_times;
                ALTER TABLE clinic_blocked_times NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE clinic_blocked_times DISABLE ROW LEVEL SECURITY;
            SQL);
        }

        Schema::dropIfExists('clinic_blocked_times');
    }
};
