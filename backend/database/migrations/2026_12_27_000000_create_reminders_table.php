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
        Schema::create('reminders', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->string('type', 32); // appointment_24h | recall_6m | braces_adjustment
            $table->string('channel', 16); // email | sms
            $table->timestampTz('scheduled_for');
            $table->timestampTz('sent_at')->nullable();
            $table->string('status', 24)->default('pending'); // pending | queued | sent | failed | cancelled
            $table->text('message')->nullable();
            $table->text('failure_reason')->nullable();
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'status', 'scheduled_for']);
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'type']);
            $table->index(['clinic_id', 'appointment_id']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;
                ALTER TABLE reminders FORCE ROW LEVEL SECURITY;
                DROP POLICY IF EXISTS tenant_isolation_policy ON reminders;
                CREATE POLICY tenant_isolation_policy ON reminders
                    USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                    WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
            SQL);
        }
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql' && Schema::hasTable('reminders')) {
            $connection->unprepared(<<<'SQL'
                DROP POLICY IF EXISTS tenant_isolation_policy ON reminders;
                ALTER TABLE reminders NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE reminders DISABLE ROW LEVEL SECURITY;
            SQL);
        }

        Schema::dropIfExists('reminders');
    }
};
