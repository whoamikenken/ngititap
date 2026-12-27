<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\Patient;
use App\Models\PatientConsent;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class BackendPerformanceOptimizationTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE in_app_notifications, patient_care_packets, auth_verification_codes, odontogram_snapshots, hmo_claims, sterilization_logs, lab_cases, inventory_items, reminders, payments, invoice_items, invoices, appointments, odontogram_entries, clinical_notes, audit_logs, patient_consents, patient_files, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_pg_trgm_extension_and_gin_indexes_exist_and_uuid_search_short_circuits(): void
    {
        $ext = DB::connection('pgsql_migrations')->selectOne(
            "SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'"
        );
        $this->assertNotNull($ext, 'pg_trgm extension must be installed.');

        $indexes = DB::connection('pgsql_migrations')
            ->table('pg_indexes')
            ->where('schemaname', 'public')
            ->whereIn('indexname', [
                'patients_first_name_trgm_idx',
                'patients_last_name_trgm_idx',
                'patients_full_name_trgm_idx',
                'patients_phone_trgm_idx',
                'patients_email_trgm_idx',
                'invoices_invoice_number_trgm_idx',
                'inventory_items_name_trgm_idx',
                'inventory_items_sku_trgm_idx',
                'hmo_claims_hmo_provider_trgm_idx',
                'hmo_claims_loa_number_trgm_idx',
            ])
            ->pluck('indexname')
            ->all();

        $this->assertCount(10, $indexes);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('perf-test')->plainTextToken;

        $patient = app(TenantContext::class)->runInTransaction(
            $smilecare,
            static fn (): Patient => Patient::query()->firstOrFail()
        );

        // Exact UUID search (with and without leading #)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients?q='.$patient->id)
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $patient->id);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients?q='.urlencode('#'.$patient->id))
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $patient->id);
    }

    public function test_list_endpoints_support_per_page_and_page_pagination_metadata(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('perf-pagination')->plainTextToken;

        $endpoints = [
            '/api/v1/patients',
            '/api/v1/invoices',
            '/api/v1/consents',
            '/api/v1/inventory',
            '/api/v1/lab-cases',
            '/api/v1/hmo-claims',
            '/api/v1/sterilization-logs',
            '/api/v1/reminders',
        ];

        foreach ($endpoints as $endpoint) {
            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson($endpoint.'?per_page=1&page=1')
                ->assertOk()
                ->assertJsonPath('meta.pagination.current_page', 1)
                ->assertJsonPath('meta.pagination.per_page', 1)
                ->assertJsonStructure([
                    'data',
                    'meta' => [
                        'pagination' => ['current_page', 'per_page', 'total', 'last_page'],
                    ],
                ]);
        }

        // Verify per_page is capped at 100
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patients?per_page=999')
            ->assertOk()
            ->assertJsonPath('meta.pagination.per_page', 100);
    }

    public function test_dashboard_overview_and_dentists_use_tenant_prefixed_cache_and_invalidate_on_mutations(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('perf-cache')->plainTextToken;

        $this->assertFalse(Cache::has($smilecare->overviewCacheKey()));

        $initial = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk();

        $initialCount = (int) $initial->json('patients.active_count');
        $this->assertTrue(Cache::has($smilecare->overviewCacheKey()));

        // Mutate patients -> overview cache must be invalidated immediately
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patients', [
                'first_name' => 'Cache',
                'last_name' => 'BustTest',
                'birthdate' => '1992-05-12',
                'sex' => 'female',
                'phone' => '09171234567',
            ])
            ->assertCreated();

        $this->assertFalse(Cache::has($smilecare->overviewCacheKey()));

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/dashboard/overview')
            ->assertOk()
            ->assertJsonPath('patients.active_count', $initialCount + 1);

        // Dentists roster cache
        $this->assertFalse(Cache::has($smilecare->dentistsCacheKey()));

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/dentists')
            ->assertOk();

        $this->assertTrue(Cache::has($smilecare->dentistsCacheKey()));

        // Inviting a new dentist busts dentists cache
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Dr. Cache Test',
                'email' => 'cache.dentist@smilecare.com',
                'role' => 'associate_dentist',
            ])
            ->assertCreated();

        $this->assertFalse(Cache::has($smilecare->dentistsCacheKey()));
    }

    public function test_consent_signed_url_on_demand_and_skip_bulk_signing_with_rls_isolation(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $smilecareToken = $smilecareOwner->createToken('consent-perf')->plainTextToken;

        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();
        $brighttoothToken = $brighttoothOwner->createToken('bt-perf')->plainTextToken;

        $patient = app(TenantContext::class)->runInTransaction(
            $smilecare,
            static fn (): Patient => Patient::query()->firstOrFail()
        );

        // Record a chairside consent (sealed PDF S3 put runs via DB::afterCommit)
        $created = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patient->id}/consents", [
                'ra_10173_privacy_consent' => true,
                'consent_version' => 'ra10173-v1.0',
            ])
            ->assertCreated();

        $consentId = (string) $created->json('consent.id');
        $sealedFileId = (string) $created->json('consent.sealed_pdf_file_id');
        $this->assertNotEmpty($consentId);
        $this->assertNotEmpty($sealedFileId);

        // Sealed PDF object must exist on s3 disk after transaction commit
        Storage::disk('s3')->assertExists("clinics/{$smilecare->id}/patients/{$patient->id}/consents/{$consentId}.pdf");

        // List with include_signed_urls=0 skips S3 URL signing
        $listNoUrls = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents?include_signed_urls=0')
            ->assertOk();

        $matched = collect($listNoUrls->json('data'))->firstWhere('id', $consentId);
        $this->assertNotNull($matched);
        $this->assertSame($sealedFileId, $matched['sealed_pdf_file_id']);
        $this->assertNull($matched['sealed_pdf_url']);

        // On-demand signed URL endpoint mints a fresh URL for SmileCare staff
        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/consents/{$consentId}/signed-url")
            ->assertOk()
            ->assertJsonPath('consent_id', $consentId)
            ->assertJsonPath('sealed_pdf_file_id', $sealedFileId)
            ->assertJsonPath('ttl_seconds', 300);

        // Cross-tenant RLS isolation: BrightTooth owner gets 404 for SmileCare consentId
        $this->app['auth']->forgetGuards();
        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson("/api/v1/consents/{$consentId}/signed-url")
            ->assertNotFound();

        $this->assertSame(1, DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('action', 'patient_consent.signed_url_issued')
            ->where('auditable_type', PatientConsent::class)
            ->where('auditable_id', $consentId)
            ->count());
    }

    public function test_clinic_logo_streams_with_etag_and_304_not_modified(): void
    {
        Storage::fake('public');

        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('logo-perf')->plainTextToken;

        $file = UploadedFile::fake()->image('clinic-logo.png', 64, 64);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post('/api/v1/clinic/logo', ['logo' => $file], ['Accept' => 'application/json'])
            ->assertOk();

        $first = $this->get('/api/v1/clinics/smilecare/logo')
            ->assertOk()
            ->assertHeader('ETag');

        $etag = (string) $first->headers->get('ETag');
        $this->assertNotEmpty($etag);

        $this->withHeader('If-None-Match', $etag)
            ->get('/api/v1/clinics/smilecare/logo')
            ->assertStatus(304)
            ->assertHeader('ETag', $etag);
    }
}
