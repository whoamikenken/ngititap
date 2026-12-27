<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * New tenant-scoped tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const RLS_TABLES = [
        'sterilization_logs',
        'hmo_claims',
        'odontogram_snapshots',
    ];

    public function up(): void
    {
        Schema::create('sterilization_logs', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->string('cycle_number', 64);
            $table->string('autoclave_unit', 120);
            $table->decimal('temperature_c', 5, 1);
            $table->decimal('pressure_psi', 5, 1);
            $table->integer('duration_minutes');
            $table->string('spore_test_result', 24)->default('pending'); // pass | fail | pending
            $table->foreignUuid('operator_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('completed_at');
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 clinical/sterilization retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'completed_at']);
            $table->index(['clinic_id', 'spore_test_result']);
            $table->index(['clinic_id', 'cycle_number']);
        });

        Schema::create('hmo_claims', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('invoice_id')->nullable()->constrained('invoices')->nullOnDelete();
            $table->string('hmo_provider', 120);
            $table->string('loa_number', 80)->nullable();
            $table->bigInteger('claim_amount_centavos');
            $table->bigInteger('approved_amount_centavos')->default(0);
            $table->string('status', 24)->default('draft'); // draft | submitted | approved | paid | denied
            $table->timestampTz('submitted_at')->nullable();
            $table->timestampTz('settled_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'invoice_id']);
            $table->index(['clinic_id', 'status']);
        });

        Schema::create('odontogram_snapshots', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('recorded_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('label', 160);
            $table->jsonb('snapshot_json');
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 clinical retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'created_at']);
        });

        Schema::table('invoices', function (Blueprint $table): void {
            $table->string('official_receipt_number', 64)->nullable();
            $table->timestampTz('official_receipt_issued_at')->nullable();
            $table->unique(['clinic_id', 'official_receipt_number'], 'invoices_clinic_or_number_unique');
        });

        Schema::table('appointments', function (Blueprint $table): void {
            $table->text('decline_reason')->nullable();
        });

        Schema::table('patient_consents', function (Blueprint $table): void {
            $table->string('consent_type', 48)->default('ra10173_privacy');
            $table->string('procedure_title', 200)->nullable();
            $table->foreignUuid('signature_file_id')->nullable()->constrained('patient_files')->nullOnDelete();

            $table->index(['clinic_id', 'consent_type']);
        });

        Schema::table('clinic_landing_configs', function (Blueprint $table): void {
            $table->jsonb('custom_sections_json')->nullable();
        });

        Schema::table('clinic_memberships', function (Blueprint $table): void {
            $table->string('avatar_url', 512)->nullable();
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            ALTER TABLE sterilization_logs
                ADD CONSTRAINT sterilization_logs_spore_test_result_check CHECK (
                    spore_test_result IN ('pass', 'fail', 'pending')
                );

            ALTER TABLE sterilization_logs
                ADD CONSTRAINT sterilization_logs_duration_minutes_check CHECK (duration_minutes >= 1);

            ALTER TABLE hmo_claims
                ADD CONSTRAINT hmo_claims_status_check CHECK (
                    status IN ('draft', 'submitted', 'approved', 'paid', 'denied')
                );

            ALTER TABLE hmo_claims
                ADD CONSTRAINT hmo_claims_claim_amount_check CHECK (claim_amount_centavos >= 0);

            ALTER TABLE hmo_claims
                ADD CONSTRAINT hmo_claims_approved_amount_check CHECK (approved_amount_centavos >= 0);

            ALTER TABLE patient_files
                DROP CONSTRAINT IF EXISTS patient_files_category_check;

            ALTER TABLE patient_files
                ADD CONSTRAINT patient_files_category_check CHECK (
                    category IN ('intraoral_photo', 'xray', 'scanned_chart', 'sealed_consent_pdf', 'consent_signature')
                );
        SQL);

        foreach (self::RLS_TABLES as $table) {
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
            foreach (array_reverse(self::RLS_TABLES) as $table) {
                if (Schema::hasTable($table)) {
                    $connection->unprepared(<<<SQL
                        DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                        ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY;
                        ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY;
                    SQL);
                }
            }

            if (Schema::hasTable('patient_files')) {
                $connection->unprepared(<<<'SQL'
                    ALTER TABLE patient_files
                        DROP CONSTRAINT IF EXISTS patient_files_category_check;

                    ALTER TABLE patient_files
                        ADD CONSTRAINT patient_files_category_check CHECK (
                            category IN ('intraoral_photo', 'xray', 'scanned_chart', 'sealed_consent_pdf')
                        );
                SQL);
            }
        }

        Schema::table('clinic_memberships', function (Blueprint $table): void {
            $table->dropColumn('avatar_url');
        });

        Schema::table('clinic_landing_configs', function (Blueprint $table): void {
            $table->dropColumn('custom_sections_json');
        });

        Schema::table('patient_consents', function (Blueprint $table): void {
            $table->dropIndex(['clinic_id', 'consent_type']);
            $table->dropConstrainedForeignId('signature_file_id');
            $table->dropColumn(['consent_type', 'procedure_title']);
        });

        Schema::table('appointments', function (Blueprint $table): void {
            $table->dropColumn('decline_reason');
        });

        Schema::table('invoices', function (Blueprint $table): void {
            $table->dropUnique('invoices_clinic_or_number_unique');
            $table->dropColumn(['official_receipt_number', 'official_receipt_issued_at']);
        });

        Schema::dropIfExists('odontogram_snapshots');
        Schema::dropIfExists('hmo_claims');
        Schema::dropIfExists('sterilization_logs');
    }
};
