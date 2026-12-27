<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('clinics', function (Blueprint $table): void {
            $table->string('logo_path', 512)->nullable()->after('patient_cap');
            $table->timestampTz('logo_updated_at')->nullable()->after('logo_path');
        });
    }

    public function down(): void
    {
        Schema::table('clinics', function (Blueprint $table): void {
            $table->dropColumn(['logo_path', 'logo_updated_at']);
        });
    }
};
