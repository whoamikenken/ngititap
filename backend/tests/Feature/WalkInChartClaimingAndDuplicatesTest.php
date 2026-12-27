<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\AuthVerificationCode;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\PatientClaimToken;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class WalkInChartClaimingAndDuplicatesTest extends TestCase
{
    private Clinic $smilecare;

    private Clinic $brighttooth;

    private User $owner;

    private User $patientUser;

    private string $smilecarePatientId;

    private string $brighttoothPatientId;

    protected function setUp(): void
    {
        parent::setUp();

        $migrator = DB::connection('pgsql_migrations');
        $migrator->statement(
            'TRUNCATE TABLE patient_claim_tokens, auth_verification_codes, patient_files, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();
        Storage::fake('s3');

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

    public function test_patient_claim_tokens_enforces_postgresql_rls_as_ngititap_app(): void
    {
        $tokenAId = (string) Str::uuid();
        $tokenBId = (string) Str::uuid();

        DB::connection('pgsql_migrations')->table('patient_claim_tokens')->insert([
            [
                'id' => $tokenAId,
                'clinic_id' => $this->smilecare->id,
                'patient_id' => $this->smilecarePatientId,
                'token_hash' => PatientClaimToken::hashToken('token-alpha-1234567890'),
                'expires_at' => now()->addDays(7),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $tokenBId,
                'clinic_id' => $this->brighttooth->id,
                'patient_id' => $this->brighttoothPatientId,
                'token_hash' => PatientClaimToken::hashToken('token-beta-1234567890'),
                'expires_at' => now()->addDays(7),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context set, ngititap_app sees 0 rows
        $this->assertSame(0, DB::table('patient_claim_tokens')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction($this->smilecare, function () use ($tokenAId, $tokenBId): void {
            $visibleIds = DB::table('patient_claim_tokens')->pluck('id')->all();
            $this->assertSame([$tokenAId], $visibleIds);

            $updated = DB::table('patient_claim_tokens')
                ->where('id', $tokenBId)
                ->update(['consumed_at' => now()]);
            $this->assertSame(0, $updated);
        });

        // Cross-tenant INSERT must fail RLS WITH CHECK
        $this->expectException(QueryException::class);

        $tenantContext->runInTransaction($this->smilecare, function (): void {
            DB::table('patient_claim_tokens')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->brighttooth->id,
                'patient_id' => $this->brighttoothPatientId,
                'token_hash' => PatientClaimToken::hashToken('cross-tenant-inject-1234'),
                'expires_at' => now()->addDays(7),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });
    }

    public function test_staff_duplicate_precheck_matches_phone_or_name_and_birthdate_within_clinic_only(): void
    {
        $ownerToken = $this->owner->createToken('test')->plainTextToken;

        // Create a walk-in patient in SmileCare
        $created = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Miguel',
                'last_name' => 'Dela Cruz',
                'birthdate' => '1991-08-19',
                'sex' => 'male',
                'phone' => '09175551234',
                'life_threatening_allergies' => ['Penicillin'],
            ])
            ->assertCreated();

        $walkInId = (string) $created->json('patient.id');

        // Match by local PH phone format (normalized to +639175551234)
        $byPhone = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients/duplicates?phone=09175551234');

        $byPhone->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $walkInId)
            ->assertJsonPath('data.0.match_reasons', ['phone']);

        // Match by case-insensitive name + birthdate
        $byNameDob = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients/duplicates?first_name=miguel&last_name=dela+cruz&birthdate=1991-08-19');

        $byNameDob->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $walkInId)
            ->assertJsonPath('data.0.match_reasons', ['name_and_birthdate']);

        // BrightTooth's patient phone must NEVER match in SmileCare
        $crossTenant = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients/duplicates?phone=+639185009988');
        $crossTenant->assertOk()->assertJsonCount(0, 'data');

        // Patient role cannot access duplicate check endpoint
        $this->app['auth']->forgetGuards();
        $this->withToken($this->patientUser->createToken('test')->plainTextToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients/duplicates?phone=09175551234')
            ->assertForbidden();
    }

    public function test_portal_invite_claim_token_links_walkin_chart_preserves_allergies_and_requires_ra_10173_consent(): void
    {
        $ownerToken = $this->owner->createToken('test')->plainTextToken;

        $createRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Bianca',
                'last_name' => 'Ramos',
                'birthdate' => '1994-03-11',
                'sex' => 'female',
                'phone' => '+639179990011',
                'life_threatening_allergies' => ['Penicillin'],
            ])
            ->assertCreated();

        $walkInId = (string) $createRes->json('patient.id');

        // Generate 7-day single-use portal invite
        $inviteRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$walkInId}/portal-invite");

        $inviteRes->assertCreated()
            ->assertJsonPath('invite.patient_id', $walkInId);

        $claimToken = (string) $inviteRes->json('invite.claim_token');
        $this->assertNotEmpty($claimToken);
        $this->assertStringContainsString("claim={$claimToken}", (string) $inviteRes->json('invite.invite_url'));

        // RA 10173 consent is STILL mandatory even when claiming via invite token
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Bianca',
                'last_name' => 'Ramos',
                'birthdate' => '1994-03-11',
                'sex' => 'female',
                'phone' => '+639179990011',
                'email' => 'bianca.ramos@example.ph',
                'password' => 'StrongPass123!',
                'ra_10173_privacy_consent' => false,
                'claim_token' => $claimToken,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['ra_10173_privacy_consent']);

        // Complete registration with valid claim_token + RA 10173 consent
        $registerRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Bianca',
                'last_name' => 'Ramos',
                'birthdate' => '1994-03-11',
                'sex' => 'female',
                'phone' => '+639179990011',
                'email' => 'bianca.ramos@example.ph',
                'password' => 'StrongPass123!',
                'life_threatening_allergies' => ['Latex'],
                'ra_10173_privacy_consent' => true,
                'claim_token' => $claimToken,
            ]);

        $registerRes->assertCreated()
            ->assertJsonPath('chart_claimed', true)
            ->assertJsonPath('patient.id', $walkInId);

        // Existing Penicillin allergy MUST be preserved alongside newly reported Latex
        $allergies = $registerRes->json('patient.life_threatening_allergies');
        $this->assertContains('Penicillin', $allergies);
        $this->assertContains('Latex', $allergies);
        $this->assertNotEmpty($registerRes->json('consent.sealed_pdf_file_id'));

        // Verify no duplicate patient row was created
        $matchingCount = DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('phone', '+639179990011')
            ->count();
        $this->assertSame(1, $matchingCount);

        // Verify audit logs recorded invite creation and chart claiming
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $walkInId)
            ->pluck('action')
            ->all();
        $this->assertContains('patient.portal_invite_created', $actions);
        $this->assertContains('patient.chart_claimed', $actions);

        // Token is single-use: reusing it fails with 422
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Another',
                'last_name' => 'Person',
                'birthdate' => '1990-01-01',
                'sex' => 'female',
                'phone' => '+639179990099',
                'email' => 'another@example.ph',
                'password' => 'StrongPass123!',
                'ra_10173_privacy_consent' => true,
                'claim_token' => $claimToken,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['claim_token']);

        // Already-linked chart cannot generate another invite
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$walkInId}/portal-invite")
            ->assertUnprocessable();
    }

    public function test_otp_verified_registration_automatically_claims_matching_walkin_by_phone_and_birthdate(): void
    {
        $createRes = $this->withToken($this->owner->createToken('test')->plainTextToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Carlo',
                'last_name' => 'Mendoza',
                'birthdate' => '1989-06-15',
                'sex' => 'male',
                'phone' => '+639187776655',
                'life_threatening_allergies' => ['Sulfa'],
            ])
            ->assertCreated();

        $walkInId = (string) $createRes->json('patient.id');

        // Seed a valid OTP verification code for +639187776655
        DB::connection('pgsql_migrations')->table('auth_verification_codes')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $this->smilecare->id,
            'purpose' => AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP,
            'identifier' => '+639187776655',
            'code_hash' => Hash::make('482910'),
            'expires_at' => now()->addMinutes(10),
            'attempts' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Register WITHOUT claim_token but WITH valid OTP matching phone + birthdate
        $registerRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Carlo',
                'last_name' => 'Mendoza',
                'birthdate' => '1989-06-15',
                'sex' => 'male',
                'phone' => '09187776655',
                'email' => 'carlo.mendoza@example.ph',
                'password' => 'StrongPass123!',
                'ra_10173_privacy_consent' => true,
                'otp_code' => '482910',
            ]);

        $registerRes->assertCreated()
            ->assertJsonPath('chart_claimed', true)
            ->assertJsonPath('patient.id', $walkInId)
            ->assertJsonPath('patient.life_threatening_allergies', ['Sulfa']);

        $auditMeta = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $walkInId)
            ->where('action', 'patient.chart_claimed')
            ->value('metadata_json');

        $decoded = json_decode((string) $auditMeta, true);
        $this->assertSame('otp_phone_birthdate', $decoded['claim_method'] ?? null);
        $this->assertTrue((bool) ($decoded['otp_verified'] ?? false));
    }

    public function test_partial_unique_index_prevents_duplicate_active_patient_per_user_in_clinic(): void
    {
        $this->expectException(QueryException::class);

        DB::connection('pgsql_migrations')->table('patients')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $this->smilecare->id,
            'user_id' => $this->patientUser->id,
            'first_name' => 'Duplicate',
            'last_name' => 'Chart',
            'birthdate' => '1992-01-01',
            'sex' => 'female',
            'phone' => '+639170001122',
            'life_threatening_allergies' => json_encode([]),
            'medical_history_json' => json_encode([]),
            'created_at' => now(),
            'updated_at' => now(),
        ]);
    }
}
