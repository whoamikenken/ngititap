<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Tenant-scoped operational tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const RLS_TABLES = [
        'inventory_items',
        'lab_cases',
    ];

    public function up(): void
    {
        Schema::create('inventory_items', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->string('sku', 64)->nullable();
            $table->string('name', 160);
            $table->string('category', 32); // consumable | instrument | medication | implant | orthodontic | other
            $table->string('unit', 32)->default('pcs');
            $table->integer('quantity_on_hand')->default(0);
            $table->integer('reorder_level')->default(5);
            $table->bigInteger('unit_cost_centavos')->default(0);
            $table->string('supplier_name', 160)->nullable();
            $table->date('expires_at')->nullable();
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'category']);
            $table->index(['clinic_id', 'sku']);
            $table->index(['clinic_id', 'quantity_on_hand', 'reorder_level'], 'inventory_items_clinic_stock_idx');
            $table->index(['clinic_id', 'expires_at']);
        });

        Schema::create('lab_cases', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('dentist_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('lab_name', 160);
            $table->string('case_type', 120);
            $table->smallInteger('tooth_fdi')->nullable();
            $table->string('shade', 32)->nullable();
            $table->string('status', 32)->default('ordered'); // ordered | in_production | received | delivered | cancelled
            $table->timestampTz('sent_at')->nullable();
            $table->timestampTz('due_at')->nullable();
            $table->timestampTz('received_at')->nullable();
            $table->timestampTz('delivered_at')->nullable();
            $table->bigInteger('lab_fee_centavos')->default(0);
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'dentist_user_id']);
            $table->index(['clinic_id', 'status']);
            $table->index(['clinic_id', 'due_at']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            ALTER TABLE inventory_items
                ADD CONSTRAINT inventory_items_category_check CHECK (
                    category IN ('consumable', 'instrument', 'medication', 'implant', 'orthodontic', 'other')
                );

            ALTER TABLE inventory_items
                ADD CONSTRAINT inventory_items_quantity_on_hand_check CHECK (quantity_on_hand >= 0);

            ALTER TABLE inventory_items
                ADD CONSTRAINT inventory_items_reorder_level_check CHECK (reorder_level >= 0);

            ALTER TABLE inventory_items
                ADD CONSTRAINT inventory_items_unit_cost_centavos_check CHECK (unit_cost_centavos >= 0);

            ALTER TABLE lab_cases
                ADD CONSTRAINT lab_cases_status_check CHECK (
                    status IN ('ordered', 'in_production', 'received', 'delivered', 'cancelled')
                );

            ALTER TABLE lab_cases
                ADD CONSTRAINT lab_cases_lab_fee_centavos_check CHECK (lab_fee_centavos >= 0);

            ALTER TABLE lab_cases
                ADD CONSTRAINT lab_cases_tooth_fdi_check CHECK (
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

        Schema::dropIfExists('lab_cases');
        Schema::dropIfExists('inventory_items');
    }
};
