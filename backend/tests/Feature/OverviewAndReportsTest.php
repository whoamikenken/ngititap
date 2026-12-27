<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Controllers\Api\V1\ReportsController;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\Invoice;
use App\Models\Payment;
use App\Models\Reminder;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class OverviewAndReportsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE reminders, appointments, payments, invoice_items, invoices, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_overview_reports_and_dentists_enforce_postgresql_rls_isolation_as_ngititap_app(): void
    {
        // Confirm runtime connection uses non-superuser, NOBYPASSRLS role
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        // Verify DatabaseSeeder is idempotent (re-running does not duplicate seeded rows)
        (new DatabaseSeeder)->run();

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $this->assertSame(2, $migrator->table('appointments')->where('clinic_id', $smilecare->id)->count());
        $this->assertSame(2, $migrator->table('invoices')->where('clinic_id', $smilecare->id)->count());
        $this->assertSame(1, $migrator->table('patient_consents')->where('clinic_id', $smilecare->id)->count());

        // BrightTooth owner sees ZERO SmileCare appointments, invoices, payments, dentists, or consents
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();
        $brighttoothToken = $brighttoothOwner->createToken('brighttooth')->plainTextToken;

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonPath('patients.active_count', 1)
            ->assertJsonPath('today.appointments_total', 0)
            ->assertJsonPath('financial.today_collected_centavos', 0)
            ->assertJsonPath('financial.month_collected_centavos', 0)
            ->assertJsonPath('financial.outstanding_ar_centavos', 0)
            ->assertJsonPath('financial.month_billed_centavos', 0)
            ->assertJsonPath('consents.total_consents', 0)
            ->assertJsonPath('consents.patients_missing_consent_count', 1);

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/reports/summary')
            ->assertOk()
            ->assertJsonPath('revenue.billed_centavos', 0)
            ->assertJsonPath('revenue.collected_centavos', 0)
            ->assertJsonPath('appointments.total', 0);

        $brighttoothCommissions = $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/reports/commissions')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.user_id', $brighttoothOwner->id)
            ->assertJsonPath('totals.gross_collections_centavos', 0);

        $this->assertNotContains(
            'Dr. Marco Alvarez, DMD',
            collect($brighttoothCommissions->json('data'))->pluck('name')->all()
        );

        $brighttoothDentists = $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/clinic/dentists')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.user_id', $brighttoothOwner->id);

        $this->assertArrayNotHasKey('commission_rate_bps', $brighttoothDentists->json('data.0'));

        // Cross-tenant RBAC: BrightTooth owner targeting SmileCare receives 403 Forbidden everywhere
        foreach ([
            '/api/v1/clinic/dentists',
            '/api/v1/dashboard/overview',
            '/api/v1/reports/summary',
            '/api/v1/reports/commissions',
            '/api/v1/reports/my-commissions',
        ] as $endpoint) {
            $this->withToken($brighttoothToken)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson($endpoint)
                ->assertForbidden();
        }
    }

    public function test_practitioner_profile_management_and_dentists_roster_never_expose_commission_rates(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $associate = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();

        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $associateToken = $associate->createToken('associate')->plainTextToken;
        $patientToken = $patientUser->createToken('patient')->plainTextToken;

        // 1. Seeded patient portal user works out of the box with linked RA 10173 consent
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me')
            ->assertOk()
            ->assertJsonPath('patient.first_name', 'Clarissa')
            ->assertJsonPath('patient.last_name', 'Mendoza')
            ->assertJsonCount(1, 'patient.consents');

        // 2. Owner staff roster exposes full practitioner profile including commission_rate_bps
        $this->app['auth']->forgetGuards();
        $staffRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/staff')
            ->assertOk()
            ->assertJsonPath('meta.total', 2);

        $ownerRow = collect($staffRes->json('data'))->firstWhere('user_id', $owner->id);
        $associateRow = collect($staffRes->json('data'))->firstWhere('user_id', $associate->id);

        $this->assertSame('PRC-0045128', $ownerRow['prc_license_number']);
        $this->assertSame('General & Family Dentistry', $ownerRow['specialty']);
        $this->assertSame(4000, $ownerRow['commission_rate_bps']);
        $this->assertSame('Chair 1', $ownerRow['chair_assignment']);

        $this->assertSame('PRC-0068241', $associateRow['prc_license_number']);
        $this->assertSame('Restorative & Endodontics', $associateRow['specialty']);
        $this->assertSame(3000, $associateRow['commission_rate_bps']);
        $this->assertSame('Chair 2', $associateRow['chair_assignment']);

        // 3. Owner invites a hygienist with practitioner profile fields
        $inviteRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Elena Cruz, RDH',
                'email' => 'hygienist@smilecare.test',
                'role' => ClinicMembership::ROLE_HYGIENIST,
                'phone' => '09174445566',
                'prc_license_number' => 'PRC-RDH-001920',
                'specialty' => 'Preventive Oral Hygiene',
                'commission_rate_bps' => 1500,
                'chair_assignment' => 'Chair 3',
                'availability_json' => [
                    ['day' => 'Mon', 'start' => '09:00', 'end' => '17:00'],
                    ['day' => 'Wed', 'start' => '09:00', 'end' => '17:00'],
                ],
            ])
            ->assertCreated()
            ->assertJsonPath('staff.prc_license_number', 'PRC-RDH-001920')
            ->assertJsonPath('staff.specialty', 'Preventive Oral Hygiene')
            ->assertJsonPath('staff.commission_rate_bps', 1500)
            ->assertJsonPath('staff.chair_assignment', 'Chair 3')
            ->assertJsonCount(2, 'staff.availability_json');

        $hygienistMembershipId = (string) $inviteRes->json('staff.id');

        // 4. Reject invalid commission_rate_bps (>10000 or <0) and inverted availability_json window
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$hygienistMembershipId}", [
                'commission_rate_bps' => 10001,
                'availability_json' => [
                    ['day' => 'Mon', 'start' => '17:00', 'end' => '09:00'],
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['commission_rate_bps', 'availability_json.0.end']);

        // 5. Update practitioner profile fields & verify audit_logs (staff.profile_updated)
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$hygienistMembershipId}", [
                'specialty' => 'Periodontal Prophylaxis',
                'commission_rate_bps' => 2000,
                'chair_assignment' => 'Hygiene Bay 1',
            ])
            ->assertOk()
            ->assertJsonPath('staff.specialty', 'Periodontal Prophylaxis')
            ->assertJsonPath('staff.commission_rate_bps', 2000)
            ->assertJsonPath('staff.chair_assignment', 'Hygiene Bay 1');

        $this->assertTrue(
            DB::connection('pgsql_migrations')
                ->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('auditable_id', $hygienistMembershipId)
                ->where('action', 'staff.profile_updated')
                ->exists()
        );

        // 6. Verify PostgreSQL CHECK constraint blocks invalid commission_rate_bps directly in DB
        $checkBlocked = false;
        try {
            /** @var TenantContext $tenantContext */
            $tenantContext = app(TenantContext::class);
            $tenantContext->runInTransaction($smilecare, function () use ($hygienistMembershipId): void {
                DB::table('clinic_memberships')
                    ->where('id', $hygienistMembershipId)
                    ->update(['commission_rate_bps' => 12000]);
            });
        } catch (QueryException) {
            $checkBlocked = true;
        }
        $this->assertTrue($checkBlocked, 'PostgreSQL CHECK constraint must block commission_rate_bps > 10000.');

        // 7. GET /api/v1/clinic/dentists works for staff & patients and NEVER exposes commission_rate_bps
        foreach ([$ownerToken, $associateToken, $patientToken] as $token) {
            $this->app['auth']->forgetGuards();
            $dentistsRes = $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/clinic/dentists')
                ->assertOk()
                ->assertJsonPath('meta.total', 3);

            foreach ($dentistsRes->json('data') as $practitioner) {
                $this->assertArrayHasKey('user_id', $practitioner);
                $this->assertArrayHasKey('name', $practitioner);
                $this->assertArrayHasKey('role', $practitioner);
                $this->assertArrayHasKey('specialty', $practitioner);
                $this->assertArrayHasKey('prc_license_number', $practitioner);
                $this->assertArrayHasKey('chair_assignment', $practitioner);
                $this->assertArrayHasKey('availability_json', $practitioner);
                $this->assertArrayNotHasKey('commission_rate_bps', $practitioner);
            }
        }
    }

    public function test_dashboard_overview_returns_live_kpis_and_blocks_patients(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $associate = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $clarissaId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Seed 2 pending reminders (1 due now, 1 future) to verify reminder KPIs
        $migrator->table('reminders')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->subMinutes(10),
                'status' => Reminder::STATUS_PENDING,
                'message' => 'Due recall reminder',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_APPOINTMENT_24H,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->addHours(12),
                'status' => Reminder::STATUS_PENDING,
                'message' => 'Future reminder',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Patient receives 403 Forbidden
        $patientToken = $patientUser->createToken('patient')->plainTextToken;
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/dashboard/overview')
            ->assertForbidden();

        // Owner receives full live KPIs
        $this->app['auth']->forgetGuards();
        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $overview = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonPath('patients.active_count', 2)
            ->assertJsonPath('patients.archived_count', 0)
            ->assertJsonPath('patients.patient_cap', 50)
            ->assertJsonPath('patients.plan_tier', 'reverse_trial')
            ->assertJsonPath('today.date', now($smilecare->resolvedTimezone())->toDateString())
            ->assertJsonPath('today.appointments_total', 2)
            ->assertJsonPath('today.checked_in_count', 1)
            ->assertJsonPath('today.in_chair_count', 0)
            ->assertJsonPath('today.completed_count', 0)
            ->assertJsonPath('today.walk_in_count', 1)
            ->assertJsonCount(2, 'today.upcoming')
            ->assertJsonPath('financial.today_collected_centavos', 500_000)
            ->assertJsonPath('financial.month_collected_centavos', 500_000)
            ->assertJsonPath('financial.outstanding_ar_centavos', 100_000)
            ->assertJsonPath('financial.month_billed_centavos', 600_000)
            ->assertJsonPath('reminders.pending_count', 2)
            ->assertJsonPath('reminders.due_now_count', 1)
            ->assertJsonPath('consents.total_consents', 1)
            ->assertJsonPath('consents.patients_missing_consent_count', 1)
            ->assertJsonPath('my_today.assigned_appointments_count', 1)
            ->assertJsonPath('my_today.next_appointment.patient_name', 'Mateo Villanueva')
            ->assertJsonPath('my_today.month_completed_count', 0);

        $this->assertIsInt($overview->json('inventory.total_items'));
        $this->assertIsInt($overview->json('inventory.low_stock_count'));
        $this->assertIsInt($overview->json('lab_cases.active_count'));
        $this->assertIsInt($overview->json('lab_cases.overdue_count'));
        $this->assertNotEmpty($overview->json('recent_activity'));
        $this->assertArrayHasKey('action', $overview->json('recent_activity.0'));
        $this->assertArrayHasKey('actor_name', $overview->json('recent_activity.0'));
        $this->assertArrayHasKey('auditable_type', $overview->json('recent_activity.0'));

        // Associate dentist sees my_today scoped to auth()->id()
        $this->app['auth']->forgetGuards();
        $associateToken = $associate->createToken('associate')->plainTextToken;
        $this->withToken($associateToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonPath('my_today.assigned_appointments_count', 1)
            ->assertJsonPath('my_today.next_appointment.patient_name', 'Clarissa Mendoza')
            ->assertJsonPath('my_today.next_appointment.dentist_name', 'Dr. Marco Alvarez, DMD');
    }

    public function test_reports_summary_computes_vat_sc_pwd_methods_appointments_and_daily_collections(): void
    {
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();
        $owner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $rafaelId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->value('id');

        // Seed controlled November 2026 dataset on VAT-registered BrightTooth
        $stdInvoiceId = (string) Str::uuid();
        $scPwdInvoiceId = (string) Str::uuid();
        $voidInvoiceId = (string) Str::uuid();

        $migrator->table('invoices')->insert([
            [
                'id' => $stdInvoiceId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'invoice_number' => 'INV-BT-1001',
                'tax_status_snapshot' => Invoice::TAX_STATUS_VAT_REGISTERED,
                'is_senior_or_pwd' => false,
                'senior_pwd_id_number' => null,
                'subtotal_centavos' => 112_000,
                'vat_centavos' => 12_000,
                'discount_centavos' => 0,
                'total_centavos' => 112_000,
                'status' => Invoice::STATUS_PAID,
                'issued_at' => '2026-11-10 02:00:00+00',
                'created_at' => '2026-11-10 02:00:00+00',
                'updated_at' => '2026-11-10 02:00:00+00',
            ],
            [
                'id' => $scPwdInvoiceId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'invoice_number' => 'INV-BT-1002',
                'tax_status_snapshot' => Invoice::TAX_STATUS_VAT_REGISTERED,
                'is_senior_or_pwd' => true,
                'senior_pwd_id_number' => 'PWD-QC-2026-0099',
                'subtotal_centavos' => 112_000,
                'vat_centavos' => 0,
                'discount_centavos' => 20_000,
                'total_centavos' => 80_000,
                'status' => Invoice::STATUS_PARTIALLY_PAID,
                'issued_at' => '2026-11-15 03:00:00+00',
                'created_at' => '2026-11-15 03:00:00+00',
                'updated_at' => '2026-11-15 03:00:00+00',
            ],
            [
                'id' => $voidInvoiceId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'invoice_number' => 'INV-BT-1003',
                'tax_status_snapshot' => Invoice::TAX_STATUS_VAT_REGISTERED,
                'is_senior_or_pwd' => false,
                'senior_pwd_id_number' => null,
                'subtotal_centavos' => 500_000,
                'vat_centavos' => 53_571,
                'discount_centavos' => 0,
                'total_centavos' => 500_000,
                'status' => Invoice::STATUS_VOIDED,
                'issued_at' => '2026-11-16 03:00:00+00',
                'created_at' => '2026-11-16 03:00:00+00',
                'updated_at' => '2026-11-16 03:00:00+00',
            ],
        ]);

        $migrator->table('payments')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'invoice_id' => $stdInvoiceId,
                'recorded_by_user_id' => $owner->id,
                'amount_centavos' => 112_000,
                'method' => Payment::METHOD_MAYA,
                'paid_at' => '2026-11-10 02:30:00+00',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'invoice_id' => $scPwdInvoiceId,
                'recorded_by_user_id' => $owner->id,
                'amount_centavos' => 50_000,
                'method' => Payment::METHOD_GCASH,
                'paid_at' => '2026-11-15 04:00:00+00',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $migrator->table('appointments')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Ortho Bay 1',
                'scheduled_start' => '2026-11-10 01:00:00+00',
                'scheduled_end' => '2026-11-10 02:00:00+00',
                'status' => Appointment::STATUS_COMPLETED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Ortho Bay 1',
                'scheduled_start' => '2026-11-12 01:00:00+00',
                'scheduled_end' => '2026-11-12 01:30:00+00',
                'status' => Appointment::STATUS_CANCELLED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Ortho Bay 1',
                'scheduled_start' => '2026-11-14 01:00:00+00',
                'scheduled_end' => '2026-11-14 01:30:00+00',
                'status' => Appointment::STATUS_NO_SHOW,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Ortho Bay 2',
                'scheduled_start' => '2026-11-15 02:00:00+00',
                'scheduled_end' => '2026-11-15 02:30:00+00',
                'status' => Appointment::STATUS_COMPLETED,
                'visit_type' => Appointment::VISIT_TYPE_WALK_IN,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $ownerToken = $owner->createToken('owner')->plainTextToken;

        // Invalid range rejected with 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/reports/summary?from=2026-11-20&to=2026-11-10')
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['to']);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/reports/summary?from=2026-11-01&to=2026-11-30')
            ->assertOk()
            ->assertJsonPath('period.from', '2026-11-01')
            ->assertJsonPath('period.to', '2026-11-30')
            ->assertJsonPath('revenue.billed_centavos', 192_000)
            ->assertJsonPath('revenue.collected_centavos', 162_000)
            ->assertJsonPath('revenue.outstanding_centavos', 30_000)
            ->assertJsonPath('revenue.vat_centavos', 12_000)
            ->assertJsonPath('revenue.sc_pwd_discount_centavos', 20_000)
            ->assertJsonPath('revenue.invoice_count', 2)
            ->assertJsonPath('revenue.paid_invoice_count', 1)
            ->assertJsonPath('revenue.sc_pwd_invoice_count', 1)
            ->assertJsonPath('collections_by_method.maya.amount_centavos', 112_000)
            ->assertJsonPath('collections_by_method.maya.count', 1)
            ->assertJsonPath('collections_by_method.gcash.amount_centavos', 50_000)
            ->assertJsonPath('collections_by_method.gcash.count', 1)
            ->assertJsonPath('collections_by_method.cash.amount_centavos', 0)
            ->assertJsonPath('collections_by_method.bank_transfer.amount_centavos', 0)
            ->assertJsonPath('collections_by_method.card.amount_centavos', 0)
            ->assertJsonPath('collections_by_method.hmo.amount_centavos', 0)
            ->assertJsonPath('appointments.total', 4)
            ->assertJsonPath('appointments.completed', 2)
            ->assertJsonPath('appointments.cancelled', 1)
            ->assertJsonPath('appointments.no_show', 1)
            ->assertJsonPath('appointments.walk_in', 1)
            ->assertJsonCount(2, 'daily_collections')
            ->assertJsonPath('daily_collections.0.date', '2026-11-10')
            ->assertJsonPath('daily_collections.0.amount_centavos', 112_000)
            ->assertJsonPath('daily_collections.1.date', '2026-11-15')
            ->assertJsonPath('daily_collections.1.amount_centavos', 50_000);

        // Patient is blocked with 403 on /reports/summary
        $this->app['auth']->forgetGuards();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $patientToken = $patientUser->createToken('patient')->plainTextToken;
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/summary')
            ->assertForbidden();
    }

    public function test_commissions_exact_centavo_math_owner_only_and_my_commissions_isolation(): void
    {
        // 1. Unit verification of exact half-up integer math
        $this->assertSame(0, ReportsController::calculateCommissionCentavos(0, 3000));
        $this->assertSame(0, ReportsController::calculateCommissionCentavos(100_000, 0));
        $this->assertSame(30_000, ReportsController::calculateCommissionCentavos(100_000, 3000));
        $this->assertSame(1, ReportsController::calculateCommissionCentavos(1, 5000)); // exact .5 -> rounds up
        $this->assertSame(0, ReportsController::calculateCommissionCentavos(1, 4999)); // 0.4999 -> rounds down
        $this->assertSame(11_110, ReportsController::calculateCommissionCentavos(33_333, 3333)); // 11109.8889 -> 11110
        $this->assertSame(75_002, ReportsController::calculateCommissionCentavos(250_005, 3000)); // 75001.5 -> 75002

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $associate = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        // Seed a receptionist & hygienist for RBAC checks
        $receptionist = $this->createStaffUser($smilecare, ClinicMembership::ROLE_RECEPTIONIST, 'desk.reports@smilecare.test');
        $hygienist = $this->createStaffUser($smilecare, ClinicMembership::ROLE_HYGIENIST, 'hyg.reports@smilecare.test', 2000);

        $clarissaId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $mateoId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Mateo')
            ->value('id');

        // Create a third patient with NO appointments to verify unassigned fallback
        $unassignedPatientId = (string) Str::uuid();
        $migrator->table('patients')->insert([
            'id' => $unassignedPatientId,
            'clinic_id' => $smilecare->id,
            'first_name' => 'Walkin',
            'last_name' => 'Unassigned',
            'birthdate' => '1990-01-01',
            'sex' => 'other',
            'phone' => '+639179990011',
            'life_threatening_allergies' => json_encode([]),
            'medical_history_json' => json_encode([]),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Seed October 2026 completed visits + invoices/payments
        $ownerApptId = (string) Str::uuid();
        $assocAppt1Id = (string) Str::uuid();
        $assocAppt2Id = (string) Str::uuid();

        $migrator->table('appointments')->insert([
            [
                'id' => $ownerApptId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $mateoId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-10-05 01:00:00+00',
                'scheduled_end' => '2026-10-05 01:45:00+00',
                'status' => Appointment::STATUS_COMPLETED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'Owner prophylaxis',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $assocAppt1Id,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'dentist_user_id' => $associate->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => '2026-10-10 02:00:00+00',
                'scheduled_end' => '2026-10-10 03:00:00+00',
                'status' => Appointment::STATUS_COMPLETED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'Endodontic access',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $assocAppt2Id,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'dentist_user_id' => $associate->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => '2026-10-18 02:00:00+00',
                'scheduled_end' => '2026-10-18 03:00:00+00',
                'status' => Appointment::STATUS_COMPLETED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'Final obturation',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $ownerInvId = (string) Str::uuid();
        $assocInvId = (string) Str::uuid();
        $unassignedInvId = (string) Str::uuid();

        $migrator->table('invoices')->insert([
            [
                'id' => $ownerInvId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $mateoId,
                'invoice_number' => 'INV-OCT-0001',
                'tax_status_snapshot' => Invoice::TAX_STATUS_NON_VAT,
                'is_senior_or_pwd' => false,
                'subtotal_centavos' => 33_333,
                'vat_centavos' => 0,
                'discount_centavos' => 0,
                'total_centavos' => 33_333,
                'status' => Invoice::STATUS_PAID,
                'issued_at' => '2026-10-05 02:00:00+00',
                'created_at' => '2026-10-05 02:00:00+00',
                'updated_at' => '2026-10-05 02:00:00+00',
            ],
            [
                'id' => $assocInvId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'invoice_number' => 'INV-OCT-0002',
                'tax_status_snapshot' => Invoice::TAX_STATUS_NON_VAT,
                'is_senior_or_pwd' => false,
                'subtotal_centavos' => 250_005,
                'vat_centavos' => 0,
                'discount_centavos' => 0,
                'total_centavos' => 250_005,
                'status' => Invoice::STATUS_PAID,
                'issued_at' => '2026-10-10 03:00:00+00',
                'created_at' => '2026-10-10 03:00:00+00',
                'updated_at' => '2026-10-10 03:00:00+00',
            ],
            [
                'id' => $unassignedInvId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $unassignedPatientId,
                'invoice_number' => 'INV-OCT-0003',
                'tax_status_snapshot' => Invoice::TAX_STATUS_NON_VAT,
                'is_senior_or_pwd' => false,
                'subtotal_centavos' => 100_000,
                'vat_centavos' => 0,
                'discount_centavos' => 0,
                'total_centavos' => 100_000,
                'status' => Invoice::STATUS_PAID,
                'issued_at' => '2026-10-20 03:00:00+00',
                'created_at' => '2026-10-20 03:00:00+00',
                'updated_at' => '2026-10-20 03:00:00+00',
            ],
        ]);

        $migrator->table('payments')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'invoice_id' => $ownerInvId,
                'recorded_by_user_id' => $receptionist->id,
                'amount_centavos' => 33_333,
                'method' => Payment::METHOD_CASH,
                'paid_at' => '2026-10-05 02:30:00+00',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'invoice_id' => $assocInvId,
                'recorded_by_user_id' => $receptionist->id,
                'amount_centavos' => 100_000,
                'method' => Payment::METHOD_GCASH,
                'paid_at' => '2026-10-10 03:30:00+00',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'invoice_id' => $assocInvId,
                'recorded_by_user_id' => $receptionist->id,
                'amount_centavos' => 150_005,
                'method' => Payment::METHOD_BANK_TRANSFER,
                'paid_at' => '2026-10-18 03:30:00+00',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'invoice_id' => $unassignedInvId,
                'recorded_by_user_id' => $receptionist->id,
                'amount_centavos' => 100_000,
                'method' => Payment::METHOD_CASH,
                'paid_at' => '2026-10-20 03:30:00+00',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // 2. Owner views /reports/commissions with exact integer centavo half-up payouts
        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $commissionsRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/commissions?from=2026-10-01&to=2026-10-31')
            ->assertOk()
            ->assertJsonPath('period.from', '2026-10-01')
            ->assertJsonPath('period.to', '2026-10-31')
            ->assertJsonPath('totals.completed_visits', 3)
            ->assertJsonPath('totals.gross_collections_centavos', 283_338)
            ->assertJsonPath('totals.commission_centavos', 88_335) // 13_333 + 75_002
            ->assertJsonPath('totals.unassigned_collections_centavos', 100_000);

        $rows = collect($commissionsRes->json('data'));
        $ownerRow = $rows->firstWhere('user_id', $owner->id);
        $assocRow = $rows->firstWhere('user_id', $associate->id);
        $hygRow = $rows->firstWhere('user_id', $hygienist->id);

        // Owner: 4000 bps (40%) of 33,333 = intdiv(133_332_000 + 5000, 10000) = 13,333
        $this->assertSame(1, $ownerRow['completed_visits']);
        $this->assertSame(33_333, $ownerRow['gross_collections_centavos']);
        $this->assertSame(13_333, $ownerRow['commission_centavos']);

        // Associate: 3000 bps (30%) of 250,005 = intdiv(750_015_000 + 5000, 10000) = 75,002 (half-up)
        $this->assertSame(2, $assocRow['completed_visits']);
        $this->assertSame(250_005, $assocRow['gross_collections_centavos']);
        $this->assertSame(75_002, $assocRow['commission_centavos']);

        // Hygienist: 0 visits, 0 gross, 0 commission
        $this->assertSame(0, $hygRow['completed_visits']);
        $this->assertSame(0, $hygRow['gross_collections_centavos']);
        $this->assertSame(0, $hygRow['commission_centavos']);

        // 3. Non-owners strictly receive 403 Forbidden on /reports/commissions
        foreach ([$associate, $hygienist, $receptionist, $patientUser] as $nonOwner) {
            $this->app['auth']->forgetGuards();
            $token = $nonOwner->createToken('non-owner')->plainTextToken;
            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/reports/commissions?from=2026-10-01&to=2026-10-31')
                ->assertForbidden();
        }

        // 4. Personal /reports/my-commissions returns ONLY auth()->id()'s own summary & completed visits
        $this->app['auth']->forgetGuards();
        $assocToken = $associate->createToken('assoc')->plainTextToken;
        $myCommissions = $this->withToken($assocToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/my-commissions?from=2026-10-01&to=2026-10-31')
            ->assertOk()
            ->assertJsonPath('practitioner.user_id', $associate->id)
            ->assertJsonPath('practitioner.commission_rate_bps', 3000)
            ->assertJsonPath('practitioner.completed_visits', 2)
            ->assertJsonPath('practitioner.gross_collections_centavos', 250_005)
            ->assertJsonPath('practitioner.commission_centavos', 75_002)
            ->assertJsonCount(2, 'completed_appointments');

        $returnedApptIds = collect($myCommissions->json('completed_appointments'))->pluck('id')->all();
        $this->assertEqualsCanonicalizing([$assocAppt1Id, $assocAppt2Id], $returnedApptIds);
        $this->assertNotContains($ownerApptId, $returnedApptIds);

        // Hygienist can view their own personal summary (0 visits)
        $this->app['auth']->forgetGuards();
        $hygToken = $hygienist->createToken('hyg')->plainTextToken;
        $this->withToken($hygToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/my-commissions?from=2026-10-01&to=2026-10-31')
            ->assertOk()
            ->assertJsonPath('practitioner.user_id', $hygienist->id)
            ->assertJsonPath('practitioner.commission_centavos', 0)
            ->assertJsonCount(0, 'completed_appointments');

        // Receptionist and patient strictly receive 403 Forbidden on /reports/my-commissions
        foreach ([$receptionist, $patientUser] as $blockedUser) {
            $this->app['auth']->forgetGuards();
            $token = $blockedUser->createToken('blocked')->plainTextToken;
            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/reports/my-commissions?from=2026-10-01&to=2026-10-31')
                ->assertForbidden();
        }
    }

    private function createStaffUser(
        Clinic $clinic,
        string $role,
        string $email,
        int $commissionRateBps = 0,
    ): User {
        $user = User::query()->create([
            'name' => 'Staff '.ucfirst($role),
            'email' => $email,
            'phone' => '+63917888'.random_int(1000, 9999),
            'password' => Hash::make('Password123!'),
        ]);

        DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $clinic->id,
            'user_id' => $user->id,
            'role' => $role,
            'is_active' => true,
            'commission_rate_bps' => $commissionRateBps,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $user;
    }
}
