<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Billing ledger tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const BILLING_TABLES = [
        'invoices',
        'invoice_items',
        'payments',
    ];

    public function up(): void
    {
        Schema::create('invoices', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->restrictOnDelete();
            $table->string('invoice_number', 64);
            $table->string('tax_status_snapshot', 32); // non_vat | vat_registered
            $table->boolean('is_senior_or_pwd')->default(false);
            $table->string('senior_pwd_id_number', 80)->nullable();
            $table->bigInteger('subtotal_centavos');
            $table->bigInteger('vat_centavos')->default(0);
            $table->bigInteger('discount_centavos')->default(0);
            $table->bigInteger('total_centavos');
            $table->string('status', 32)->default('issued'); // draft | issued | partially_paid | paid | voided
            $table->text('void_reason')->nullable();
            $table->timestampTz('issued_at')->nullable();
            $table->timestampTz('voided_at')->nullable();
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'status']);
            $table->index(['clinic_id', 'created_at']);
            $table->unique(['clinic_id', 'invoice_number']);
        });

        Schema::create('invoice_items', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('invoice_id')->constrained('invoices')->cascadeOnDelete();
            $table->string('description', 255);
            $table->unsignedInteger('quantity')->default(1);
            $table->bigInteger('unit_price_centavos');
            $table->bigInteger('line_total_centavos');
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'invoice_id']);
        });

        Schema::create('payments', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('invoice_id')->constrained('invoices')->restrictOnDelete();
            $table->foreignUuid('recorded_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->bigInteger('amount_centavos');
            $table->string('method', 32); // cash | gcash | maya | bank_transfer | card | hmo
            $table->string('reference_number', 120)->nullable();
            $table->timestampTz('paid_at');
            $table->text('notes')->nullable();
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'invoice_id']);
            $table->index(['clinic_id', 'paid_at']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            foreach (self::BILLING_TABLES as $table) {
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
            foreach (array_reverse(self::BILLING_TABLES) as $table) {
                $connection->unprepared(<<<SQL
                    DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                    ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY;
                    ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY;
                SQL);
            }
        }

        Schema::dropIfExists('payments');
        Schema::dropIfExists('invoice_items');
        Schema::dropIfExists('invoices');
    }
};
