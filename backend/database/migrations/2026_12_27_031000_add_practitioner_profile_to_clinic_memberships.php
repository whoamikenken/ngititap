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
        Schema::table('clinic_memberships', function (Blueprint $table): void {
            $table->string('prc_license_number', 64)->nullable();
            $table->string('specialty', 120)->nullable();
            $table->integer('commission_rate_bps')->default(0);
            $table->string('chair_assignment', 64)->nullable();
            $table->jsonb('availability_json')->nullable();
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE clinic_memberships
                    DROP CONSTRAINT IF EXISTS clinic_memberships_commission_rate_bps_check;
                ALTER TABLE clinic_memberships
                    ADD CONSTRAINT clinic_memberships_commission_rate_bps_check
                    CHECK (commission_rate_bps >= 0 AND commission_rate_bps <= 10000);
            SQL);
        }
    }

    public function down(): void
    {
        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                ALTER TABLE clinic_memberships
                    DROP CONSTRAINT IF EXISTS clinic_memberships_commission_rate_bps_check;
            SQL);
        }

        Schema::table('clinic_memberships', function (Blueprint $table): void {
            $table->dropColumn([
                'prc_license_number',
                'specialty',
                'commission_rate_bps',
                'chair_assignment',
                'availability_json',
            ]);
        });
    }
};
