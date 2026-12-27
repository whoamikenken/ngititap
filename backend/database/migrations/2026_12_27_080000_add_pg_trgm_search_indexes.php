<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    public function up(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            CREATE EXTENSION IF NOT EXISTS pg_trgm;

            -- Patients trigram search indexes (eliminates sequential full-table scans on ILIKE '%...%')
            CREATE INDEX IF NOT EXISTS patients_first_name_trgm_idx
                ON patients USING GIN (first_name gin_trgm_ops);
            CREATE INDEX IF NOT EXISTS patients_last_name_trgm_idx
                ON patients USING GIN (last_name gin_trgm_ops);
            CREATE INDEX IF NOT EXISTS patients_full_name_trgm_idx
                ON patients USING GIN ((first_name || ' ' || last_name) gin_trgm_ops);
            CREATE INDEX IF NOT EXISTS patients_phone_trgm_idx
                ON patients USING GIN (phone gin_trgm_ops);
            CREATE INDEX IF NOT EXISTS patients_email_trgm_idx
                ON patients USING GIN (email gin_trgm_ops);

            -- Invoices trigram search index
            CREATE INDEX IF NOT EXISTS invoices_invoice_number_trgm_idx
                ON invoices USING GIN (invoice_number gin_trgm_ops);

            -- Inventory items trigram search indexes
            CREATE INDEX IF NOT EXISTS inventory_items_name_trgm_idx
                ON inventory_items USING GIN (name gin_trgm_ops);
            CREATE INDEX IF NOT EXISTS inventory_items_sku_trgm_idx
                ON inventory_items USING GIN (sku gin_trgm_ops);

            -- HMO claims trigram search indexes
            CREATE INDEX IF NOT EXISTS hmo_claims_hmo_provider_trgm_idx
                ON hmo_claims USING GIN (hmo_provider gin_trgm_ops);
            CREATE INDEX IF NOT EXISTS hmo_claims_loa_number_trgm_idx
                ON hmo_claims USING GIN (loa_number gin_trgm_ops);
        SQL);
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        $connection->unprepared(<<<'SQL'
            DROP INDEX IF EXISTS hmo_claims_loa_number_trgm_idx;
            DROP INDEX IF EXISTS hmo_claims_hmo_provider_trgm_idx;
            DROP INDEX IF EXISTS inventory_items_sku_trgm_idx;
            DROP INDEX IF EXISTS inventory_items_name_trgm_idx;
            DROP INDEX IF EXISTS invoices_invoice_number_trgm_idx;
            DROP INDEX IF EXISTS patients_email_trgm_idx;
            DROP INDEX IF EXISTS patients_phone_trgm_idx;
            DROP INDEX IF EXISTS patients_full_name_trgm_idx;
            DROP INDEX IF EXISTS patients_last_name_trgm_idx;
            DROP INDEX IF EXISTS patients_first_name_trgm_idx;
        SQL);
    }
};
