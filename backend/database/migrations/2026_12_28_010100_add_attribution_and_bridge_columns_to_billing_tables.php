<?php

declare(strict_types=1);

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('invoices', function (Blueprint $table): void {
            $table->foreignUuid('treatment_plan_id')
                ->nullable()
                ->after('patient_id')
                ->constrained('treatment_plans')
                ->nullOnDelete();
            $table->foreignUuid('dentist_user_id')
                ->nullable()
                ->after('treatment_plan_id')
                ->constrained('users')
                ->nullOnDelete();
            $table->foreignUuid('appointment_id')
                ->nullable()
                ->after('dentist_user_id')
                ->constrained('appointments')
                ->nullOnDelete();

            $table->index(['clinic_id', 'treatment_plan_id']);
            $table->index(['clinic_id', 'dentist_user_id']);
            $table->index(['clinic_id', 'appointment_id']);
        });

        Schema::table('invoice_items', function (Blueprint $table): void {
            $table->foreignUuid('treatment_item_id')
                ->nullable()
                ->after('invoice_id')
                ->constrained('treatment_items')
                ->nullOnDelete();
            $table->foreignUuid('procedure_id')
                ->nullable()
                ->after('treatment_item_id')
                ->constrained('clinic_procedures')
                ->nullOnDelete();
            $table->foreignUuid('dentist_user_id')
                ->nullable()
                ->after('procedure_id')
                ->constrained('users')
                ->nullOnDelete();

            $table->index(['clinic_id', 'treatment_item_id']);
            $table->index(['clinic_id', 'procedure_id']);
            $table->index(['clinic_id', 'dentist_user_id']);
        });

        Schema::table('treatment_items', function (Blueprint $table): void {
            $table->timestampTz('billed_at')->nullable()->after('sort_order');
            $table->index(['clinic_id', 'billed_at']);
        });
    }

    public function down(): void
    {
        Schema::table('treatment_items', function (Blueprint $table): void {
            $table->dropIndex(['clinic_id', 'billed_at']);
            $table->dropColumn('billed_at');
        });

        Schema::table('invoice_items', function (Blueprint $table): void {
            $table->dropIndex(['clinic_id', 'dentist_user_id']);
            $table->dropIndex(['clinic_id', 'procedure_id']);
            $table->dropIndex(['clinic_id', 'treatment_item_id']);
            $table->dropConstrainedForeignId('dentist_user_id');
            $table->dropConstrainedForeignId('procedure_id');
            $table->dropConstrainedForeignId('treatment_item_id');
        });

        Schema::table('invoices', function (Blueprint $table): void {
            $table->dropIndex(['clinic_id', 'appointment_id']);
            $table->dropIndex(['clinic_id', 'dentist_user_id']);
            $table->dropIndex(['clinic_id', 'treatment_plan_id']);
            $table->dropConstrainedForeignId('appointment_id');
            $table->dropConstrainedForeignId('dentist_user_id');
            $table->dropConstrainedForeignId('treatment_plan_id');
        });
    }
};
