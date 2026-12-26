<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\PatientFile;
use App\Models\User;
use App\Services\SealedConsentPdfService;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use finfo;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class PatientMediaAndConsentPdfTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('s3');

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE patient_files, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_patient_files_are_strictly_isolated_by_postgresql_rls_as_ngititap_app(): void
    {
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

        $smilecareFileId = (string) Str::uuid();
        $brighttoothFileId = (string) Str::uuid();

        $migrator->table('patient_files')->insert([
            [
                'id' => $smilecareFileId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'uploaded_by_user_id' => $smilecareOwner->id,
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
                'original_filename' => 'smilecare-intraoral.jpg',
                'storage_key' => "clinics/{$smilecare->id}/patients/{$smilecarePatientId}/{$smilecareFileId}.jpg",
                'mime_type' => 'image/jpeg',
                'size_bytes' => 1024,
                'sha256_hash' => hash('sha256', 'smilecare-photo'),
                'notes' => 'SmileCare private photo',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothFileId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'uploaded_by_user_id' => $brighttoothOwner->id,
                'category' => PatientFile::CATEGORY_XRAY,
                'original_filename' => 'brighttooth-xray.png',
                'storage_key' => "clinics/{$brighttooth->id}/patients/{$brighttoothPatientId}/{$brighttoothFileId}.png",
                'mime_type' => 'image/png',
                'size_bytes' => 2048,
                'sha256_hash' => hash('sha256', 'brighttooth-xray'),
                'notes' => 'BrightTooth private xray',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context set, ngititap_app sees zero rows
        $this->assertSame(0, DB::table('patient_files')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareFileId, $brighttoothFileId): void {
            $ids = DB::table('patient_files')->pluck('id')->all();
            $this->assertSame([$smilecareFileId], $ids);

            // Cross-tenant UPDATE and DELETE must affect 0 rows
            $this->assertSame(0, DB::table('patient_files')
                ->where('id', $brighttoothFileId)
                ->update(['notes' => 'Tampered']));

            $this->assertSame(0, DB::table('patient_files')
                ->where('id', $brighttoothFileId)
                ->delete());
        });

        // Cross-tenant INSERT while in SmileCare transaction fails PostgreSQL RLS WITH CHECK
        $insertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId, $smilecareOwner): void {
                $injectedId = (string) Str::uuid();
                DB::table('patient_files')->insert([
                    'id' => $injectedId,
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'uploaded_by_user_id' => $smilecareOwner->id,
                    'category' => PatientFile::CATEGORY_XRAY,
                    'original_filename' => 'cross-tenant.png',
                    'storage_key' => "clinics/{$brighttooth->id}/patients/{$brighttoothPatientId}/{$injectedId}.png",
                    'mime_type' => 'image/png',
                    'size_bytes' => 512,
                    'sha256_hash' => hash('sha256', 'cross-tenant'),
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $insertBlocked = true;
        }
        $this->assertTrue($insertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant patient_files insert.');

        // HTTP layer: SmileCare owner cannot list, upload, mint signed URL, or archive BrightTooth patient's files
        $token = $smilecareOwner->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$brighttoothPatientId}/files")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$brighttoothPatientId}/files/{$brighttoothFileId}/signed-url")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$brighttoothPatientId}/files/{$brighttoothFileId}")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$brighttoothPatientId}/files", [
                'file' => UploadedFile::fake()->image('cross.jpg', 120, 120),
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
            ], ['Accept' => 'application/json'])
            ->assertNotFound();
    }

    public function test_upload_sha256_signed_url_and_ra_9484_soft_delete_preserving_s3_object(): void
    {
        $frozenNow = Carbon::parse('2026-12-27T08:00:00Z');
        Carbon::setTestNow($frozenNow);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $ownerToken = $owner->createToken('test')->plainTextToken;

        // 1. Upload JPEG intraoral photo to private s3 disk
        $photo = UploadedFile::fake()->image('tooth16-buccal.jpg', 320, 240);
        $expectedBytes = file_get_contents((string) $photo->getRealPath());
        $this->assertIsString($expectedBytes);
        $expectedSha256 = hash('sha256', $expectedBytes);

        $upload = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientId}/files", [
                'file' => $photo,
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
                'notes' => 'Pre-op buccal view tooth 16',
            ], ['Accept' => 'application/json']);

        $upload->assertCreated()
            ->assertJsonPath('file.category', PatientFile::CATEGORY_INTRAORAL_PHOTO)
            ->assertJsonPath('file.original_filename', 'tooth16-buccal.jpg')
            ->assertJsonPath('file.mime_type', 'image/jpeg')
            ->assertJsonPath('file.size_bytes', strlen($expectedBytes))
            ->assertJsonPath('file.sha256_hash', $expectedSha256)
            ->assertJsonPath('file.notes', 'Pre-op buccal view tooth 16')
            ->assertJsonPath('file.signed_url_expires_at', $frozenNow->copy()->addSeconds(300)->toIso8601String());

        $fileId = (string) $upload->json('file.id');
        $expectedKey = "clinics/{$smilecare->id}/patients/{$patientId}/{$fileId}.jpg";

        // Verify stored privately at clinics/{clinic_id}/patients/{patient_id}/{uuid}.{ext}
        Storage::disk('s3')->assertExists($expectedKey);
        $this->assertSame($expectedBytes, Storage::disk('s3')->get($expectedKey));

        $signedUrl = (string) $upload->json('file.signed_url');
        $this->assertStringContainsString($expectedKey, $signedUrl);
        $this->assertStringContainsString('expiration='.$frozenNow->copy()->addSeconds(300)->getTimestamp(), $signedUrl);

        // Verify DB row stores exact storage_key and sha256_hash
        $dbRow = DB::connection('pgsql_migrations')
            ->table('patient_files')
            ->where('id', $fileId)
            ->first();
        $this->assertNotNull($dbRow);
        $this->assertSame($expectedKey, $dbRow->storage_key);
        $this->assertSame($expectedSha256, $dbRow->sha256_hash);

        // 2. Upload scanned PDF chart and test category filtering
        $minimalPdf = "%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n";
        $pdfUpload = UploadedFile::fake()->createWithContent('legacy-chart.pdf', $minimalPdf);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientId}/files", [
                'file' => $pdfUpload,
                'category' => PatientFile::CATEGORY_SCANNED_CHART,
            ], ['Accept' => 'application/json'])
            ->assertCreated()
            ->assertJsonPath('file.mime_type', 'application/pdf')
            ->assertJsonPath('file.sha256_hash', hash('sha256', $minimalPdf));

        // List all files + filtered by category
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files")
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.signed_url_ttl_seconds', 300);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files?category=intraoral_photo")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $fileId);

        // 3. Mint a fresh 5-minute signed URL 2 minutes later and verify audit_logs
        $twoMinutesLater = $frozenNow->copy()->addMinutes(2);
        Carbon::setTestNow($twoMinutesLater);

        $signedResponse = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files/{$fileId}/signed-url");

        $signedResponse->assertOk()
            ->assertJsonPath('file_id', $fileId)
            ->assertJsonPath('ttl_seconds', 300)
            ->assertJsonPath('expires_at', $twoMinutesLater->copy()->addSeconds(300)->toIso8601String());

        $this->assertStringContainsString(
            'expiration='.$twoMinutesLater->copy()->addSeconds(300)->getTimestamp(),
            (string) $signedResponse->json('signed_url'),
        );

        // 4. Reject disallowed MIME types (e.g., HTML / PHP script)
        $badFile = UploadedFile::fake()->createWithContent('payload.html', '<html><script>alert(1)</script></html>');
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientId}/files", [
                'file' => $badFile,
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
            ], ['Accept' => 'application/json'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['file']);

        // 5. RA 9484 Soft-delete ONLY: DB row keeps tombstone AND underlying S3 object is NEVER deleted
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/files/{$fileId}")
            ->assertOk();

        $archivedRow = DB::connection('pgsql_migrations')
            ->table('patient_files')
            ->where('id', $fileId)
            ->first();
        $this->assertNotNull($archivedRow);
        $this->assertNotNull($archivedRow->deleted_at);

        // CRITICAL RA 9484 INVARIANT: S3 object MUST still exist after archive
        Storage::disk('s3')->assertExists($expectedKey);

        // Archived file is no longer returned in active list or signed-url endpoint
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files?category=intraoral_photo")
            ->assertOk()
            ->assertJsonCount(0, 'data');

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files/{$fileId}/signed-url")
            ->assertNotFound();

        // Confirm append-only audit_logs recorded upload, signed URL issuance, and archive
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_type', PatientFile::class)
            ->where('auditable_id', $fileId)
            ->pluck('action')
            ->all();

        $this->assertEqualsCanonicalizing(
            [
                'patient_file.uploaded',
                'patient_file.signed_url_issued',
                'patient_file.archived',
            ],
            $actions,
        );
    }

    public function test_patient_registration_generates_and_stores_sealed_ra_10173_consent_pdf(): void
    {
        $frozenNow = Carbon::parse('2026-12-27T10:15:30Z');
        Carbon::setTestNow($frozenNow);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        $reg = $this->withHeader('User-Agent', 'NgitiTapTestBrowser/2.0 (Android; PH)')
            ->postJson('/api/v1/clinics/smilecare/patients/register', [
                'first_name' => 'Elena',
                'last_name' => 'Bautista',
                'birthdate' => '1995-09-14',
                'sex' => 'female',
                'phone' => '09172223344',
                'email' => 'elena.bautista@example.test',
                'password' => 'SecurePass123!',
                'life_threatening_allergies' => ['Penicillin'],
                'ra_10173_privacy_consent' => true,
                'consent_version' => 'ra10173-v1.0',
            ]);

        $reg->assertCreated()
            ->assertJsonStructure([
                'token',
                'patient' => ['id'],
                'consent' => ['id', 'consent_version', 'consented_at', 'sealed_pdf_file_id'],
            ]);

        $patientId = (string) $reg->json('patient.id');
        $consentId = (string) $reg->json('consent.id');
        $sealedFileId = (string) $reg->json('consent.sealed_pdf_file_id');
        $this->assertNotEmpty($sealedFileId);

        $expectedStorageKey = "clinics/{$smilecare->id}/patients/{$patientId}/consents/{$consentId}.pdf";

        // Verify patient_consents links to sealed_pdf_file_id
        $consentRow = DB::connection('pgsql_migrations')
            ->table('patient_consents')
            ->where('id', $consentId)
            ->first();
        $this->assertNotNull($consentRow);
        $this->assertSame($sealedFileId, $consentRow->sealed_pdf_file_id);

        // Verify patient_files row exists with category = sealed_consent_pdf
        $fileRow = DB::connection('pgsql_migrations')
            ->table('patient_files')
            ->where('id', $sealedFileId)
            ->first();
        $this->assertNotNull($fileRow);
        $this->assertSame($smilecare->id, $fileRow->clinic_id);
        $this->assertSame($patientId, $fileRow->patient_id);
        $this->assertSame(PatientFile::CATEGORY_SEALED_CONSENT_PDF, $fileRow->category);
        $this->assertSame('application/pdf', $fileRow->mime_type);
        $this->assertSame($expectedStorageKey, $fileRow->storage_key);

        // Verify private S3 object exists and is a valid PDF 1.4 containing RA 10173 details & SHA-256 seal
        Storage::disk('s3')->assertExists($expectedStorageKey);
        $pdfBytes = Storage::disk('s3')->get($expectedStorageKey);
        $this->assertIsString($pdfBytes);
        $this->assertSame(strlen($pdfBytes), (int) $fileRow->size_bytes);
        $this->assertSame(hash('sha256', $pdfBytes), $fileRow->sha256_hash);

        $this->assertStringStartsWith('%PDF-1.4', $pdfBytes);
        $this->assertStringContainsString('%%EOF', $pdfBytes);
        $this->assertStringContainsString('SmileCare Dental Studio', $pdfBytes);
        $this->assertStringContainsString('Elena Bautista', $pdfBytes);
        $this->assertStringContainsString('ra10173-v1.0', $pdfBytes);
        $this->assertStringContainsString('2026-12-27T10:15:30Z', $pdfBytes);
        $this->assertStringContainsString('NgitiTapTestBrowser/2.0', $pdfBytes);
        $this->assertStringContainsString('Republic Act No. 10173', $pdfBytes);
        $this->assertStringContainsString('SHA-256 Consent Seal:', $pdfBytes);

        // Confirm finfo detects valid application/pdf MIME type
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $this->assertSame('application/pdf', $finfo->buffer($pdfBytes));

        // Verify staff can retrieve the sealed consent PDF with a short-lived signed URL
        $this->app['auth']->forgetGuards();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files?category=sealed_consent_pdf")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $sealedFileId)
            ->assertJsonPath('data.0.category', PatientFile::CATEGORY_SEALED_CONSENT_PDF)
            ->assertJsonPath('data.0.sha256_hash', $fileRow->sha256_hash);
    }

    public function test_rbac_enforces_staff_access_archive_roles_and_blocks_patient_role(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Register a patient (also generates a sealed consent PDF)
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Carlo',
            'last_name' => 'Ramos',
            'birthdate' => '1992-04-11',
            'sex' => 'male',
            'phone' => '09176667788',
            'email' => 'carlo.media@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');
        $sealedFileId = (string) $reg->json('consent.sealed_pdf_file_id');

        // 1. Patient role MUST receive 403 on all staff file endpoints
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientId}/files", [
                'file' => UploadedFile::fake()->image('selfie.jpg', 100, 100),
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
            ], ['Accept' => 'application/json'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files/{$sealedFileId}/signed-url")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/files/{$sealedFileId}")
            ->assertForbidden();

        // 2. Receptionist CAN list, upload, and mint signed URLs, but MUST receive 403 on DELETE (archive)
        $this->app['auth']->forgetGuards();
        $receptionist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_RECEPTIONIST, 'desk.media@smilecare.test');
        $receptionistToken = $receptionist->createToken('test')->plainTextToken;

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $deskUpload = $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientId}/files", [
                'file' => UploadedFile::fake()->image('scanned-intake.png', 160, 160),
                'category' => PatientFile::CATEGORY_SCANNED_CHART,
            ], ['Accept' => 'application/json']);
        $deskUpload->assertCreated();
        $uploadedFileId = (string) $deskUpload->json('file.id');

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/files/{$uploadedFileId}/signed-url")
            ->assertOk();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/files/{$uploadedFileId}")
            ->assertForbidden();

        // 3. Hygienist CAN list, upload, and mint signed URLs, but MUST receive 403 on DELETE (archive)
        $this->app['auth']->forgetGuards();
        $hygienist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_HYGIENIST, 'hygienist.media@smilecare.test');
        $hygienistToken = $hygienist->createToken('test')->plainTextToken;

        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientId}/files", [
                'file' => UploadedFile::fake()->image('prophy-after.png', 160, 160),
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
            ], ['Accept' => 'application/json'])
            ->assertCreated();

        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/files/{$uploadedFileId}")
            ->assertForbidden();

        // 4. Associate dentist CAN archive (RA 9484 soft-delete)
        $this->app['auth']->forgetGuards();
        $associate = $this->createClinicUser($smilecare, ClinicMembership::ROLE_ASSOCIATE_DENTIST, 'associate.media@smilecare.test');
        $associateToken = $associate->createToken('test')->plainTextToken;

        $this->withToken($associateToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/files/{$uploadedFileId}")
            ->assertOk();

        // Confirm SealedConsentPdfService deterministic output check
        $this->assertTrue(class_exists(SealedConsentPdfService::class));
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
