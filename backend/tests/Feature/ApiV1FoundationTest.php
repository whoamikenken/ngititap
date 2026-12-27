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
        $expectedClinics = [
            'smilecare' => [
                'plan_tier' => 'reverse_trial',
                'primary' => '#005454',
                'accent' => '#14B8A6',
                'font' => 'alata-instrument',
                'template' => 'family_general',
            ],
            'brighttooth' => [
                'plan_tier' => 'solo',
                'primary' => '#4338CA',
                'accent' => '#F59E0B',
                'font' => 'alata-instrument',
                'template' => 'orthodontics_implants',
            ],
            'lumina' => [
                'plan_tier' => 'clinic',
                'primary' => '#1E293B',
                'accent' => '#C2854C',
                'font' => 'alata-instrument',
                'template' => 'cosmetic_aesthetic',
            ],
            'littlesmiles' => [
                'plan_tier' => 'solo',
                'primary' => '#0F6E6E',
                'accent' => '#D97757',
                'font' => 'alata-instrument',
                'template' => 'pediatric_care',
            ],
        ];

        foreach ($expectedClinics as $slug => $expected) {
            $clinic = Clinic::query()->where('slug', $slug)->firstOrFail();

            $this->getJson("/api/v1/clinics/{$slug}/landing")
                ->assertOk()
                ->assertJsonPath('clinic.slug', $slug)
                ->assertJsonPath('clinic.plan_tier', $expected['plan_tier'])
                ->assertJsonPath('landing.theme_tokens.primary', $expected['primary'])
                ->assertJsonPath('landing.theme_tokens.accent', $expected['accent'])
                ->assertJsonPath('landing.theme_tokens.font', $expected['font'])
                ->assertJsonPath('landing.theme_tokens.template', $expected['template']);

            $this->assertTrue(Cache::has($clinic->landingCacheKey()));
        }
    }

    public function test_public_landing_sanitizes_missing_or_invalid_template_token_to_classic(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        // Unallowlisted template value falls back to 'classic'
        $migrator->table('clinic_landing_configs')
            ->where('clinic_id', $smilecare->id)
            ->update([
                'theme_tokens' => json_encode([
                    'primary' => '#005454',
                    'accent' => '#14B8A6',
                    'font' => 'alata-instrument',
                    'template' => 'injected_template',
                ]),
            ]);
        Cache::forget($smilecare->landingCacheKey());

        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.template', 'classic');

        // Legacy row with no template key falls back to 'classic'
        $migrator->table('clinic_landing_configs')
            ->where('clinic_id', $smilecare->id)
            ->update([
                'theme_tokens' => json_encode([
                    'primary' => '#005454',
                    'accent' => '#14B8A6',
                    'font' => 'inter',
                ]),
            ]);
        Cache::forget($smilecare->landingCacheKey());

        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.template', 'classic');
    }

    public function test_seeded_demo_clinics_have_owner_logins_and_isolated_sample_patients(): void
    {
        $lumina = Clinic::query()->where('slug', 'lumina')->firstOrFail();
        $this->assertSame('vat_registered', $lumina->tax_status);
        $this->assertSame('clinic', $lumina->plan_tier);
        $this->assertSame(2500, $lumina->patient_cap);

        $littlesmiles = Clinic::query()->where('slug', 'littlesmiles')->firstOrFail();
        $this->assertSame('non_vat', $littlesmiles->tax_status);
        $this->assertSame('solo', $littlesmiles->plan_tier);
        $this->assertSame(500, $littlesmiles->patient_cap);

        // Lumina owner login & isolated sample patients (including allergy record)
        $luminaLogin = $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@lumina.com',
            'password' => 'password',
        ])->assertOk()
            ->assertJsonPath('memberships.0.clinic_slug', 'lumina')
            ->assertJsonPath('memberships.0.role', 'owner');

        $luminaPatients = $this->withToken((string) $luminaLogin->json('token'))
            ->withHeader('X-Clinic-Slug', 'lumina')
            ->getJson('/api/v1/patients')
            ->assertOk()
            ->assertJsonCount(2, 'data');

        $luminaHasAllergy = collect($luminaPatients->json('data'))
            ->contains(static fn (array $patient): bool => count($patient['life_threatening_allergies'] ?? []) > 0);
        $this->assertTrue($luminaHasAllergy);

        // LittleSmiles owner login & isolated pediatric sample patients (with guardian_name & allergy)
        $this->app['auth']->forgetGuards();
        $littleLogin = $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@littlesmiles.com',
            'password' => 'password',
        ])->assertOk()
            ->assertJsonPath('memberships.0.clinic_slug', 'littlesmiles')
            ->assertJsonPath('memberships.0.role', 'owner');

        $littlePatients = $this->withToken((string) $littleLogin->json('token'))
            ->withHeader('X-Clinic-Slug', 'littlesmiles')
            ->getJson('/api/v1/patients')
            ->assertOk()
            ->assertJsonCount(2, 'data');

        $littleAllHaveGuardians = collect($littlePatients->json('data'))
            ->every(static fn (array $patient): bool => is_string($patient['guardian_name'] ?? null) && $patient['guardian_name'] !== '');
        $littleHasAllergy = collect($littlePatients->json('data'))
            ->contains(static fn (array $patient): bool => count($patient['life_threatening_allergies'] ?? []) > 0);
        $this->assertTrue($littleAllHaveGuardians);
        $this->assertTrue($littleHasAllergy);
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
            'email' => 'admin@smilecare.com',
            'password' => 'password',
        ]);

        $login->assertOk()
            ->assertJsonPath('user.email', 'admin@smilecare.com')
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
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        // Invalid CSS injection, unknown font, and unknown template in theme_tokens must fail validation (422)
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'theme_tokens' => [
                    'primary' => 'red; background: url(javascript:alert(1))',
                    'font' => 'comic-sans-ms',
                    'template' => 'raw_html_template',
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['theme_tokens.primary', 'theme_tokens.font', 'theme_tokens.template']);

        // Valid owner update succeeds and busts cache
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'hero_title' => 'Updated SmileCare Headline',
                'theme_tokens' => [
                    'primary' => '#0D9488',
                    'accent' => '#2DD4BF',
                    'font' => 'alata-instrument',
                    'template' => 'cosmetic_aesthetic',
                ],
            ])
            ->assertOk()
            ->assertJsonPath('landing.hero_title', 'Updated SmileCare Headline')
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'cosmetic_aesthetic');

        $this->assertFalse(Cache::has($smilecare->landingCacheKey()));

        // Fresh GET returns updated values
        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.hero_title', 'Updated SmileCare Headline')
            ->assertJsonPath('landing.theme_tokens.primary', '#0D9488')
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'cosmetic_aesthetic');

        // Partial template-only patch preserves existing primary, accent, and font tokens
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'theme_tokens' => [
                    'template' => 'pediatric_care',
                ],
            ])
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.primary', '#0D9488')
            ->assertJsonPath('landing.theme_tokens.accent', '#2DD4BF')
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'pediatric_care');

        $this->assertFalse(Cache::has($smilecare->landingCacheKey()));
    }
}
