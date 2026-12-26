<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class PatientDirectoryTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_staff_directory_is_strictly_isolated_by_clinic_rls(): void
    {
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $response = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients');

        $response->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.active_count', 2)
            ->assertJsonPath('meta.plan_tier', 'reverse_trial');

        // BrightTooth's patient ("Rafael Aquino") must NOT appear in SmileCare's list
        $names = collect($response->json('data'))->pluck('first_name')->all();
        $this->assertContains('Clarissa', $names);
        $this->assertNotContains('Rafael', $names);

        // Attempting to view BrightTooth's patient UUID directly from SmileCare context returns 404 (RLS)
        $brighttoothPatientId = DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('first_name', 'Rafael')
            ->value('id');

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$brighttoothPatientId}")
            ->assertNotFound();
    }

    public function test_staff_can_create_walkin_update_soft_delete_and_restore_patient(): void
    {
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        // 1. Create walk-in patient
        $create = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Liza',
                'last_name' => 'Soberano',
                'birthdate' => '1998-01-04',
                'sex' => 'female',
                'phone' => '09178889900',
                'email' => 'liza@example.test',
                'life_threatening_allergies' => ['Amoxicillin'],
            ]);

        $create->assertCreated()
            ->assertJsonPath('patient.phone', '+639178889900')
            ->assertJsonPath('patient.is_walk_in', true)
            ->assertJsonPath('patient.life_threatening_allergies', ['Amoxicillin']);

        $patientId = (string) $create->json('patient.id');

        // 2. Update patient allergies & guardian
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$patientId}", [
                'life_threatening_allergies' => ['Amoxicillin', 'Latex'],
            ])
            ->assertOk()
            ->assertJsonPath('patient.life_threatening_allergies', ['Amoxicillin', 'Latex']);

        // 3. Soft-delete (archive) patient — RA 9484 tombstone must remain in DB
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}")
            ->assertOk();

        $archivedRow = DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('id', $patientId)
            ->first();
        $this->assertNotNull($archivedRow);
        $this->assertNotNull($archivedRow->deleted_at);

        // 4. Restore archived patient
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/restore")
            ->assertOk()
            ->assertJsonPath('patient.deleted_at', null);

        // Verify append-only audit trail recorded all 4 actions
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $patientId)
            ->pluck('action')
            ->all();

        $this->assertEqualsCanonicalizing(
            ['patient.created_walkin', 'patient.updated', 'patient.archived', 'patient.restored'],
            $actions,
        );
    }

    public function test_rbac_blocks_patient_from_directory_and_receptionist_from_archiving(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Register a real patient via public endpoint
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Paolo',
            'last_name' => 'Paciente',
            'birthdate' => '1993-02-10',
            'sex' => 'male',
            'phone' => '09174445566',
            'email' => 'paolo.patient@example.test',
            'password' => 'SecurePass123!',
            'life_threatening_allergies' => ['Sulfa drugs'],
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Patient CANNOT access staff directory
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients')
            ->assertForbidden();

        // Patient CAN view their own chart via /api/v1/patient/me
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me')
            ->assertOk()
            ->assertJsonPath('patient.id', $patientId)
            ->assertJsonPath('patient.life_threatening_allergies', ['Sulfa drugs']);

        // Receptionist CAN list & create, but CANNOT archive (DELETE)
        $this->app['auth']->forgetGuards();
        $receptionist = User::query()->create([
            'name' => 'Front Desk',
            'email' => 'desk.patients@smilecare.test',
            'phone' => '+639170002222',
            'password' => Hash::make('Password123!'),
        ]);
        DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'user_id' => $receptionist->id,
            'role' => ClinicMembership::ROLE_RECEPTIONIST,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $deskToken = $receptionist->createToken('test')->plainTextToken;

        $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients')
            ->assertOk();

        $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}")
            ->assertForbidden();
    }

    public function test_free_capped_plan_enforces_patient_cap(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Set smilecare to free_capped with cap = 2 (already has 2 seeded patients)
        DB::connection('pgsql_migrations')
            ->table('clinics')
            ->where('id', $smilecare->id)
            ->update([
                'plan_tier' => 'free_capped',
                'patient_cap' => 2,
            ]);

        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Over',
                'last_name' => 'Cap',
                'birthdate' => '1990-01-01',
                'sex' => 'male',
                'phone' => '09179990001',
            ])
            ->assertUnprocessable();
    }
}
