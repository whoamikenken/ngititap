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
        Schema::create('odontogram_entries', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('recorded_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->smallInteger('tooth_fdi');
            $table->string('surface', 16); // occlusal | mesial | distal | buccal | lingual | whole
            $table->string('condition_code', 64);
            $table->text('notes')->nullable();
            $table->timestampTz('recorded_at')->useCurrent();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 10-year clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'patient_id', 'tooth_fdi']);
            $table->index(['clinic_id', 'patient_id', 'recorded_at']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        // Enforce valid FDI permanent (11-48) and primary (51-85) codes, valid 5 surfaces + whole,
        // and mandatory PostgreSQL FORCE Row-Level Security for multi-tenant isolation.
        $connection->unprepared(<<<'SQL'
            ALTER TABLE odontogram_entries
                ADD CONSTRAINT odontogram_entries_tooth_fdi_check CHECK (
                    (tooth_fdi BETWEEN 11 AND 18) OR
                    (tooth_fdi BETWEEN 21 AND 28) OR
                    (tooth_fdi BETWEEN 31 AND 38) OR
                    (tooth_fdi BETWEEN 41 AND 48) OR
                    (tooth_fdi BETWEEN 51 AND 55) OR
                    (tooth_fdi BETWEEN 61 AND 65) OR
                    (tooth_fdi BETWEEN 71 AND 75) OR
                    (tooth_fdi BETWEEN 81 AND 85)
                );

            ALTER TABLE odontogram_entries
                ADD CONSTRAINT odontogram_entries_surface_check CHECK (
                    surface IN ('occlusal', 'mesial', 'distal', 'buccal', 'lingual', 'whole')
                );

            ALTER TABLE odontogram_entries ENABLE ROW LEVEL SECURITY;
            ALTER TABLE odontogram_entries FORCE ROW LEVEL SECURITY;

            DROP POLICY IF EXISTS tenant_isolation_policy ON odontogram_entries;
            CREATE POLICY tenant_isolation_policy ON odontogram_entries
                USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
        SQL);
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                DROP POLICY IF EXISTS tenant_isolation_policy ON odontogram_entries;
                ALTER TABLE odontogram_entries NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE odontogram_entries DISABLE ROW LEVEL SECURITY;
            SQL);
        }

        Schema::dropIfExists('odontogram_entries');
    }
};
