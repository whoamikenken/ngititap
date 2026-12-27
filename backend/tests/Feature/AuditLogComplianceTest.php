<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class AuditLogComplianceTest extends TestCase
{
    private Clinic $smilecare;

    private Clinic $brighttooth;

    private User $owner;

    private User $dentist;

    private User $receptionist;

    private User $patientUser;

    private string $smilecarePatientId;

    private string $brighttoothPatientId;

    protected function setUp(): void
    {
        parent::setUp();

        $migrator = DB::connection('pgsql_migrations');
        $migrator->statement(
            'TRUNCATE TABLE patient_claim_tokens, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        $smilecareId = (string) Str::uuid();
        $brighttoothId = (string) Str::uuid();

        $migrator->table('clinics')->insert([
            [
                'id' => $smilecareId,
                'slug' => 'smilecare',
                'name' => 'SmileCare Dental Studio',
                'tax_status' => 'non_vat',
                'default_tooth_notation' => 'fdi',
                'plan_tier' => 'reverse_trial',
                'patient_cap' => 50,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothId,
                'slug' => 'brighttooth',
                'name' => 'BrightTooth Family & Braces',
                'tax_status' => 'vat_registered',
                'default_tooth_notation' => 'fdi',
                'plan_tier' => 'solo',
                'patient_cap' => 500,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $this->smilecare = Clinic::query()->findOrFail($smilecareId);
        $this->brighttooth = Clinic::query()->findOrFail($brighttoothId);

        $this->owner = User::query()->create([
            'name' => 'Dr. Maria Santos',
            'email' => 'admin@smilecare.com',
            'phone' => '+639171000001',
            'password' => Hash::make('password'),
        ]);
        $this->dentist = User::query()->create([
            'name' => 'Dr. Jose Reyes',
            'email' => 'dentist@smilecare.com',
            'phone' => '+639171000002',
            'password' => Hash::make('password'),
        ]);
        $this->receptionist = User::query()->create([
            'name' => 'Front Desk Staff',
            'email' => 'frontdesk@smilecare.com',
            'phone' => '+639171000003',
            'password' => Hash::make('password'),
        ]);
        $this->patientUser = User::query()->create([
            'name' => 'Clarissa Mendoza',
            'email' => 'patient@smilecare.com',
            'phone' => '+639171000004',
            'password' => Hash::make('password'),
        ]);

        $migrator->table('clinic_memberships')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'user_id' => $this->owner->id,
                'role' => ClinicMembership::ROLE_OWNER,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'user_id' => $this->dentist->id,
                'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'user_id' => $this->receptionist->id,
                'role' => ClinicMembership::ROLE_RECEPTIONIST,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'user_id' => $this->patientUser->id,
                'role' => ClinicMembership::ROLE_PATIENT,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $this->smilecarePatientId = (string) Str::uuid();
        $this->brighttoothPatientId = (string) Str::uuid();

        $migrator->table('patients')->insert([
            [
                'id' => $this->smilecarePatientId,
                'clinic_id' => $this->smilecare->id,
                'user_id' => $this->patientUser->id,
                'first_name' => 'Clarissa',
                'last_name' => 'Mendoza',
                'birthdate' => '1991-08-19',
                'sex' => 'female',
                'phone' => '+639175001122',
                'email' => 'patient@smilecare.com',
                'life_threatening_allergies' => json_encode(['Penicillin']),
                'medical_history_json' => json_encode([]),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $this->brighttoothPatientId,
                'clinic_id' => $this->brighttooth->id,
                'user_id' => null,
                'first_name' => 'Rafael',
                'last_name' => 'Aquino',
                'birthdate' => '1988-02-14',
                'sex' => 'male',
                'phone' => '+639185009988',
                'email' => 'rafael@brighttooth.test',
                'life_threatening_allergies' => json_encode([]),
                'medical_history_json' => json_encode([]),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);
    }

    public function test_owner_can_search_filter_and_paginate_clinic_wide_audit_logs(): void
    {
        DB::connection('pgsql_migrations')->table('audit_logs')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'actor_user_id' => $this->owner->id,
                'action' => 'invoice.voided',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->smilecarePatientId,
                'metadata_json' => json_encode(['reason' => 'Duplicate OR entry', 'token' => 'secret-should-strip']),
                'ip_address' => '10.0.0.15',
                'created_at' => now()->subDays(2),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'actor_user_id' => $this->dentist->id,
                'action' => 'patient.updated',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->smilecarePatientId,
                'metadata_json' => json_encode(['updated_fields' => ['life_threatening_allergies']]),
                'ip_address' => '10.0.0.22',
                'created_at' => now()->subMinutes(5),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->brighttooth->id,
                'actor_user_id' => $this->owner->id,
                'action' => 'invoice.voided',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->brighttoothPatientId,
                'metadata_json' => json_encode(['reason' => 'BrightTooth private row']),
                'ip_address' => '192.168.1.99',
                'created_at' => now(),
            ],
        ]);

        $token = $this->owner->createToken('test')->plainTextToken;

        // Filter by action + search query (must NEVER include BrightTooth row and must strip sensitive metadata keys)
        $response = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/audit-logs?action=invoice.voided&q=Duplicate');

        $response->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.action', 'invoice.voided')
            ->assertJsonPath('data.0.ip_address', '10.0.0.15')
            ->assertJsonPath('data.0.metadata_json.reason', 'Duplicate OR entry')
            ->assertJsonMissingPath('data.0.metadata_json.token')
            ->assertJsonPath('meta.scope', 'clinic');

        // Filter by actor_user_id & auditable_type alias
        $actorFiltered = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/audit-logs?actor_user_id={$this->dentist->id}&auditable_type=patient&auditable_id={$this->smilecarePatientId}");

        $actorFiltered->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.action', 'patient.updated')
            ->assertJsonPath('data.0.auditable_type_short', 'Patient');

        // Filter by date window (from today should exclude the 2-day-old row)
        $todayPht = now('Asia/Manila')->format('Y-m-d');
        $dateFiltered = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/audit-logs?from={$todayPht}&to={$todayPht}&action=invoice.voided");

        $dateFiltered->assertOk()
            ->assertJsonCount(0, 'data');
    }

    public function test_clinical_staff_can_view_patient_timeline_only_and_receptionist_or_patient_are_blocked(): void
    {
        DB::connection('pgsql_migrations')->table('audit_logs')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'actor_user_id' => $this->dentist->id,
                'action' => 'patient.updated',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->smilecarePatientId,
                'metadata_json' => json_encode(['updated_fields' => ['medical_history_json']]),
                'ip_address' => '10.10.10.10',
                'created_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'actor_user_id' => $this->dentist->id,
                'action' => 'auth.login',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->smilecarePatientId,
                'metadata_json' => json_encode(['note' => 'should be excluded']),
                'ip_address' => '10.10.10.11',
                'created_at' => now(),
            ],
        ]);

        $dentistToken = $this->dentist->createToken('test')->plainTextToken;
        $receptionistToken = $this->receptionist->createToken('test')->plainTextToken;
        $patientToken = $this->patientUser->createToken('test')->plainTextToken;

        // Associate dentist blocked from clinic-wide audit trail
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/audit-logs')
            ->assertForbidden();

        // Associate dentist ALLOWED for patient-scoped timeline (excluding auth.* & IP/email metadata)
        $timeline = $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/audit-logs?auditable_type=patient&auditable_id={$this->smilecarePatientId}");

        $timeline->assertOk()
            ->assertJsonPath('meta.scope', 'patient_timeline');

        $actions = collect($timeline->json('data'))->pluck('action')->all();
        $this->assertContains('patient.updated', $actions);
        $this->assertNotContains('auth.login', $actions);
        $this->assertNull($timeline->json('data.0.ip_address'));
        $this->assertNull($timeline->json('data.0.actor_email'));

        // Associate dentist attempting to inspect BrightTooth patient UUID gets 404 (RLS isolation)
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/audit-logs?auditable_type=patient&auditable_id={$this->brighttoothPatientId}")
            ->assertNotFound();

        // Receptionist & Patient blocked on both clinic-wide and patient-scoped queries
        $this->app['auth']->forgetGuards();
        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/audit-logs?auditable_type=patient&auditable_id={$this->smilecarePatientId}")
            ->assertForbidden();

        $this->app['auth']->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/audit-logs?auditable_type=patient&auditable_id={$this->smilecarePatientId}")
            ->assertForbidden();
    }

    public function test_owner_only_csv_export_streams_tenant_scoped_rows_and_self_audits(): void
    {
        DB::connection('pgsql_migrations')->table('audit_logs')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->smilecare->id,
                'actor_user_id' => $this->owner->id,
                'action' => 'patient.exported_marker',
                'auditable_type' => Clinic::class,
                'auditable_id' => $this->smilecare->id,
                'metadata_json' => json_encode(['note' => 'SmileCare marker']),
                'ip_address' => '127.0.0.1',
                'created_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->brighttooth->id,
                'actor_user_id' => $this->owner->id,
                'action' => 'patient.brighttooth_secret',
                'auditable_type' => Clinic::class,
                'auditable_id' => $this->brighttooth->id,
                'metadata_json' => json_encode(['note' => 'BrightTooth secret']),
                'ip_address' => '127.0.0.1',
                'created_at' => now(),
            ],
        ]);

        // Dentist cannot export
        $this->withToken($this->dentist->createToken('test')->plainTextToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->get('/api/v1/audit-logs/export')
            ->assertForbidden();

        // Owner exports CSV
        $this->app['auth']->forgetGuards();
        $response = $this->withToken($this->owner->createToken('test')->plainTextToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->get('/api/v1/audit-logs/export');

        $response->assertOk();
        $this->assertStringContainsString('text/csv', (string) $response->headers->get('Content-Type'));
        $this->assertStringContainsString('audit-logs-smilecare-', (string) $response->headers->get('Content-Disposition'));

        $csv = $response->streamedContent();
        $this->assertStringContainsString('Timestamp (PHT)', $csv);
        $this->assertStringContainsString('patient.exported_marker', $csv);
        $this->assertStringNotContainsString('patient.brighttooth_secret', $csv);

        // Verify self-auditing `audit_log.exported` record was appended
        $exportAuditExists = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $this->smilecare->id)
            ->where('actor_user_id', $this->owner->id)
            ->where('action', 'audit_log.exported')
            ->exists();

        $this->assertTrue($exportAuditExists, 'Expected CSV export to append an audit_log.exported record.');
    }

    public function test_compliance_indexes_exist_and_append_only_trigger_remains_enforced(): void
    {
        $indexes = DB::connection('pgsql_migrations')
            ->table('pg_indexes')
            ->where('tablename', 'audit_logs')
            ->pluck('indexname')
            ->all();

        $this->assertContains('audit_logs_clinic_actor_created_idx', $indexes);
        $this->assertContains('audit_logs_clinic_auditable_idx', $indexes);

        $auditId = (string) Str::uuid();
        DB::connection('pgsql_migrations')->table('audit_logs')->insert([
            'id' => $auditId,
            'clinic_id' => $this->smilecare->id,
            'action' => 'compliance.check',
            'auditable_type' => Clinic::class,
            'auditable_id' => $this->smilecare->id,
            'metadata_json' => json_encode([]),
            'created_at' => now(),
        ]);

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $blocked = false;
        try {
            $tenantContext->runInTransaction($this->smilecare, function () use ($auditId): void {
                AuditLog::query()->where('id', $auditId)->delete();
            });
        } catch (QueryException $e) {
            $blocked = str_contains($e->getMessage(), 'audit_logs is append-only');
        }

        $this->assertTrue($blocked, 'Expected audit_logs append-only trigger to remain active.');
    }
}
