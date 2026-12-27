<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Middleware\EnsureIdempotency;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class IdempotencyMiddlewareTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE appointments, odontogram_entries, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_duplicate_walkin_patient_creation_replays_original_response_without_creating_duplicate(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $migrator = DB::connection('pgsql_migrations');
        $initialCount = $migrator->table('patients')->where('clinic_id', $smilecare->id)->count();

        $idempotencyKey = (string) Str::uuid();
        $payload = [
            'first_name' => 'Bianca',
            'last_name' => 'Umali',
            'birthdate' => '2000-03-02',
            'sex' => 'female',
            'phone' => '09171112233',
            'email' => 'bianca.umali@example.test',
            'life_threatening_allergies' => ['Penicillin'],
        ];

        $first = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $idempotencyKey)
            ->postJson('/api/v1/patients', $payload);

        $first->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED)
            ->assertJsonPath('patient.first_name', 'Bianca')
            ->assertJsonPath('patient.phone', '+639171112233');

        $createdPatientId = (string) $first->json('patient.id');
        $this->assertSame($initialCount + 1, $migrator->table('patients')->where('clinic_id', $smilecare->id)->count());

        // Replay exact same request (even with reordered JSON keys)
        $reorderedPayload = array_reverse($payload, true);
        $second = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $idempotencyKey)
            ->postJson('/api/v1/patients', $reorderedPayload);

        $second->assertCreated()
            ->assertHeader(EnsureIdempotency::HEADER_REPLAYED, 'true')
            ->assertJsonPath('patient.id', $createdPatientId)
            ->assertExactJson($first->json());

        // Ensure no second patient or duplicate audit log row was inserted
        $this->assertSame($initialCount + 1, $migrator->table('patients')->where('clinic_id', $smilecare->id)->count());
        $this->assertSame(
            1,
            $migrator->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('action', 'patient.created_walkin')
                ->where('auditable_id', $createdPatientId)
                ->count(),
        );
    }

    public function test_same_idempotency_key_with_different_payload_returns_409_conflict(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $migrator = DB::connection('pgsql_migrations');
        $initialCount = $migrator->table('patients')->where('clinic_id', $smilecare->id)->count();

        $idempotencyKey = (string) Str::uuid();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $idempotencyKey)
            ->postJson('/api/v1/patients', [
                'first_name' => 'Mateo',
                'last_name' => 'Reyes',
                'birthdate' => '1995-06-15',
                'sex' => 'male',
                'phone' => '09172223344',
            ])
            ->assertCreated();

        $conflict = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $idempotencyKey)
            ->postJson('/api/v1/patients', [
                'first_name' => 'DifferentName',
                'last_name' => 'Reyes',
                'birthdate' => '1995-06-15',
                'sex' => 'male',
                'phone' => '09172223344',
            ]);

        $conflict->assertConflict()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED);

        $this->assertSame($initialCount + 1, $migrator->table('patients')->where('clinic_id', $smilecare->id)->count());
    }

    public function test_idempotency_keys_are_strictly_isolated_between_clinics(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();

        // Also grant SmileCare owner a membership in BrightTooth to verify same-user cross-clinic isolation
        DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'user_id' => $smilecareOwner->id,
            'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $sharedKey = 'offline-sync-shared-key-001';
        $smilecareToken = $smilecareOwner->createToken('smilecare')->plainTextToken;
        $brighttoothToken = $brighttoothOwner->createToken('brighttooth')->plainTextToken;

        // 1. SmileCare creates a patient with $sharedKey
        $smilecareRes = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $sharedKey)
            ->postJson('/api/v1/patients', [
                'first_name' => 'SmileCareOnly',
                'last_name' => 'Patient',
                'birthdate' => '1990-01-10',
                'sex' => 'female',
                'phone' => '09173334455',
            ]);

        $smilecareRes->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED)
            ->assertJsonPath('patient.clinic_id', $smilecare->id);

        // 2. BrightTooth owner uses the EXACT SAME key with a different payload -> must NOT collide or leak SmileCare data
        $this->app['auth']->forgetGuards();
        $brighttoothRes = $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $sharedKey)
            ->postJson('/api/v1/patients', [
                'first_name' => 'BrightToothOnly',
                'last_name' => 'Patient',
                'birthdate' => '1992-05-20',
                'sex' => 'male',
                'phone' => '09174445566',
            ]);

        $brighttoothRes->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED)
            ->assertJsonPath('patient.clinic_id', $brighttooth->id)
            ->assertJsonPath('patient.first_name', 'BrightToothOnly');

        // 3. Same user (dr.santos) operating in BrightTooth with the EXACT SAME key -> still strictly scoped by clinic_id
        $this->app['auth']->forgetGuards();
        $crossClinicSameUser = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $sharedKey)
            ->postJson('/api/v1/patients', [
                'first_name' => 'CrossClinicUser',
                'last_name' => 'Patient',
                'birthdate' => '1994-07-07',
                'sex' => 'other',
                'phone' => '09175556677',
            ]);

        $crossClinicSameUser->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED)
            ->assertJsonPath('patient.clinic_id', $brighttooth->id)
            ->assertJsonPath('patient.first_name', 'CrossClinicUser');

        $this->assertNotSame($smilecareRes->json('patient.id'), $brighttoothRes->json('patient.id'));
        $this->assertNotSame($smilecareRes->json('patient.id'), $crossClinicSameUser->json('patient.id'));
    }

    public function test_duplicate_odontogram_entry_with_same_idempotency_key_does_not_duplicate(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $migrator = DB::connection('pgsql_migrations');
        $patientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $idempotencyKey = (string) Str::uuid();
        $payload = [
            'tooth_fdi' => 16,
            'surface' => 'occlusal',
            'condition_code' => 'caries',
            'notes' => 'Offline charted occlusal caries',
            'recorded_at' => '2026-12-27T08:30:00Z',
        ];

        $first = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $idempotencyKey)
            ->postJson("/api/v1/patients/{$patientId}/odontogram", $payload);

        $first->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED)
            ->assertJsonPath('entry.tooth_fdi', 16);

        $entryId = (string) $first->json('entry.id');

        $second = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $idempotencyKey)
            ->postJson("/api/v1/patients/{$patientId}/odontogram", $payload);

        $second->assertCreated()
            ->assertHeader(EnsureIdempotency::HEADER_REPLAYED, 'true')
            ->assertJsonPath('entry.id', $entryId)
            ->assertExactJson($first->json());

        $this->assertSame(
            1,
            $migrator->table('odontogram_entries')
                ->where('clinic_id', $smilecare->id)
                ->where('patient_id', $patientId)
                ->count(),
        );
    }

    public function test_appointment_creation_and_status_transition_idempotency(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $migrator = DB::connection('pgsql_migrations');
        $initialAppointmentCount = $migrator->table('appointments')->where('clinic_id', $smilecare->id)->count();
        $patientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $createKey = (string) Str::uuid();
        $createPayload = [
            'patient_id' => $patientId,
            'dentist_user_id' => $owner->id,
            'chair_label' => 'Chair 1',
            'scheduled_start' => '2026-12-29T09:00:00Z',
            'scheduled_end' => '2026-12-29T09:45:00Z',
            'visit_type' => 'appointment',
            'notes' => 'Prophylaxis',
        ];

        $firstCreate = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $createKey)
            ->postJson('/api/v1/appointments', $createPayload);

        $firstCreate->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED);

        $appointmentId = (string) $firstCreate->json('appointment.id');

        // Replaying the same appointment creation must replay 201 instead of failing with a 422 overlap conflict
        $secondCreate = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $createKey)
            ->postJson('/api/v1/appointments', $createPayload);

        $secondCreate->assertCreated()
            ->assertHeader(EnsureIdempotency::HEADER_REPLAYED, 'true')
            ->assertJsonPath('appointment.id', $appointmentId);

        $this->assertSame($initialAppointmentCount + 1, $migrator->table('appointments')->where('clinic_id', $smilecare->id)->count());

        // Now test PATCH /api/v1/appointments/{id}/status idempotency
        $statusKey = (string) Str::uuid();
        $statusPayload = [
            'status' => 'checked_in',
            'chair_label' => 'Chair 1',
        ];

        $firstTransition = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $statusKey)
            ->patchJson("/api/v1/appointments/{$appointmentId}/status", $statusPayload);

        $firstTransition->assertOk()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED)
            ->assertJsonPath('appointment.status', 'checked_in');

        // Replaying checked_in -> checked_in with the same idempotency key must replay 200 instead of 422 invalid transition
        $secondTransition = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $statusKey)
            ->patchJson("/api/v1/appointments/{$appointmentId}/status", $statusPayload);

        $secondTransition->assertOk()
            ->assertHeader(EnsureIdempotency::HEADER_REPLAYED, 'true')
            ->assertJsonPath('appointment.status', 'checked_in')
            ->assertExactJson($firstTransition->json());

        // Different payload on same status key must return 409 Conflict
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, $statusKey)
            ->patchJson("/api/v1/appointments/{$appointmentId}/status", [
                'status' => 'in_chair',
            ])
            ->assertConflict();
    }

    public function test_missing_idempotency_key_passes_through_and_invalid_key_is_rejected(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        // Backwards compatible: no X-Idempotency-Key header passes through normally
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'NoKey',
                'last_name' => 'Patient',
                'birthdate' => '1991-08-12',
                'sex' => 'female',
                'phone' => '09176667788',
            ])
            ->assertCreated()
            ->assertHeaderMissing(EnsureIdempotency::HEADER_REPLAYED);

        // Overlong key (>128 chars) is rejected with 400
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, str_repeat('a', 129))
            ->postJson('/api/v1/patients', [
                'first_name' => 'TooLong',
                'last_name' => 'Key',
                'birthdate' => '1991-08-12',
                'sex' => 'female',
                'phone' => '09176667789',
            ])
            ->assertBadRequest();

        // Key with whitespace / non-ASCII is rejected with 400
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader(EnsureIdempotency::HEADER_KEY, 'invalid key with spaces')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Invalid',
                'last_name' => 'Key',
                'birthdate' => '1991-08-12',
                'sex' => 'female',
                'phone' => '09176667790',
            ])
            ->assertBadRequest();
    }
}
