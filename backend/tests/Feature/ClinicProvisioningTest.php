<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Services\ClinicProvisioningService;
use App\Tenancy\TenantContext;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Tests\TestCase;

class ClinicProvisioningTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();
    }

    public function test_artisan_command_provisions_clinic_landing_owner_and_membership_atomically(): void
    {
        $this->artisan('clinic:provision', [
            'slug' => 'makati-smiles',
            'name' => 'Makati Smiles Dental Clinic',
            '--owner-email' => 'dr.lim@makatismiles.test',
            '--owner-password' => 'SecurePass123!',
            '--owner-name' => 'Dr. Andrea Lim, DMD',
            '--owner-phone' => '09171234567',
            '--tax-status' => 'vat_registered',
            '--notation' => 'fdi',
            '--plan-tier' => 'solo',
        ])->assertSuccessful();

        $clinic = Clinic::query()->where('slug', 'makati-smiles')->firstOrFail();
        $this->assertSame('Makati Smiles Dental Clinic', $clinic->name);
        $this->assertSame('vat_registered', $clinic->tax_status);
        $this->assertSame('solo', $clinic->plan_tier);
        $this->assertSame(500, $clinic->patient_cap);

        $owner = User::query()->where('email', 'dr.lim@makatismiles.test')->firstOrFail();
        $this->assertSame('+639171234567', $owner->phone);

        // Verify RLS-protected rows exist in the clinic's tenant context
        $migrator = DB::connection('pgsql_migrations');
        $this->assertTrue(
            $migrator->table('clinic_memberships')
                ->where('clinic_id', $clinic->id)
                ->where('user_id', $owner->id)
                ->where('role', ClinicMembership::ROLE_OWNER)
                ->where('is_active', true)
                ->exists()
        );
        $this->assertTrue(
            $migrator->table('clinic_landing_configs')
                ->where('clinic_id', $clinic->id)
                ->where('hero_title', 'Makati Smiles Dental Clinic')
                ->exists()
        );
        $this->assertTrue(
            $migrator->table('audit_logs')
                ->where('clinic_id', $clinic->id)
                ->where('action', 'clinic.provisioned')
                ->where('auditable_id', $clinic->id)
                ->exists()
        );

        // Public landing endpoint activates immediately for the provisioned slug with default Stitch tokens
        $this->getJson('/api/v1/clinics/makati-smiles/landing')
            ->assertOk()
            ->assertJsonPath('clinic.slug', 'makati-smiles')
            ->assertJsonPath('clinic.name', 'Makati Smiles Dental Clinic')
            ->assertJsonPath('landing.hero_title', 'Makati Smiles Dental Clinic')
            ->assertJsonPath('landing.theme_tokens.primary', '#005454')
            ->assertJsonPath('landing.theme_tokens.accent', '#14B8A6')
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'family_general');

        // Provisioned owner can authenticate immediately and receives the owner membership
        $this->postJson('/api/v1/auth/login', [
            'email' => 'dr.lim@makatismiles.test',
            'password' => 'SecurePass123!',
        ])
            ->assertOk()
            ->assertJsonPath('memberships.0.clinic_slug', 'makati-smiles')
            ->assertJsonPath('memberships.0.role', 'owner');
    }

    public function test_provisioning_rejects_reserved_subdomains_and_invalid_dns_labels(): void
    {
        foreach (TenantContext::RESERVED_SUBDOMAINS as $reserved) {
            $this->artisan('clinic:provision', [
                'slug' => $reserved,
                'name' => 'Reserved Clinic',
                '--owner-email' => "owner.{$reserved}@example.test",
                '--owner-password' => 'SecurePass123!',
                '--owner-name' => 'Dr. Test',
            ])->assertFailed();
        }

        // RFC 1035 max length is 63 chars: 64 chars must fail
        $tooLongSlug = str_repeat('a', 64);
        $this->artisan('clinic:provision', [
            'slug' => $tooLongSlug,
            'name' => 'Too Long Slug Clinic',
            '--owner-email' => 'long@example.test',
            '--owner-password' => 'SecurePass123!',
            '--owner-name' => 'Dr. Long',
        ])->assertFailed();

        // Invalid DNS characters / leading & trailing hyphens must fail
        foreach (['-leading', 'trailing-', 'bad_underscore', 'bad.dot', 'has space'] as $invalidSlug) {
            $this->artisan('clinic:provision', [
                'slug' => $invalidSlug,
                'name' => 'Invalid Clinic',
                '--owner-email' => 'invalid@example.test',
                '--owner-password' => 'SecurePass123!',
                '--owner-name' => 'Dr. Invalid',
            ])->assertFailed();
        }

        $this->assertSame(0, Clinic::query()->count());
        $this->assertSame(0, User::query()->count());

        // Exactly 63 characters is valid per RFC 1035
        $maxValidSlug = str_repeat('b', 63);
        $this->artisan('clinic:provision', [
            'slug' => $maxValidSlug,
            'name' => 'Max Valid DNS Label Clinic',
            '--owner-email' => 'max63@example.test',
            '--owner-password' => 'SecurePass123!',
            '--owner-name' => 'Dr. Max',
        ])->assertSuccessful();

        $this->assertTrue(Clinic::query()->where('slug', $maxValidSlug)->exists());
    }

    public function test_provisioning_rejects_duplicate_slug(): void
    {
        /** @var ClinicProvisioningService $service */
        $service = app(ClinicProvisioningService::class);

        $service->provision([
            'slug' => 'cebu-dental',
            'name' => 'Cebu Dental Care',
            'owner_email' => 'dr.cruz@cebudental.test',
            'owner_password' => 'SecurePass123!',
            'owner_name' => 'Dr. Cruz',
        ]);

        try {
            $service->provision([
                'slug' => 'cebu-dental',
                'name' => 'Duplicate Cebu Dental',
                'owner_email' => 'other@cebudental.test',
                'owner_password' => 'SecurePass123!',
                'owner_name' => 'Dr. Other',
            ]);
            $this->fail('Expected ValidationException for duplicate clinic slug.');
        } catch (ValidationException $e) {
            $this->assertArrayHasKey('slug', $e->errors());
        }

        $this->assertSame(1, Clinic::query()->where('slug', 'cebu-dental')->count());
        $this->assertFalse(User::query()->where('email', 'other@cebudental.test')->exists());
    }

    public function test_provisioning_reuses_existing_owner_user_for_second_clinic_branch(): void
    {
        /** @var ClinicProvisioningService $service */
        $service = app(ClinicProvisioningService::class);

        $first = $service->provision([
            'slug' => 'bgc-dental',
            'name' => 'BGC Dental Branch',
            'owner_email' => 'dr.owner@multibranch.test',
            'owner_password' => 'SecurePass123!',
            'owner_name' => 'Dr. Multi Branch',
        ]);

        $second = $service->provision([
            'slug' => 'ortigas-dental',
            'name' => 'Ortigas Dental Branch',
            'owner_email' => 'dr.owner@multibranch.test',
            'owner_name' => 'Dr. Multi Branch',
        ]);

        $this->assertTrue($first['owner_created']);
        $this->assertFalse($second['owner_created']);
        $this->assertSame($first['owner']->id, $second['owner']->id);
        $this->assertSame(1, User::query()->where('email', 'dr.owner@multibranch.test')->count());

        $memberships = $first['owner']->activeClinicMemberships();
        $this->assertCount(2, $memberships);
        $this->assertEqualsCanonicalizing(
            ['bgc-dental', 'ortigas-dental'],
            array_column($memberships, 'clinic_slug'),
        );
    }

    public function test_tenant_context_resolves_ngititap_live_subdomains_and_ignores_reserved_hosts(): void
    {
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $clinicRequest = Request::create('https://smilecare.ngititap.live/api/v1/patients');
        $this->assertSame('smilecare', $tenantContext->resolveSlugFromRequest($clinicRequest));

        $apexRequest = Request::create('https://ngititap.live/api/v1/patients');
        $this->assertNull($tenantContext->resolveSlugFromRequest($apexRequest));

        foreach (['www', 'api', 'staging', 'billing', 'status'] as $reserved) {
            $reservedRequest = Request::create("https://{$reserved}.ngititap.live/api/v1/patients");
            $this->assertNull($tenantContext->resolveSlugFromRequest($reservedRequest));
        }
    }

    public function test_trusted_proxies_and_cloudflare_headers_preserve_https_and_real_client_ip(): void
    {
        /** @var ClinicProvisioningService $service */
        $service = app(ClinicProvisioningService::class);

        $provisioned = $service->provision([
            'slug' => 'davao-dental',
            'name' => 'Davao Dental Studio',
            'owner_email' => 'dr.davao@example.test',
            'owner_password' => 'SecurePass123!',
            'owner_name' => 'Dr. Davao',
        ]);

        $response = $this->withHeaders([
            'Host' => 'davao-dental.ngititap.live',
            'X-Forwarded-Proto' => 'https',
            'X-Forwarded-For' => '203.177.10.25, 172.70.1.10',
            'CF-Connecting-IP' => '203.177.10.25',
        ])->postJson('/api/v1/clinics/davao-dental/patients/register', [
            'first_name' => 'Elena',
            'last_name' => 'Ramos',
            'birthdate' => '1993-04-15',
            'sex' => 'female',
            'phone' => '09178889999',
            'email' => 'elena.ramos@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);

        $response->assertCreated();
        $patientId = (string) $response->json('patient.id');

        $migrator = DB::connection('pgsql_migrations');

        $consent = $migrator->table('patient_consents')
            ->where('clinic_id', $provisioned['clinic']->id)
            ->where('patient_id', $patientId)
            ->first();

        $this->assertNotNull($consent);
        $this->assertSame('203.177.10.25', $consent->ip_address);

        $audit = $migrator->table('audit_logs')
            ->where('clinic_id', $provisioned['clinic']->id)
            ->where('auditable_id', $patientId)
            ->where('action', 'patient.registered')
            ->first();

        $this->assertNotNull($audit);
        $this->assertSame('203.177.10.25', $audit->ip_address);
    }

    public function test_provisioning_uses_default_admin_email_and_password_when_omitted(): void
    {
        $this->artisan('clinic:provision', [
            'slug' => 'fresh-smiles',
            'name' => 'Fresh Smiles Dental',
        ])->assertSuccessful();

        $owner = User::query()->where('email', 'admin@fresh-smiles.com')->firstOrFail();
        $this->assertSame('Fresh Smiles Dental Admin', $owner->name);

        $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@fresh-smiles.com',
            'password' => 'password',
        ])
            ->assertOk()
            ->assertJsonPath('memberships.0.clinic_slug', 'fresh-smiles')
            ->assertJsonPath('memberships.0.role', 'owner');
    }

    public function test_provisioning_supports_template_option_and_rejects_invalid_templates(): void
    {
        $this->artisan('clinic:provision', [
            'slug' => 'alabang-kids',
            'name' => 'Alabang Kids Dental',
            '--template' => 'pediatric_care',
        ])->assertSuccessful();

        $this->getJson('/api/v1/clinics/alabang-kids/landing')
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.primary', '#005454')
            ->assertJsonPath('landing.theme_tokens.accent', '#14B8A6')
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'pediatric_care');

        // Invalid template option via CLI fails without creating a clinic
        $this->artisan('clinic:provision', [
            'slug' => 'invalid-tpl-clinic',
            'name' => 'Invalid Template Clinic',
            '--template' => 'custom_raw_html',
        ])->assertFailed();

        $this->assertFalse(Clinic::query()->where('slug', 'invalid-tpl-clinic')->exists());

        // Service-level validation rejects unallowlisted template
        /** @var ClinicProvisioningService $service */
        $service = app(ClinicProvisioningService::class);

        try {
            $service->provision([
                'slug' => 'service-invalid-tpl',
                'name' => 'Service Invalid Template Clinic',
                'owner_email' => 'admin@service-invalid-tpl.com',
                'template' => 'unknown_layout',
            ]);
            $this->fail('Expected ValidationException for invalid clinic template.');
        } catch (ValidationException $e) {
            $this->assertArrayHasKey('template', $e->errors());
        }

        $this->assertFalse(Clinic::query()->where('slug', 'service-invalid-tpl')->exists());
    }
}
