<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('clinics', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->string('slug', 80)->unique();
            $table->string('name', 160);
            $table->string('tax_status', 32)->default('non_vat'); // non_vat | vat_registered
            $table->string('default_tooth_notation', 32)->default('fdi'); // fdi | universal | palmer
            $table->string('plan_tier', 32)->default('reverse_trial'); // reverse_trial | free_capped | solo | clinic | pro
            $table->timestampTz('trial_ends_at')->nullable();
            $table->unsignedInteger('patient_cap')->default(50);
            $table->timestampsTz();
        });

        Schema::create('clinic_memberships', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('user_id')->constrained('users')->cascadeOnDelete();
            $table->string('role', 32); // owner | associate_dentist | hygienist | receptionist | patient
            $table->boolean('is_active')->default(true);
            $table->timestampsTz();

            $table->index('clinic_id');
            $table->index('user_id');
            $table->unique(['clinic_id', 'user_id']);
        });

        Schema::create('clinic_landing_configs', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->unique()->constrained('clinics')->cascadeOnDelete();
            $table->jsonb('theme_tokens')->default('{}');
            $table->string('hero_title', 200);
            $table->text('hero_subtitle');
            $table->text('about_text')->nullable();
            $table->jsonb('services_json')->default('[]');
            $table->jsonb('clinic_hours_json')->default('[]');
            $table->jsonb('contact_info_json')->default('{}');
            $table->boolean('show_doctors_section')->default(true);
            $table->timestampsTz();

            $table->index('clinic_id');
        });

        Schema::create('patients', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('first_name', 100);
            $table->string('last_name', 100);
            $table->date('birthdate');
            $table->string('sex', 32);
            $table->string('phone', 20);
            $table->string('email')->nullable();
            $table->string('guardian_name', 160)->nullable();
            $table->jsonb('life_threatening_allergies')->default('[]');
            $table->jsonb('medical_history_json')->default('{}');
            $table->timestampsTz();
            $table->softDeletesTz(); // RA 9484 10-year retention tombstone — NEVER hard-delete

            $table->index('clinic_id');
            $table->index(['clinic_id', 'user_id']);
            $table->index(['clinic_id', 'phone']);
        });

        Schema::create('patient_consents', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('patient_id')->constrained('patients')->cascadeOnDelete();
            $table->string('consent_version', 64);
            $table->timestampTz('consented_at');
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->timestampTz('created_at')->useCurrent();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'patient_id']);
        });

        Schema::create('audit_logs', function (Blueprint $table): void {
            $table->uuid('id')->primary();
            $table->foreignUuid('clinic_id')->constrained('clinics')->cascadeOnDelete();
            $table->foreignUuid('actor_user_id')->nullable()->constrained('users')->nullOnDelete();
            $table->string('action', 120);
            $table->string('auditable_type', 160);
            $table->uuid('auditable_id');
            $table->jsonb('metadata_json')->default('{}');
            $table->string('ip_address', 45)->nullable();
            $table->timestampTz('created_at')->useCurrent();

            $table->index('clinic_id');
            $table->index(['clinic_id', 'action']);
            $table->index(['clinic_id', 'created_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('audit_logs');
        Schema::dropIfExists('patient_consents');
        Schema::dropIfExists('patients');
        Schema::dropIfExists('clinic_landing_configs');
        Schema::dropIfExists('clinic_memberships');
        Schema::dropIfExists('clinics');
    }
};
