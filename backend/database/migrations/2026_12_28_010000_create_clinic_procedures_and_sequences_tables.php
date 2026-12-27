<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Tenant-scoped tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const RLS_TABLES = [
        'clinic_procedures',
        'clinic_sequences',
    ];

    public function up(): void
    {
        Schema::create('clinic_procedures', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->string('code', 32)->nullable();
            $table->string('name', 180);
            $table->string('category', 80)->default('General Dentistry');
            $table->text('description')->nullable();
            $table->bigInteger('default_price_centavos')->default(0);
            $table->smallInteger('default_duration_minutes')->default(30);
            $table->boolean('is_vat_exempt_eligible')->default(false);
            $table->boolean('is_public_on_landing')->default(false);
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'is_active']);
            $table->index(['clinic_id', 'category']);
            $table->index(['clinic_id', 'is_public_on_landing']);
        });

        Schema::create('clinic_sequences', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->string('sequence_key', 64);
            $table->bigInteger('current_value')->default(0);
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->unique(['clinic_id', 'sequence_key']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                CREATE UNIQUE INDEX clinic_procedures_clinic_code_active_unique
                    ON clinic_procedures (clinic_id, UPPER(code))
                    WHERE code IS NOT NULL AND deleted_at IS NULL;

                ALTER TABLE clinic_procedures
                    ADD CONSTRAINT clinic_procedures_default_price_check
                    CHECK (default_price_centavos >= 0);

                ALTER TABLE clinic_procedures
                    ADD CONSTRAINT clinic_procedures_default_duration_check
                    CHECK (default_duration_minutes >= 5 AND default_duration_minutes <= 480);

                ALTER TABLE clinic_sequences
                    ADD CONSTRAINT clinic_sequences_current_value_check
                    CHECK (current_value >= 0);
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
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            foreach (array_reverse(self::RLS_TABLES) as $table) {
                $connection->unprepared(<<<SQL
                    DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                    ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY;
                    ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY;
                SQL);
            }
        }

        Schema::dropIfExists('clinic_sequences');
        Schema::dropIfExists('clinic_procedures');
    }
};
