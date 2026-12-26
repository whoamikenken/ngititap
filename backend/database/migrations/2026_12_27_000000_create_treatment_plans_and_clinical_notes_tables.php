<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Tenant-scoped clinical tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const CLINICAL_TABLES = [
        'treatment_plans',
        'treatment_items',
        'clinical_notes',
    ];

    public function up(): void
    {
        Schema::create('treatment_plans', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('created_by_user_id')->constrained('users')->cascadeOnDelete();
            $table->string('title', 255);
            $table->string('status', 32)->default('draft'); // draft | proposed | approved | in_progress | completed | cancelled
            $table->text('notes')->nullable();
            $table->timestampTz('approved_at')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 10-year clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'patient_id', 'status']);
            $table->index(['clinic_id', 'created_at']);
        });

        Schema::create('treatment_items', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('treatment_plan_id')->constrained('treatment_plans')->cascadeOnDelete();
            $table->smallInteger('phase_number')->default(1);
            $table->smallInteger('tooth_fdi')->nullable();
            $table->string('procedure_code', 64)->nullable();
            $table->string('description', 255);
            $table->bigInteger('estimated_cost_centavos')->default(0);
            $table->string('status', 32)->default('planned'); // planned | in_progress | completed | cancelled
            $table->integer('sort_order')->default(0);
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 10-year clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'treatment_plan_id']);
            $table->index(['clinic_id', 'treatment_plan_id', 'phase_number', 'sort_order'], 'treatment_items_plan_phase_order_idx');
        });

        Schema::create('clinical_notes', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('author_user_id')->constrained('users')->cascadeOnDelete();
            $table->foreignUuid('appointment_id')->nullable()->constrained('appointments')->nullOnDelete();
            $table->text('subjective');
            $table->text('objective');
            $table->text('assessment');
            $table->text('plan');
            $table->timestampTz('recorded_at')->useCurrent();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 10-year clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'patient_id', 'recorded_at']);
            $table->index(['clinic_id', 'appointment_id']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            ALTER TABLE treatment_plans
                ADD CONSTRAINT treatment_plans_status_check CHECK (
                    status IN ('draft', 'proposed', 'approved', 'in_progress', 'completed', 'cancelled')
                );

            ALTER TABLE treatment_items
                ADD CONSTRAINT treatment_items_phase_number_check CHECK (phase_number >= 1);

            ALTER TABLE treatment_items
                ADD CONSTRAINT treatment_items_estimated_cost_check CHECK (estimated_cost_centavos >= 0);

            ALTER TABLE treatment_items
                ADD CONSTRAINT treatment_items_status_check CHECK (
                    status IN ('planned', 'in_progress', 'completed', 'cancelled')
                );

            ALTER TABLE treatment_items
                ADD CONSTRAINT treatment_items_tooth_fdi_check CHECK (
                    tooth_fdi IS NULL OR
                    (tooth_fdi BETWEEN 11 AND 18) OR
                    (tooth_fdi BETWEEN 21 AND 28) OR
                    (tooth_fdi BETWEEN 31 AND 38) OR
                    (tooth_fdi BETWEEN 41 AND 48) OR
                    (tooth_fdi BETWEEN 51 AND 55) OR
                    (tooth_fdi BETWEEN 61 AND 65) OR
                    (tooth_fdi BETWEEN 71 AND 75) OR
                    (tooth_fdi BETWEEN 81 AND 85)
                );
        SQL);

        foreach (self::CLINICAL_TABLES as $table) {
            $connection->unprepared(<<<SQL
                ALTER TABLE {$table} ENABLE ROW LEVEL SECURITY;
                ALTER TABLE {$table} FORCE ROW LEVEL SECURITY;

                DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                CREATE POLICY tenant_isolation_policy ON {$table}
                    USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                    WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
            SQL);
        }
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            foreach (array_reverse(self::CLINICAL_TABLES) as $table) {
                $connection->unprepared(<<<SQL
                    DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                    ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY;
                    ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY;
                SQL);
            }
        }

        Schema::dropIfExists('clinical_notes');
        Schema::dropIfExists('treatment_items');
        Schema::dropIfExists('treatment_plans');
    }
};
