<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Commission payout tables requiring mandatory PostgreSQL RLS.
     *
     * @var list<string>
     */
    private const PAYOUT_TABLES = [
        'commission_payouts',
        'commission_payout_lines',
    ];

    public function up(): void
    {
        Schema::create('commission_payouts', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('dentist_user_id')->constrained('users')->restrictOnDelete();
            $table->date('period_start');
            $table->date('period_end');
            $table->unsignedInteger('commission_rate_bps_snapshot');
            $table->bigInteger('gross_collections_centavos')->default(0);
            $table->bigInteger('lab_fee_deduction_centavos')->default(0);
            $table->bigInteger('commission_centavos')->default(0);
            $table->string('status', 24)->default('draft'); // draft | finalized | paid
            $table->timestampTz('finalized_at')->nullable();
            $table->foreignUuid('finalized_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestampTz('paid_at')->nullable();
            $table->string('payment_reference', 120)->nullable();
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'dentist_user_id']);
            $table->index(['clinic_id', 'status']);
            $table->index(['clinic_id', 'period_start', 'period_end']);
        });

        Schema::create('commission_payout_lines', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('commission_payout_id')->constrained('commission_payouts')->cascadeOnDelete();
            $table->foreignUuid('payment_id')->nullable()->constrained('payments')->nullOnDelete();
            $table->foreignUuid('invoice_id')->nullable()->constrained('invoices')->nullOnDelete();
            $table->foreignUuid('invoice_item_id')->nullable()->constrained('invoice_items')->nullOnDelete();
            $table->string('description', 255);
            $table->bigInteger('attributed_amount_centavos')->default(0);
            $table->string('attribution_source', 32)->default('explicit_item');
            $table->timestampTz('paid_at')->nullable();
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'commission_payout_id']);
            $table->index(['clinic_id', 'payment_id']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE commission_payouts
                    ADD CONSTRAINT commission_payouts_status_check
                    CHECK (status IN ('draft', 'finalized', 'paid'));

                ALTER TABLE commission_payouts
                    ADD CONSTRAINT commission_payouts_rate_bps_check
                    CHECK (commission_rate_bps_snapshot BETWEEN 0 AND 10000);

                ALTER TABLE commission_payouts
                    ADD CONSTRAINT commission_payouts_amounts_check
                    CHECK (
                        gross_collections_centavos >= 0
                        AND lab_fee_deduction_centavos >= 0
                        AND commission_centavos >= 0
                    );

                ALTER TABLE commission_payouts
                    ADD CONSTRAINT commission_payouts_period_check
                    CHECK (period_end >= period_start);

                ALTER TABLE commission_payout_lines
                    ADD CONSTRAINT commission_payout_lines_source_check
                    CHECK (attribution_source IN ('explicit_item', 'explicit_invoice', 'legacy_appointment'));
            SQL);

            foreach (self::PAYOUT_TABLES as $table) {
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
            foreach (array_reverse(self::PAYOUT_TABLES) as $table) {
                $connection->unprepared(<<<SQL
                    DROP POLICY IF EXISTS tenant_isolation_policy ON {$table};
                    ALTER TABLE {$table} NO FORCE ROW LEVEL SECURITY;
                    ALTER TABLE {$table} DISABLE ROW LEVEL SECURITY;
                SQL);
            }
        }

        Schema::dropIfExists('commission_payout_lines');
        Schema::dropIfExists('commission_payouts');
    }
};
