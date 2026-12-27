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
        'auth_verification_codes',
        'patient_care_packets',
        'in_app_notifications',
    ];

    public function up(): void
    {
        Schema::create('auth_verification_codes', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->string('purpose', 32); // patient_signup_otp | password_reset
            $table->string('identifier', 255);
            $table->string('code_hash', 255);
            $table->timestampTz('expires_at');
            $table->timestampTz('consumed_at')->nullable();
            $table->integer('attempts')->default(0);
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'purpose', 'identifier']);
            $table->index(['clinic_id', 'expires_at']);
        });

        Schema::create('patient_care_packets', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('dentist_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('procedure_title', 200);
            $table->smallInteger('tooth_fdi')->nullable();
            $table->jsonb('medications_json')->default('[]');
            $table->jsonb('care_instructions_json')->default('[]');
            $table->timestampTz('acknowledged_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 clinical retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'created_at']);
        });

        Schema::create('in_app_notifications', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('title', 200);
            $table->text('body');
            $table->string('category', 32); // appointment | care_rx | consent | queue | system
            $table->timestampTz('read_at')->nullable();
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'user_id', 'read_at']);
            $table->index(['clinic_id', 'user_id', 'created_at']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            ALTER TABLE auth_verification_codes
                ADD CONSTRAINT auth_verification_codes_purpose_check CHECK (
                    purpose IN ('patient_signup_otp', 'password_reset')
                );

            ALTER TABLE auth_verification_codes
                ADD CONSTRAINT auth_verification_codes_attempts_check CHECK (attempts >= 0);

            ALTER TABLE in_app_notifications
                ADD CONSTRAINT in_app_notifications_category_check CHECK (
                    category IN ('appointment', 'care_rx', 'consent', 'queue', 'system')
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
        }

        Schema::dropIfExists('in_app_notifications');
        Schema::dropIfExists('patient_care_packets');
        Schema::dropIfExists('auth_verification_codes');
    }
};
