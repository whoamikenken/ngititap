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
        Schema::table('appointments', function (Blueprint $table): void {
            $table->uuid('appointment_series_id')->nullable();
            $table->jsonb('recurrence_rule')->nullable();

            $table->index('appointment_series_id');
            $table->index(['clinic_id', 'appointment_series_id']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                CREATE EXTENSION IF NOT EXISTS btree_gist;

                ALTER TABLE appointments
                    DROP CONSTRAINT IF EXISTS appointments_no_overlapping_active_dentist_slot;

                ALTER TABLE appointments
                    ADD CONSTRAINT appointments_no_overlapping_active_dentist_slot
                    EXCLUDE USING gist (
                        clinic_id WITH =,
                        dentist_user_id WITH =,
                        tstzrange(scheduled_start, scheduled_end, '[)') WITH &&
                    )
                    WHERE (
                        status IN ('scheduled', 'checked_in', 'in_chair')
                        AND deleted_at IS NULL
                        AND dentist_user_id IS NOT NULL
                    );
            SQL);
        }
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql' && Schema::hasTable('appointments')) {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE appointments
                    DROP CONSTRAINT IF EXISTS appointments_no_overlapping_active_dentist_slot;
            SQL);
        }

        Schema::table('appointments', function (Blueprint $table): void {
            $table->dropIndex(['clinic_id', 'appointment_series_id']);
            $table->dropIndex(['appointment_series_id']);
            $table->dropColumn(['appointment_series_id', 'recurrence_rule']);
        });
    }
};
