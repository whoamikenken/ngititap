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
        Schema::create('patient_files', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->foreignUuid('uploaded_by_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('category', 40); // intraoral_photo | xray | scanned_chart | sealed_consent_pdf
            $table->string('original_filename', 255);
            $table->string('storage_key', 512)->unique();
            $table->string('mime_type', 100);
            $table->unsignedBigInteger('size_bytes');
            $table->char('sha256_hash', 64);
            $table->text('notes')->nullable();
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 10-year clinical record retention — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
            $table->index(['clinic_id', 'patient_id', 'category']);
            $table->index(['clinic_id', 'created_at']);
        });

        Schema::table('patient_consents', function (Blueprint $table): void {
            $table->foreignUuid('sealed_pdf_file_id')
                ->nullable()
                ->after('user_agent')
                ->constrained('patient_files')
                ->nullOnDelete();

            $table->index(['clinic_id', 'sealed_pdf_file_id']);
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() !== 'pgsql') {
            return;
        }

        // Enforce allowed clinical media categories and mandatory PostgreSQL FORCE Row-Level Security.
        $connection->unprepared(<<<'SQL'
            ALTER TABLE patient_files
                ADD CONSTRAINT patient_files_category_check CHECK (
                    category IN ('intraoral_photo', 'xray', 'scanned_chart', 'sealed_consent_pdf')
                );

            ALTER TABLE patient_files ENABLE ROW LEVEL SECURITY;
            ALTER TABLE patient_files FORCE ROW LEVEL SECURITY;

            DROP POLICY IF EXISTS tenant_isolation_policy ON patient_files;
            CREATE POLICY tenant_isolation_policy ON patient_files
                USING (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid)
                WITH CHECK (clinic_id = NULLIF(current_setting('app.current_clinic_id', true), '')::uuid);
        SQL);
    }

    public function down(): void
    {
        Schema::table('patient_consents', function (Blueprint $table): void {
            $table->dropIndex(['clinic_id', 'sealed_pdf_file_id']);
            $table->dropConstrainedForeignId('sealed_pdf_file_id');
        });

        $connection = DB::connection($this->getConnection());

        if ($connection->getDriverName() === 'pgsql') {
            $connection->unprepared(<<<'SQL'
                DROP POLICY IF EXISTS tenant_isolation_policy ON patient_files;
                ALTER TABLE patient_files NO FORCE ROW LEVEL SECURITY;
                ALTER TABLE patient_files DISABLE ROW LEVEL SECURITY;
            SQL);
        }

        Schema::dropIfExists('patient_files');
    }
};
