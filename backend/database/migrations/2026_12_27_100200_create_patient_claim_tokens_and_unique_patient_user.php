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
        Schema::create('patient_claim_tokens', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->string('token_hash', 64);
            $table->timestampTz('expires_at');
            $table->timestampTz('consumed_at')->nullable();
            $table->foreignUuid('created_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->unique(['clinic_id', 'token_hash']);
            $table->index(['clinic_id', 'expires_at']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            ALTER TABLE patient_claim_tokens ENABLE ROW LEVEL SECURITY;
            ALTER TABLE patient_claim_tokens FORCE ROW LEVEL SECURITY;

            DROP POLICY IF EXISTS tenant_isolation_policy ON patient_claim_tokens;
            CREATE POLICY tenant_isolation_policy ON patient_claim_tokens
                USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);

            CREATE UNIQUE INDEX IF NOT EXISTS patients_clinic_user_unique_active_idx
                ON patients (clinic_id, user_id)
                WHERE user_id IS NOT NULL AND deleted_at IS NULL;
        SQL);
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared('DROP INDEX IF EXISTS patients_clinic_user_unique_active_idx;');

            if (Schema::hasTable('patient_claim_tokens')) {
                $connection->unprepared(<<<'SQL'
                    DROP POLICY IF EXISTS tenant_isolation_policy ON patient_claim_tokens;
                    ALTER TABLE patient_claim_tokens NO FORCE ROW LEVEL SECURITY;
                    ALTER TABLE patient_claim_tokens DISABLE ROW LEVEL SECURITY;
                SQL);
            }
        }

        Schema::dropIfExists('patient_claim_tokens');
    }
};
