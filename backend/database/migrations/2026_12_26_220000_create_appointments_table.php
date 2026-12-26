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
        Schema::create('appointments', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('dentist_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('chair_label', 64)->nullable();
            $table->timestampTz('scheduled_start');
            $table->timestampTz('scheduled_end');
            $table->string('status', 32)->default('scheduled'); // scheduled | checked_in | in_chair | completed | cancelled | no_show
            $table->string('visit_type', 32)->default('appointment'); // appointment | walk_in
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'scheduled_start']);
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'dentist_user_id', 'scheduled_start']);
            $table->index(['clinic_id', 'status']);
            $table->index(['clinic_id', 'visit_type']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
                ALTER TABLE appointments FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS tenant_isolation_policy ON appointments;
                CREATE POLICY tenant_isolation_policy ON appointments
                    USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                    WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
            SQL);
        }
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql' && Schema::hasTable('appointments')) {
            $connection->unprepared(<<<'SQL'
                DROP POLICY IF EXISTS tenant_isolation_policy ON appointments;
                ALTER TABLE appointments NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE appointments DISABLE ROW LEVEL SECURITY;
            SQL);
        }

        Schema::dropIfExists('appointments');
    }
};
