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

class ApiV1FoundationTest extends TestCase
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

    public function test_public_landing_returns_isolated_clinic_config_and_caches_per_clinic(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $resA = $this->getJson('/api/v1/clinics/smilecare/landing');
        $resA->assertOk()
            ->assertJsonPath('clinic.slug', 'smilecare')
            ->assertJsonPath('landing.theme_tokens.primary', '#0F766E');

        $resB = $this->getJson('/api/v1/clinics/brighttooth/landing');
        $resB->assertOk()
            ->assertJsonPath('clinic.slug', 'brighttooth')
            ->assertJsonPath('landing.theme_tokens.primary', '#4338CA');

        $this->assertTrue(Cache::has($smilecare->landingCacheKey()));
        $this->assertTrue(Cache::has($brighttooth->landingCacheKey()));
    }

    public function test_patient_registration_requires_ra_10173_privacy_consent(): void
    {
        $response = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Juan',
            'last_name' => 'Dela Cruz',
            'birthdate' => '1994-06-12',
            'sex' => 'male',
            'phone' => '09171234568',
            'email' => 'juan@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => false,
        ]);

        $response->assertUnprocessable()
            ->assertJsonValidationErrors(['ra_10173_privacy_consent']);
    }

    public function test_patient_registration_creates_full_transactional_record_set(): void
    {
        $response = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Maria',
            'last_name' => 'Clara',
            'birthdate' => '1996-03-21',
            'sex' => 'female',
            'phone' => '09175551234',
            'email' => 'maria.clara@example.test',
            'password' => 'SecurePass123!',
            'guardian_name' => null,
            'life_threatening_allergies' => ['Penicillin', 'Latex'],
            'ra_10173_privacy_consent' => true,
        ]);

        $response->assertCreated()
            ->assertJsonPath('clinic.slug', 'smilecare')
            ->assertJsonPath('membership.role', 'patient')
            ->assertJsonPath('patient.phone', '+639175551234')
            ->assertJsonPath('patient.life_threatening_allergies', ['Penicillin', 'Latex'])
            ->assertJsonStructure(['token', 'user', 'clinic', 'membership', 'patient', 'consent']);

        $patientId = $response->json('patient.id');
        $clinicId = $response->json('clinic.id');

        $migrator = DB::connection('pgsql_migrations');

        $this->assertTrue($migrator->table('patients')->where('id', $patientId)->where('clinic_id', $clinicId)->exists());
        $this->assertTrue($migrator->table('patient_consents')->where('patient_id', $patientId)->where('clinic_id', $clinicId)->exists());
        $this->assertTrue($migrator->table('audit_logs')->where('auditable_id', $patientId)->where('action', 'patient.registered')->exists());
    }

    public function test_login_returns_memberships_and_logout_revokes_token(): void
    {
        $login = $this->postJson('/api/v1/auth/login', [
            'email' => 'dr.santos@smilecare.test',
            'password' => 'Password123!',
        ]);

        $login->assertOk()
            ->assertJsonPath('user.email', 'dr.santos@smilecare.test')
            ->assertJsonPath('memberships.0.clinic_slug', 'smilecare')
            ->assertJsonPath('memberships.0.role', 'owner');

        $token = $login->json('token');

        $this->withToken($token)
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        $this->assertSame(0, DB::table('personal_access_tokens')->count());
    }

    public function test_only_owner_can_update_landing_config_and_cache_is_busted(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Warm landing cache
        $this->getJson('/api/v1/clinics/smilecare/landing')->assertOk();
        $this->assertTrue(Cache::has($smilecare->landingCacheKey()));

        // Create a receptionist in smilecare and verify 403 Forbidden
        $receptionist = User::query()->create([
            'name' => 'Front Desk',
            'email' => 'desk@smilecare.test',
            'phone' => '+639170001111',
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
            ->patchJson('/api/v1/clinic/landing-config', [
                'hero_title' => 'Unauthorized Title',
            ])
            ->assertForbidden();

        // Reset cached Sanctum guard user between different bearer tokens in the same test process
        $this->app['auth']->forgetGuards();

        // Owner token
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        // Invalid CSS injection in theme_tokens must fail validation (422)
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'theme_tokens' => [
                    'primary' => 'red; background: url(javascript:alert(1))',
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['theme_tokens.primary']);

        // Valid owner update succeeds and busts cache
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'hero_title' => 'Updated SmileCare Headline',
                'theme_tokens' => [
                    'primary' => '#0D9488',
                    'accent' => '#2DD4BF',
                    'font' => 'inter',
                ],
            ])
            ->assertOk()
            ->assertJsonPath('landing.hero_title', 'Updated SmileCare Headline');

        $this->assertFalse(Cache::has($smilecare->landingCacheKey()));

        // Fresh GET returns updated values
        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.hero_title', 'Updated SmileCare Headline')
            ->assertJsonPath('landing.theme_tokens.primary', '#0D9488');
    }
}
