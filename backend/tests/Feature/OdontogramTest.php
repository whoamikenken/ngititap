<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\OdontogramEntry;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class OdontogramTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE odontogram_entries, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_odontogram_entries_are_strictly_isolated_by_postgresql_rls_as_ngititap_app(): void
    {
        // Confirm runtime connection uses non-superuser, NOBYPASSRLS role
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $smilecareOwner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'dr.reyes@brighttooth.test')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $smilecarePatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->where('first_name', 'Rafael')
            ->value('id');

        $smilecareEntryId = (string) Str::uuid();
        $brighttoothEntryId = (string) Str::uuid();

        $migrator->table('odontogram_entries')->insert([
            [
                'id' => $smilecareEntryId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'recorded_by_user_id' => $smilecareOwner->id,
                'tooth_fdi' => 16,
                'surface' => 'occlusal',
                'condition_code' => 'caries',
                'notes' => 'SmileCare finding',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothEntryId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'recorded_by_user_id' => $brighttoothOwner->id,
                'tooth_fdi' => 26,
                'surface' => 'mesial',
                'condition_code' => 'composite_filling',
                'notes' => 'BrightTooth finding',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context set, ngititap_app sees zero rows
        $this->assertSame(0, DB::table('odontogram_entries')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareEntryId, $brighttoothEntryId): void {
            // Raw query builder bypassing Eloquent Global Scopes is still isolated by PostgreSQL RLS
            $ids = DB::table('odontogram_entries')->pluck('id')->all();
            $this->assertSame([$smilecareEntryId], $ids);

            // Attempting to update or delete BrightTooth's odontogram entry affects 0 rows
            $this->assertSame(0, DB::table('odontogram_entries')
                ->where('id', $brighttoothEntryId)
                ->update(['notes' => 'Tampered']));

            $this->assertSame(0, DB::table('odontogram_entries')
                ->where('id', $brighttoothEntryId)
                ->delete());
        });

        // Attempting to INSERT a row for BrightTooth while inside SmileCare transaction fails RLS WITH CHECK
        $insertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId, $smilecareOwner): void {
                DB::table('odontogram_entries')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'recorded_by_user_id' => $smilecareOwner->id,
                    'tooth_fdi' => 11,
                    'surface' => 'buccal',
                    'condition_code' => 'caries',
                    'recorded_at' => now(),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $insertBlocked = true;
        }
        $this->assertTrue($insertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant odontogram insert.');

        // HTTP layer: SmileCare owner requesting BrightTooth patient's odontogram gets 404
        $token = $smilecareOwner->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$brighttoothPatientId}/odontogram")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$brighttoothPatientId}/odontogram", [
                'tooth_fdi' => 16,
                'surface' => 'occlusal',
                'condition_code' => 'caries',
            ])
            ->assertNotFound();
    }

    public function test_clinical_staff_can_record_read_and_soft_delete_odontogram_entries_with_audit_logs(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $ownerToken = $owner->createToken('test')->plainTextToken;

        // 1. Owner records an odontogram entry
        $create = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 16,
                'surface' => 'occlusal',
                'condition_code' => 'caries',
                'notes' => 'Deep occlusal pit caries',
            ]);

        $create->assertCreated()
            ->assertJsonPath('entry.tooth_fdi', 16)
            ->assertJsonPath('entry.surface', 'occlusal')
            ->assertJsonPath('entry.condition_code', 'caries')
            ->assertJsonPath('entry.notation.universal', '3')
            ->assertJsonPath('entry.notation.palmer', 'UR6')
            ->assertJsonPath('entry.notation.palmer_symbol', '6┘');

        $entryId = (string) $create->json('entry.id');

        // 2. Hygienist can also record clinical findings (e.g., sealant on primary tooth 55)
        $this->app['auth']->forgetGuards();
        $hygienist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_HYGIENIST, 'hygienist.odo@smilecare.test');
        $hygienistToken = $hygienist->createToken('test')->plainTextToken;

        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 55,
                'surface' => 'occlusal',
                'condition_code' => 'sealant',
            ])
            ->assertCreated()
            ->assertJsonPath('entry.notation.universal', 'A')
            ->assertJsonPath('entry.notation.palmer', 'URE');

        // 3. Associate dentist can read in Universal notation and soft-delete an entry
        $this->app['auth']->forgetGuards();
        $associate = $this->createClinicUser($smilecare, ClinicMembership::ROLE_ASSOCIATE_DENTIST, 'associate.odo@smilecare.test');
        $associateToken = $associate->createToken('test')->plainTextToken;

        $this->withToken($associateToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/odontogram?notation=universal")
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.display_notation', 'universal')
            ->assertJsonPath('meta.default_tooth_notation', 'fdi');

        // Soft-delete first entry
        $this->withToken($associateToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/odontogram/{$entryId}")
            ->assertOk();

        // Confirm RA 9484 soft-delete tombstone persists in DB
        $row = DB::connection('pgsql_migrations')
            ->table('odontogram_entries')
            ->where('id', $entryId)
            ->first();
        $this->assertNotNull($row);
        $this->assertNotNull($row->deleted_at);

        // Soft-deleted entry no longer returned by default GET
        $this->withToken($associateToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/odontogram")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        // Confirm append-only audit_logs recorded both create and archive actions
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_type', OdontogramEntry::class)
            ->where('auditable_id', $entryId)
            ->pluck('action')
            ->all();

        $this->assertEqualsCanonicalizing(
            ['odontogram.entry_recorded', 'odontogram.entry_archived'],
            $actions,
        );
    }

    public function test_rbac_strictly_blocks_receptionist_and_patient_on_clinical_mutations(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();

        // Register a patient account
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Miguel',
            'last_name' => 'Dela Cruz',
            'birthdate' => '1994-07-12',
            'sex' => 'male',
            'phone' => '09173334455',
            'email' => 'miguel.odo@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Seed an entry via owner so we can test DELETE RBAC too
        $this->app['auth']->forgetGuards();
        $ownerToken = $owner->createToken('test')->plainTextToken;
        $entryId = (string) $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 21,
                'surface' => 'mesial',
                'condition_code' => 'composite_filling',
            ])
            ->assertCreated()
            ->json('entry.id');

        // Receptionist CAN read odontogram, but MUST receive 403 on POST and DELETE
        $this->app['auth']->forgetGuards();
        $receptionist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_RECEPTIONIST, 'desk.odo@smilecare.test');
        $receptionistToken = $receptionist->createToken('test')->plainTextToken;

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/odontogram")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 11,
                'surface' => 'buccal',
                'condition_code' => 'caries',
            ])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/odontogram/{$entryId}")
            ->assertForbidden();

        // Patient MUST receive 403 on GET, POST, and DELETE
        $this->app['auth']->forgetGuards();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/odontogram")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 11,
                'surface' => 'occlusal',
                'condition_code' => 'caries',
            ])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/odontogram/{$entryId}")
            ->assertForbidden();
    }

    public function test_fdi_validation_rejects_invalid_tooth_codes_surfaces_and_conditions(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $token = $owner->createToken('test')->plainTextToken;

        // Invalid FDI gap / out-of-range numbers must fail with 422
        foreach ([10, 19, 20, 29, 49, 50, 56, 86, 99] as $invalidFdi) {
            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                    'tooth_fdi' => $invalidFdi,
                    'surface' => 'occlusal',
                    'condition_code' => 'caries',
                ])
                ->assertUnprocessable()
                ->assertJsonValidationErrors(['tooth_fdi']);
        }

        // Invalid surface
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 11,
                'surface' => 'palatal_invalid',
                'condition_code' => 'caries',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['surface']);

        // Invalid condition code
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 11,
                'surface' => 'occlusal',
                'condition_code' => 'unsupported_condition',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['condition_code']);

        // Valid boundary permanent (48) & primary (85) codes with whole surface succeed
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 48,
                'surface' => 'whole',
                'condition_code' => 'missing',
            ])
            ->assertCreated();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/odontogram", [
                'tooth_fdi' => 85,
                'surface' => 'distal',
                'condition_code' => 'crown',
            ])
            ->assertCreated();
    }

    private function createClinicUser(Clinic $clinic, string $role, string $email): User
    {
        $user = User::query()->create([
            'name' => ucfirst(str_replace('_', ' ', $role)),
            'email' => $email,
            'phone' => '+63917'.random_int(1000000, 9999999),
            'password' => Hash::make('Password123!'),
        ]);

        DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $clinic->id,
            'user_id' => $user->id,
            'role' => $role,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $user;
    }
}
