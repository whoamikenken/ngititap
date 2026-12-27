<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Jobs\SendPatientReminderJob;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\HmoClaim;
use App\Models\OdontogramSnapshot;
use App\Models\PatientConsent;
use App\Models\Reminder;
use App\Models\SterilizationLog;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class StitchParitySubmodulesTest extends TestCase
{
    private const TINY_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE odontogram_snapshots, hmo_claims, sterilization_logs, lab_cases, inventory_items, reminders, payments, invoice_items, invoices, appointments, odontogram_entries, audit_logs, patient_consents, patient_files, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_new_tenant_tables_enforce_postgresql_rls_as_ngititap_app(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->value('id');

        // Seed 1 row in brighttooth for each new table
        $migrator->table('sterilization_logs')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'cycle_number' => 'BT-CYCLE-001',
            'autoclave_unit' => 'BrightTooth Autoclave',
            'temperature_c' => 134.0,
            'pressure_psi' => 30.0,
            'duration_minutes' => 18,
            'spore_test_result' => 'pass',
            'completed_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $migrator->table('hmo_claims')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'patient_id' => $brighttoothPatientId,
            'hmo_provider' => 'Medicard',
            'claim_amount_centavos' => 100000,
            'approved_amount_centavos' => 0,
            'status' => 'submitted',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $migrator->table('odontogram_snapshots')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'patient_id' => $brighttoothPatientId,
            'label' => 'BrightTooth Baseline',
            'snapshot_json' => json_encode([]),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Fail-closed without tenant context
        $this->assertSame(0, DB::table('sterilization_logs')->count());
        $this->assertSame(0, DB::table('hmo_claims')->count());
        $this->assertSame(0, DB::table('odontogram_snapshots')->count());

        // Inside smilecare context, brighttooth rows MUST NOT be visible
        $tenantContext = app(TenantContext::class);
        $tenantContext->runInTransaction($smilecare, function () use ($brighttooth): void {
            $this->assertSame(0, SterilizationLog::query()->where('cycle_number', 'BT-CYCLE-001')->count());
            $this->assertSame(0, HmoClaim::query()->where('hmo_provider', 'Medicard')->count());
            $this->assertSame(0, OdontogramSnapshot::query()->where('label', 'BrightTooth Baseline')->count());

            // Cross-tenant INSERT must fail RLS WITH CHECK
            $thrown = false;
            try {
                DB::table('sterilization_logs')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'cycle_number' => 'EVIL-CROSS-TENANT',
                    'autoclave_unit' => 'Evil Unit',
                    'temperature_c' => 134.0,
                    'pressure_psi' => 30.0,
                    'duration_minutes' => 18,
                    'spore_test_result' => 'pass',
                    'completed_at' => now(),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            } catch (QueryException) {
                $thrown = true;
            }
            $this->assertTrue($thrown, 'RLS WITH CHECK must reject cross-tenant sterilization_logs insert.');
        });
    }

    public function test_sterilization_logs_crud_rbac_and_soft_delete(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $patient = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();

        // Patient blocked (403)
        $this->actingAs($patient, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/sterilization-logs')
            ->assertForbidden();

        // Staff lists seeded logs
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/sterilization-logs')
            ->assertOk()
            ->assertJsonPath('meta.total', 2);

        // Create
        $createRes = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/sterilization-logs', [
                'cycle_number' => 'AC-2026-0999',
                'autoclave_unit' => 'Tuttnauer 3870EA',
                'temperature_c' => 134.0,
                'pressure_psi' => 30.5,
                'duration_minutes' => 20,
                'spore_test_result' => 'pending',
                'notes' => 'Implant cassette load',
            ])
            ->assertCreated()
            ->assertJsonPath('log.cycle_number', 'AC-2026-0999');

        $logId = (string) $createRes->json('log.id');

        // Update spore result
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/sterilization-logs/{$logId}", [
                'spore_test_result' => 'pass',
            ])
            ->assertOk()
            ->assertJsonPath('log.spore_test_result', 'pass');

        // Soft-delete
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/sterilization-logs/{$logId}")
            ->assertOk();

        $deletedAt = DB::connection('pgsql_migrations')
            ->table('sterilization_logs')
            ->where('id', $logId)
            ->value('deleted_at');
        $this->assertNotNull($deletedAt);
    }

    public function test_hmo_claims_crud_and_rbac(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');

        // Patient blocked (403)
        $this->actingAs($patientUser, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/hmo-claims')
            ->assertForbidden();

        // Create
        $createRes = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/hmo-claims', [
                'patient_id' => $patientId,
                'hmo_provider' => 'PhilCare',
                'loa_number' => 'LOA-PHIL-2026-001',
                'claim_amount_centavos' => 300000,
                'status' => 'submitted',
            ])
            ->assertCreated()
            ->assertJsonPath('claim.hmo_provider', 'PhilCare')
            ->assertJsonPath('claim.status', 'submitted');

        $claimId = (string) $createRes->json('claim.id');

        // Approve & settle
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/hmo-claims/{$claimId}", [
                'approved_amount_centavos' => 280000,
                'status' => 'paid',
            ])
            ->assertOk()
            ->assertJsonPath('claim.approved_amount_centavos', 280000)
            ->assertJsonPath('claim.status', 'paid');

        // Soft-delete
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/hmo-claims/{$claimId}")
            ->assertOk();
    }

    public function test_bir_official_receipt_issuance_and_summary_report(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $invoiceId = (string) DB::connection('pgsql_migrations')
            ->table('invoices')
            ->where('clinic_id', $smilecare->id)
            ->where('invoice_number', 'INV-DEMO-0001')
            ->value('id');

        $res = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/official-receipt")
            ->assertOk();

        $orNumber = (string) $res->json('official_receipt_number');
        $this->assertMatchesRegularExpression('/^OR-\d{4}-0001$/', $orNumber);

        // Idempotent second call returns same OR number
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/official-receipt")
            ->assertOk()
            ->assertJsonPath('official_receipt_number', $orNumber);

        // BIR OR Summary report includes the issued OR
        $today = now()->toDateString();
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/reports/bir-or-summary?from={$today}&to={$today}")
            ->assertOk()
            ->assertJsonPath('summary.total_or_count', 1)
            ->assertJsonPath('summary.non_vat_sales_centavos', 400000)
            ->assertJsonPath('receipts.0.official_receipt_number', $orNumber);
    }

    public function test_online_booking_approval_and_decline_workflow(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');

        $start1 = now()->addDays(3)->setTime(10, 0);
        $pending1 = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'scheduled_start' => $start1->toIso8601String(),
                'scheduled_end' => $start1->copy()->addMinutes(45)->toIso8601String(),
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'status' => Appointment::STATUS_PENDING_APPROVAL,
            ])
            ->assertCreated()
            ->assertJsonPath('appointment.status', Appointment::STATUS_PENDING_APPROVAL);

        $pending1Id = (string) $pending1->json('appointment.id');

        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/appointments/{$pending1Id}/approve")
            ->assertOk()
            ->assertJsonPath('appointment.status', Appointment::STATUS_SCHEDULED);

        // Second request -> decline with reason
        $start2 = now()->addDays(4)->setTime(14, 0);
        $pending2 = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'scheduled_start' => $start2->toIso8601String(),
                'scheduled_end' => $start2->copy()->addMinutes(30)->toIso8601String(),
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'status' => Appointment::STATUS_PENDING_APPROVAL,
            ])
            ->assertCreated();

        $pending2Id = (string) $pending2->json('appointment.id');

        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/appointments/{$pending2Id}/decline", [
                'decline_reason' => 'Dentist on PRC seminar; please rebook Friday.',
            ])
            ->assertOk()
            ->assertJsonPath('appointment.status', Appointment::STATUS_CANCELLED)
            ->assertJsonPath('appointment.decline_reason', 'Dentist on PRC seminar; please rebook Friday.');
    }

    public function test_procedure_consent_with_base64_png_esignature(): void
    {
        Storage::fake('s3');

        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');

        $res = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/consents", [
                'ra_10173_privacy_consent' => true,
                'consent_type' => PatientConsent::TYPE_SURGICAL_EXTRACTION,
                'procedure_title' => 'Impacted Lower Third Molar Odontectomy #38',
                'signature_data_url' => 'data:image/png;base64,'.self::TINY_PNG_BASE64,
            ])
            ->assertCreated()
            ->assertJsonPath('consent.consent_type', PatientConsent::TYPE_SURGICAL_EXTRACTION)
            ->assertJsonPath('consent.procedure_title', 'Impacted Lower Third Molar Odontectomy #38');

        $this->assertNotNull($res->json('consent.signature_file_id'));
        $this->assertNotNull($res->json('consent.sealed_pdf_file_id'));

        // Reject invalid signature data URL
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/consents", [
                'ra_10173_privacy_consent' => true,
                'consent_type' => PatientConsent::TYPE_CROWN_PREP,
                'signature_data_url' => 'data:text/html;base64,PHNjcmlwdD4=',
            ])
            ->assertUnprocessable();
    }

    public function test_odontogram_snapshots_bulk_reminders_custom_sections_avatar_and_sidebar_counts(): void
    {
        Queue::fake();
        Storage::fake('public');

        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');

        // 1. Odontogram snapshot
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram/snapshots", [
                'label' => 'Initial Baseline Chart',
                'notes' => 'Pre-restorative charting',
            ])
            ->assertCreated()
            ->assertJsonPath('snapshot.label', 'Initial Baseline Chart');

        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/odontogram/snapshots")
            ->assertOk()
            ->assertJsonPath('meta.total_snapshots', 1);

        // 2. Bulk reminder dispatch
        DB::connection('pgsql_migrations')->table('reminders')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'patient_id' => $patientId,
            'type' => Reminder::TYPE_RECALL_6M,
            'channel' => Reminder::CHANNEL_SMS,
            'scheduled_for' => now()->subMinutes(10),
            'status' => Reminder::STATUS_PENDING,
            'message' => 'Time for your 6-month dental cleaning!',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders/dispatch-pending', ['channel' => 'sms'])
            ->assertAccepted()
            ->assertJsonPath('dispatched_count', 1);

        Queue::assertPushed(SendPatientReminderJob::class, 1);

        // 3. Custom sections sanitized via ClinicSettingsController & exposed on public landing
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/settings', [
                'custom_sections_json' => [
                    [
                        'id' => 'promo-1',
                        'title' => '<b>Holiday</b> Whitening Promo',
                        'body' => '<script>alert(1)</script>20% off in-office whitening this month.',
                        'badge' => 'Limited Offer',
                    ],
                ],
            ])
            ->assertOk()
            ->assertJsonPath('custom_sections_json.0.title', 'Holiday Whitening Promo')
            ->assertJsonPath('custom_sections_json.0.body', 'alert(1)20% off in-office whitening this month.');

        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.custom_sections.0.id', 'promo-1')
            ->assertJsonPath('landing.custom_sections.0.badge', 'Limited Offer');

        // 4. Practitioner avatar upload
        $membershipId = (string) DB::connection('pgsql_migrations')
            ->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $owner->id)
            ->value('id');

        $avatarRes = $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/clinic/staff/{$membershipId}/avatar", [
                'avatar' => UploadedFile::fake()->image('dr-santos.png', 200, 200),
            ])
            ->assertOk();

        $this->assertNotEmpty($avatarRes->json('avatar_url'));

        // 5. Dashboard overview includes sidebar_counts
        $this->actingAs($owner, 'sanctum')
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonStructure([
                'sidebar_counts' => [
                    'patients_count',
                    'active_queue_count',
                    'pending_reminders_count',
                    'low_stock_count',
                    'pending_consents_count',
                    'pending_approval_count',
                ],
            ]);
    }
}
