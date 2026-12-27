<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class AppointmentTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE appointments, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_appointments_rls_isolation_as_ngititap_app(): void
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
        $smilecarePatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');
        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->value('id');

        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();

        $smilecareApptId = (string) Str::uuid();
        $brighttoothApptId = (string) Str::uuid();

        $migrator->table('appointments')->insert([
            [
                'id' => $smilecareApptId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'dentist_user_id' => $smilecareOwner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-28 09:00:00+00',
                'scheduled_end' => '2026-12-28 09:45:00+00',
                'status' => Appointment::STATUS_SCHEDULED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'SmileCare prophylaxis',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothApptId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'dentist_user_id' => $brighttoothOwner->id,
                'chair_label' => 'Ortho Bay A',
                'scheduled_start' => '2026-12-28 09:00:00+00',
                'scheduled_end' => '2026-12-28 09:45:00+00',
                'status' => Appointment::STATUS_SCHEDULED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'BrightTooth braces adjustment',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context, ngititap_app sees 0 rows
        $this->assertSame(0, DB::table('appointments')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $expectedSmilecareApptIds = $migrator->table('appointments')
            ->where('clinic_id', $smilecare->id)
            ->pluck('id')
            ->all();

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareApptId, $expectedSmilecareApptIds, $brighttoothApptId): void {
            // Raw query builder (bypassing Eloquent Global Scopes) must be strictly isolated by PostgreSQL RLS
            $rawIds = DB::table('appointments')->pluck('id')->all();
            $this->assertEqualsCanonicalizing($expectedSmilecareApptIds, $rawIds);
            $this->assertContains($smilecareApptId, $rawIds);
            $this->assertNotContains($brighttoothApptId, $rawIds);

            $eloquentIds = Appointment::query()->pluck('id')->all();
            $this->assertEqualsCanonicalizing($expectedSmilecareApptIds, $eloquentIds);

            // Cross-tenant update/delete affects 0 rows
            $this->assertSame(
                0,
                DB::table('appointments')->where('id', $brighttoothApptId)->update(['notes' => 'Tampered'])
            );
            $this->assertSame(
                0,
                DB::table('appointments')->where('id', $brighttoothApptId)->delete()
            );
        });

        // Cross-tenant insert while in SmileCare context must fail WITH CHECK RLS policy
        $insertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId): void {
                DB::table('appointments')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'scheduled_start' => '2026-12-28 11:00:00+00',
                    'scheduled_end' => '2026-12-28 11:30:00+00',
                    'status' => Appointment::STATUS_SCHEDULED,
                    'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $insertBlocked = true;
        }
        $this->assertTrue($insertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant appointment insert.');

        // HTTP API isolation checks
        $token = $smilecareOwner->createToken('test')->plainTextToken;

        $listResponse = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/appointments')
            ->assertOk();

        $listedIds = collect($listResponse->json('data'))->pluck('id')->all();
        $this->assertEqualsCanonicalizing($expectedSmilecareApptIds, $listedIds);
        $this->assertContains($smilecareApptId, $listedIds);
        $this->assertNotContains($brighttoothApptId, $listedIds);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/appointments/{$brighttoothApptId}")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$brighttoothApptId}/status", ['status' => 'checked_in'])
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/appointments/{$brighttoothApptId}")
            ->assertNotFound();
    }

    public function test_rbac_permits_staff_roles_and_blocks_patient_role(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();

        // Register a real patient via public endpoint
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Miguel',
            'last_name' => 'Lim',
            'birthdate' => '1994-06-15',
            'sex' => 'male',
            'phone' => '09173334455',
            'email' => 'miguel.lim@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Seed one appointment as owner first
        $this->app['auth']->forgetGuards();
        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $created = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-28T10:00:00Z',
                'scheduled_end' => '2026-12-28T10:45:00Z',
                'visit_type' => 'appointment',
            ]);
        $created->assertCreated();
        $appointmentId = (string) $created->json('appointment.id');

        // Patient gets 403 on all staff schedule endpoints
        $this->app['auth']->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/appointments')
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'visit_type' => 'walk_in',
            ])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/appointments/{$appointmentId}")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$appointmentId}", ['notes' => 'Blocked'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$appointmentId}/status", ['status' => 'checked_in'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/appointments/{$appointmentId}")
            ->assertForbidden();

        // Receptionist, hygienist, and associate_dentist are all permitted
        foreach ([
            ClinicMembership::ROLE_RECEPTIONIST,
            ClinicMembership::ROLE_HYGIENIST,
            ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ] as $idx => $role) {
            $staffUser = User::query()->create([
                'name' => "Staff {$role}",
                'email' => "{$role}.schedule@smilecare.test",
                'phone' => '+63917000330'.$idx,
                'password' => Hash::make('Password123!'),
            ]);
            DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'user_id' => $staffUser->id,
                'role' => $role,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $this->app['auth']->forgetGuards();
            $staffToken = $staffUser->createToken('test')->plainTextToken;

            $staffApptList = $this->withToken($staffToken)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/appointments')
                ->assertOk();

            $this->assertContains($appointmentId, collect($staffApptList->json('data'))->pluck('id')->all());
        }
    }

    public function test_walk_in_queue_creation_filters_and_status_transitions_with_audit_logs(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientIds = DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->orderBy('first_name')
            ->pluck('id')
            ->all();

        $clarissaId = (string) $patientIds[0];
        $mateoId = (string) $patientIds[1];

        // 1. Create a walk-in queue entry with defaults (checked_in, immediate 30-min slot)
        $walkIn = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $mateoId,
                'visit_type' => 'walk_in',
                'notes' => 'Toothache walk-in',
            ]);

        $walkIn->assertCreated()
            ->assertJsonPath('appointment.visit_type', 'walk_in')
            ->assertJsonPath('appointment.status', 'checked_in')
            ->assertJsonPath('appointment.patient.first_name', 'Mateo');

        $walkInId = (string) $walkIn->json('appointment.id');

        // 2. Create a scheduled appointment
        $scheduled = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $clarissaId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-28T09:00:00Z',
                'scheduled_end' => '2026-12-28T09:45:00Z',
                'visit_type' => 'appointment',
                'notes' => 'Routine scaling & polishing',
            ]);

        $scheduled->assertCreated()
            ->assertJsonPath('appointment.status', 'scheduled')
            ->assertJsonPath('appointment.visit_type', 'appointment')
            ->assertJsonPath('appointment.patient.life_threatening_allergies', ['Penicillin', 'Latex']);

        $scheduledId = (string) $scheduled->json('appointment.id');

        // Invalid direct jump scheduled -> completed must fail with 422
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$scheduledId}/status", [
                'status' => 'completed',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        // Valid transition pipeline: scheduled -> checked_in -> in_chair -> completed
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$scheduledId}/status", [
                'status' => 'checked_in',
            ])
            ->assertOk()
            ->assertJsonPath('appointment.status', 'checked_in');

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$scheduledId}/status", [
                'status' => 'in_chair',
                'chair_label' => 'Chair 2',
            ])
            ->assertOk()
            ->assertJsonPath('appointment.status', 'in_chair')
            ->assertJsonPath('appointment.chair_label', 'Chair 2');

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$scheduledId}/status", [
                'status' => 'completed',
            ])
            ->assertOk()
            ->assertJsonPath('appointment.status', 'completed');

        // Terminal status cannot transition again
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$scheduledId}/status", [
                'status' => 'in_chair',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        // Filters: date, dentist_user_id, status, visit_type
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/appointments?date=2026-12-28&dentist_user_id={$owner->id}&status=completed")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $scheduledId);

        $walkInList = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/appointments?visit_type=walk_in&status=checked_in')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.walk_in_waiting_count', 2);

        $this->assertContains($walkInId, collect($walkInList->json('data'))->pluck('id')->all());

        // Verify append-only audit_logs captured creation & status transitions
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $scheduledId)
            ->pluck('action')
            ->all();

        $this->assertContains('appointment.created', $actions);
        $this->assertSame(3, count(array_filter($actions, static fn (string $a): bool => $a === 'appointment.status_changed')));
    }

    public function test_scheduling_conflict_validation_for_dentist_and_chair(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientIds = DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->orderBy('first_name')
            ->pluck('id')
            ->all();
        $clarissaId = (string) $patientIds[0];
        $mateoId = (string) $patientIds[1];

        // Book 09:00 - 10:00 with Dr. Santos in Chair 1
        $first = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $clarissaId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-29T09:00:00Z',
                'scheduled_end' => '2026-12-29T10:00:00Z',
            ]);
        $first->assertCreated();
        $firstId = (string) $first->json('appointment.id');

        // Overlapping dentist conflict (different chair)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $mateoId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => '2026-12-29T09:30:00Z',
                'scheduled_end' => '2026-12-29T10:30:00Z',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['dentist_user_id']);

        // Overlapping chair conflict (case-insensitive chair label, no dentist assigned)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $mateoId,
                'chair_label' => 'chair 1',
                'scheduled_start' => '2026-12-29T09:15:00Z',
                'scheduled_end' => '2026-12-29T09:45:00Z',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['chair_label']);

        // Back-to-back slot (10:00 - 10:45) with same dentist & chair is valid
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $mateoId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-29T10:00:00Z',
                'scheduled_end' => '2026-12-29T10:45:00Z',
            ])
            ->assertCreated();

        // Updating the first appointment without overlapping the second succeeds (no self-conflict)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$firstId}", [
                'scheduled_end' => '2026-12-29T09:50:00Z',
                'notes' => 'Trimmed to 50 mins',
            ])
            ->assertOk()
            ->assertJsonPath('appointment.notes', 'Trimmed to 50 mins');

        // Cancelling the first appointment frees 09:00 - 10:00 for a new booking
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$firstId}/status", [
                'status' => 'cancelled',
            ])
            ->assertOk();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $mateoId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-29T09:00:00Z',
                'scheduled_end' => '2026-12-29T10:00:00Z',
            ])
            ->assertCreated();
    }

    public function test_soft_delete_retains_ra9484_tombstone_and_frees_slot(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');

        $created = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-30T09:00:00Z',
                'scheduled_end' => '2026-12-30T09:30:00Z',
            ]);
        $created->assertCreated();
        $appointmentId = (string) $created->json('appointment.id');

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/appointments/{$appointmentId}")
            ->assertOk();

        // Tombstone remains in DB (never hard-deleted)
        $row = DB::connection('pgsql_migrations')
            ->table('appointments')
            ->where('id', $appointmentId)
            ->first();
        $this->assertNotNull($row);
        $this->assertNotNull($row->deleted_at);

        // Deleted appointment is hidden from standard show endpoint
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/appointments/{$appointmentId}")
            ->assertNotFound();

        // Audit log recorded deletion
        $auditExists = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $appointmentId)
            ->where('action', 'appointment.deleted')
            ->exists();
        $this->assertTrue($auditExists);

        // Slot is now free for re-booking
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-30T09:00:00Z',
                'scheduled_end' => '2026-12-30T09:30:00Z',
            ])
            ->assertCreated();
    }

    public function test_cross_tenant_patient_id_is_rejected_on_appointment_creation(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $brighttoothPatientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('first_name', 'Rafael')
            ->value('id');

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $brighttoothPatientId,
                'scheduled_start' => '2026-12-30T11:00:00Z',
                'scheduled_end' => '2026-12-30T11:30:00Z',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['patient_id']);
    }
}
