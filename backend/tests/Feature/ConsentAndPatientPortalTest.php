<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\OdontogramEntry;
use App\Models\PatientFile;
use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class ConsentAndPatientPortalTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        Storage::fake('s3');

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE clinical_notes, treatment_items, treatment_plans, odontogram_entries, appointments, patient_files, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();

        parent::tearDown();
    }

    public function test_consents_and_patient_portal_are_isolated_by_postgresql_rls_as_ngititap_app(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $smilecarePatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->where('first_name', 'Rafael')
            ->value('id');

        $smilecareConsentId = (string) Str::uuid();
        $brighttoothConsentId = (string) Str::uuid();

        $migrator->table('patient_consents')->insert([
            [
                'id' => $smilecareConsentId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'consent_version' => 'ra10173-v1.0',
                'consented_at' => now(),
                'ip_address' => '127.0.0.1',
                'user_agent' => 'SmileCareBrowser/1.0',
                'created_at' => now(),
            ],
            [
                'id' => $brighttoothConsentId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'consent_version' => 'ra10173-v1.0',
                'consented_at' => now(),
                'ip_address' => '127.0.0.1',
                'user_agent' => 'BrightToothBrowser/1.0',
                'created_at' => now(),
            ],
        ]);

        // Without tenant context set, ngititap_app sees zero rows
        $this->assertSame(0, DB::table('patient_consents')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $expectedSmilecareConsentIds = DB::connection('pgsql_migrations')
            ->table('patient_consents')
            ->where('clinic_id', $smilecare->id)
            ->pluck('id')
            ->all();

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareConsentId, $expectedSmilecareConsentIds, $brighttoothConsentId): void {
            $ids = DB::table('patient_consents')->pluck('id')->all();
            $this->assertEqualsCanonicalizing($expectedSmilecareConsentIds, $ids);
            $this->assertContains($smilecareConsentId, $ids);
            $this->assertNotContains($brighttoothConsentId, $ids);

            // Cross-tenant UPDATE and DELETE affect 0 rows
            $this->assertSame(0, DB::table('patient_consents')
                ->where('id', $brighttoothConsentId)
                ->update(['consent_version' => 'tampered']));

            $this->assertSame(0, DB::table('patient_consents')
                ->where('id', $brighttoothConsentId)
                ->delete());
        });

        // Cross-tenant INSERT while in SmileCare transaction fails PostgreSQL RLS WITH CHECK
        $insertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId): void {
                DB::table('patient_consents')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'consent_version' => 'cross-tenant',
                    'consented_at' => now(),
                    'created_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $insertBlocked = true;
        }
        $this->assertTrue($insertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant patient_consents insert.');

        // HTTP layer: SmileCare owner sees only SmileCare consents and gets 404 for BrightTooth patient
        $ownerToken = $smilecareOwner->createToken('test')->plainTextToken;

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.id', $smilecareConsentId)
            ->assertJsonPath('data.0.sealed_pdf_url', null)
            ->assertJsonPath('meta.total_consents', 2)
            ->assertJsonPath('meta.patients_with_consent', 1)
            ->assertJsonPath('meta.patients_missing_consent', 1);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$brighttoothPatientId}/consents", [
                'ra_10173_privacy_consent' => true,
            ])
            ->assertNotFound();

        // Patient registered in SmileCare cannot access /api/v1/patient/me/* under BrightTooth tenant
        $this->app['auth']->forgetGuards();
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Bianca',
            'last_name' => 'Cruz',
            'birthdate' => '1993-03-21',
            'sex' => 'female',
            'phone' => '09171002233',
            'email' => 'bianca.cruz@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');

        $this->app['auth']->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/patient/me/appointments')
            ->assertNotFound();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/patient/me/treatments')
            ->assertNotFound();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/patient/me/files')
            ->assertNotFound();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->getJson('/api/v1/patient/me/consents')
            ->assertNotFound();
    }

    public function test_admin_consents_listing_missing_filter_chairside_capture_and_rbac(): void
    {
        $frozenNow = Carbon::parse('2026-12-27T09:00:00Z');
        Carbon::setTestNow($frozenNow);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        $migrator = DB::connection('pgsql_migrations');
        $clarissaId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $mateoId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Mateo')
            ->value('id');

        // Initially Clarissa has 1 seeded RA 10173 consent while Mateo has 0
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonCount(1, 'patients_missing_consent')
            ->assertJsonPath('meta.total_consents', 1)
            ->assertJsonPath('meta.patients_with_consent', 1)
            ->assertJsonPath('meta.patients_missing_consent', 1);

        // ?missing=true&q=Mateo filters missing patients cleanly
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents?missing=true&q=Mateo')
            ->assertOk()
            ->assertJsonCount(0, 'data')
            ->assertJsonCount(1, 'patients_missing_consent')
            ->assertJsonPath('patients_missing_consent.0.id', $mateoId);

        // Chairside consent capture rejects missing or false ra_10173_privacy_consent
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/consents", [
                'ra_10173_privacy_consent' => false,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['ra_10173_privacy_consent']);

        // Record chairside consent for Clarissa with allergy & medical history updates
        $capture = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('User-Agent', 'NgitiTapChairsideTablet/1.0')
            ->postJson("/api/v1/patients/{$clarissaId}/consents", [
                'ra_10173_privacy_consent' => true,
                'consent_version' => 'ra10173-v1.1',
                'life_threatening_allergies' => ['Penicillin', 'Latex', 'NSAIDs'],
                'medical_history_updates' => [
                    'diabetes' => false,
                    'chairside_note' => 'Vitals checked prior to scaling.',
                ],
            ]);

        $capture->assertCreated()
            ->assertJsonPath('consent.patient_id', $clarissaId)
            ->assertJsonPath('consent.consent_version', 'ra10173-v1.1')
            ->assertJsonPath('consent.patient.first_name', 'Clarissa')
            ->assertJsonPath('consent.patient.life_threatening_allergies', ['Penicillin', 'Latex', 'NSAIDs'])
            ->assertJsonPath('consent.sealed_pdf_expires_at', $frozenNow->copy()->addSeconds(300)->toIso8601String());

        $consentId = (string) $capture->json('consent.id');
        $sealedFileId = (string) $capture->json('consent.sealed_pdf_file_id');
        $sealedUrl = (string) $capture->json('consent.sealed_pdf_url');

        $this->assertNotEmpty($sealedFileId);
        $this->assertNotEmpty($sealedUrl);

        $expectedStorageKey = "clinics/{$smilecare->id}/patients/{$clarissaId}/consents/{$consentId}.pdf";
        Storage::disk('s3')->assertExists($expectedStorageKey);
        $pdfBytes = (string) Storage::disk('s3')->get($expectedStorageKey);
        $this->assertStringStartsWith('%PDF-1.4', $pdfBytes);
        $this->assertStringContainsString('Clarissa Mendoza', $pdfBytes);
        $this->assertStringContainsString('ra10173-v1.1', $pdfBytes);
        $this->assertStringContainsString('SHA-256 Consent Seal:', $pdfBytes);

        // Verify medical history merge preserved prior asthma=true while adding chairside fields
        $clarissaRow = $migrator->table('patients')->where('id', $clarissaId)->first();
        $this->assertNotNull($clarissaRow);
        $medHistory = json_decode((string) $clarissaRow->medical_history_json, true);
        $this->assertTrue($medHistory['asthma']);
        $this->assertFalse($medHistory['diabetes']);
        $this->assertSame('Vitals checked prior to scaling.', $medHistory['chairside_note']);

        // Verify audit_logs recorded patient_consent.recorded_chairside
        $auditRow = $migrator->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('action', 'patient_consent.recorded_chairside')
            ->where('auditable_id', $consentId)
            ->first();
        $this->assertNotNull($auditRow);

        // GET /api/v1/consents now shows 2 consents for Clarissa (seeded + new chairside) with signed URL and 1 patient missing consent
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents?q=Clarissa')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.id', $consentId)
            ->assertJsonPath('data.0.sealed_pdf_file_id', $sealedFileId)
            ->assertJsonCount(0, 'patients_missing_consent')
            ->assertJsonPath('meta.total_consents', 2)
            ->assertJsonPath('meta.patients_with_consent', 1)
            ->assertJsonPath('meta.patients_missing_consent', 1);

        // Receptionist CAN list consents and capture chairside consent for Mateo
        $this->app['auth']->forgetGuards();
        $receptionist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_RECEPTIONIST, 'desk.consent@smilecare.test');
        $receptionistToken = $receptionist->createToken('test')->plainTextToken;

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents')
            ->assertOk();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$mateoId}/consents", [
                'ra_10173_privacy_consent' => true,
            ])
            ->assertCreated()
            ->assertJsonPath('consent.consent_version', 'ra10173-v1.0');

        // Patient role MUST receive 403 on admin consent endpoints
        $this->app['auth']->forgetGuards();
        $patientReg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Noel',
            'last_name' => 'Gomez',
            'birthdate' => '1990-01-15',
            'sex' => 'male',
            'phone' => '09173334455',
            'email' => 'noel.gomez@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $patientReg->assertCreated();
        $patientToken = (string) $patientReg->json('token');

        $this->app['auth']->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/consents')
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/consents", [
                'ra_10173_privacy_consent' => true,
            ])
            ->assertForbidden();
    }

    public function test_patient_self_service_profile_booking_conflict_cancel_and_cross_patient_isolation(): void
    {
        $frozenNow = Carbon::parse('2026-12-27T08:00:00Z');
        Carbon::setTestNow($frozenNow);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $smilecareDentist = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $brighttoothDentist = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();

        // Register Patient A and Patient B in SmileCare
        $regA = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Andrea',
            'last_name' => 'Lim',
            'birthdate' => '1994-06-12',
            'sex' => 'female',
            'phone' => '09174445566',
            'email' => 'andrea.lim@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $regA->assertCreated();
        $tokenA = (string) $regA->json('token');
        $patientAId = (string) $regA->json('patient.id');

        $this->app['auth']->forgetGuards();
        $regB = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Marco',
            'last_name' => 'Tan',
            'birthdate' => '1989-11-05',
            'sex' => 'male',
            'phone' => '09177778899',
            'email' => 'marco.tan@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $regB->assertCreated();
        $tokenB = (string) $regB->json('token');
        $patientBId = (string) $regB->json('patient.id');

        // 1. Patient A self-profile update (+63 normalization + audit log)
        $this->app['auth']->forgetGuards();
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/patient/me', [
                'phone' => '0917 888 9900',
                'email' => 'andrea.updated@example.test',
                'guardian_name' => 'Liza Lim (Emergency Contact)',
                'life_threatening_allergies' => ['Penicillin'],
                'medical_history_json' => ['asthma' => true, 'notes' => 'Uses albuterol inhaler'],
            ])
            ->assertOk()
            ->assertJsonPath('patient.id', $patientAId)
            ->assertJsonPath('patient.phone', '+639178889900')
            ->assertJsonPath('patient.email', 'andrea.updated@example.test')
            ->assertJsonPath('patient.guardian_name', 'Liza Lim (Emergency Contact)')
            ->assertJsonPath('patient.life_threatening_allergies', ['Penicillin'])
            ->assertJsonPath('patient.medical_history_json.asthma', true);

        $migrator = DB::connection('pgsql_migrations');
        $this->assertNotNull(
            $migrator->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('action', 'patient.profile_updated_self')
                ->where('auditable_id', $patientAId)
                ->first()
        );

        // Reject invalid non-PH phone number
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/patient/me', ['phone' => '12345'])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['phone']);

        // 2. Self-service booking validations: past slot & other-clinic dentist rejected
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'scheduled_start' => '2026-12-27T07:00:00Z',
                'scheduled_end' => '2026-12-27T07:30:00Z',
                'dentist_user_id' => $smilecareDentist->id,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['scheduled_start']);

        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'scheduled_start' => '2026-12-28T09:00:00Z',
                'scheduled_end' => '2026-12-28T09:45:00Z',
                'dentist_user_id' => $brighttoothDentist->id,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['dentist_user_id']);

        // 3. Patient A books a valid future appointment
        $bookA = $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'scheduled_start' => '2026-12-28T09:00:00Z',
                'scheduled_end' => '2026-12-28T09:45:00Z',
                'dentist_user_id' => $smilecareDentist->id,
                'notes' => 'Semi-annual cleaning',
            ]);

        $bookA->assertCreated()
            ->assertJsonPath('appointment.patient_id', $patientAId)
            ->assertJsonPath('appointment.status', Appointment::STATUS_SCHEDULED)
            ->assertJsonPath('appointment.visit_type', Appointment::VISIT_TYPE_APPOINTMENT)
            ->assertJsonPath('appointment.dentist.name', $smilecareDentist->name)
            ->assertJsonPath('appointment.can_cancel', true);

        $apptAId = (string) $bookA->json('appointment.id');

        $this->assertNotNull(
            $migrator->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('action', 'appointment.booked_self')
                ->where('auditable_id', $apptAId)
                ->first()
        );

        // 4. Patient B trying to book overlapping slot with same dentist gets 422 conflict
        $this->app['auth']->forgetGuards();
        $this->withToken($tokenB)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'scheduled_start' => '2026-12-28T09:15:00Z',
                'scheduled_end' => '2026-12-28T10:00:00Z',
                'dentist_user_id' => $smilecareDentist->id,
                'notes' => 'Conflicting slot',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['dentist_user_id']);

        // Back-to-back non-overlapping slot for Patient B succeeds
        $bookB = $this->withToken($tokenB)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'scheduled_start' => '2026-12-28T09:45:00Z',
                'scheduled_end' => '2026-12-28T10:30:00Z',
                'dentist_user_id' => $smilecareDentist->id,
                'notes' => 'Patient B private visit',
            ]);
        $bookB->assertCreated();
        $apptBId = (string) $bookB->json('appointment.id');

        // 5. Cross-patient appointment visibility isolation
        $this->app['auth']->forgetGuards();
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/appointments')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonCount(1, 'upcoming')
            ->assertJsonPath('data.0.id', $apptAId)
            ->assertJsonPath('meta.upcoming_count', 1);

        // 6. Patient A CANNOT cancel Patient B's appointment -> 404 Not Found
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patient/me/appointments/{$apptBId}/cancel")
            ->assertNotFound();

        $this->assertSame(
            Appointment::STATUS_SCHEDULED,
            $migrator->table('appointments')->where('id', $apptBId)->value('status'),
        );

        // 7. Patient A CANNOT cancel an already in_chair or completed appointment -> 422
        $inChairApptId = (string) Str::uuid();
        $completedApptId = (string) Str::uuid();
        $migrator->table('appointments')->insert([
            [
                'id' => $inChairApptId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientAId,
                'dentist_user_id' => $smilecareDentist->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => '2026-12-27T08:15:00+00',
                'scheduled_end' => '2026-12-27T08:45:00+00',
                'status' => Appointment::STATUS_IN_CHAIR,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'Currently seated',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $completedApptId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientAId,
                'dentist_user_id' => $smilecareDentist->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-20T09:00:00+00',
                'scheduled_end' => '2026-12-20T09:45:00+00',
                'status' => Appointment::STATUS_COMPLETED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => 'Completed prophylaxis',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patient/me/appointments/{$inChairApptId}/cancel")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patient/me/appointments/{$completedApptId}/cancel")
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        // 8. Patient A CAN cancel their own scheduled appointment -> 200 + audit log
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patient/me/appointments/{$apptAId}/cancel")
            ->assertOk()
            ->assertJsonPath('appointment.status', Appointment::STATUS_CANCELLED)
            ->assertJsonPath('appointment.can_cancel', false);

        $this->assertNotNull(
            $migrator->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('action', 'appointment.cancelled_self')
                ->where('auditable_id', $apptAId)
                ->first()
        );

        // Re-cancelling an already cancelled appointment returns 422
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patient/me/appointments/{$apptAId}/cancel")
            ->assertUnprocessable();

        $this->assertNotSame($patientAId, $patientBId);
    }

    public function test_patient_treatments_returns_plans_and_odontogram_with_zero_clinical_notes_leakage(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $dentist = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();

        $regA = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Patricia',
            'last_name' => 'Reyes',
            'birthdate' => '1991-02-14',
            'sex' => 'female',
            'phone' => '09175551122',
            'email' => 'patricia.reyes@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $regA->assertCreated();
        $tokenA = (string) $regA->json('token');
        $patientAId = (string) $regA->json('patient.id');

        $this->app['auth']->forgetGuards();
        $regB = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Gabriel',
            'last_name' => 'Santos',
            'birthdate' => '1987-07-08',
            'sex' => 'male',
            'phone' => '09175553344',
            'email' => 'gabriel.santos@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $regB->assertCreated();
        $patientBId = (string) $regB->json('patient.id');

        $migrator = DB::connection('pgsql_migrations');

        $planAId = (string) Str::uuid();
        $planBId = (string) Str::uuid();

        $migrator->table('treatment_plans')->insert([
            [
                'id' => $planAId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientAId,
                'created_by_user_id' => $dentist->id,
                'title' => 'Patricia Restorative Plan',
                'status' => TreatmentPlan::STATUS_APPROVED,
                'notes' => 'Phase 1 molar restoration',
                'approved_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $planBId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientBId,
                'created_by_user_id' => $dentist->id,
                'title' => 'Gabriel Confidential Ortho Plan',
                'status' => TreatmentPlan::STATUS_PROPOSED,
                'notes' => 'Patient B private plan',
                'approved_at' => null,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $migrator->table('treatment_items')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'treatment_plan_id' => $planAId,
                'phase_number' => 1,
                'tooth_fdi' => 16,
                'procedure_code' => 'D2391',
                'description' => 'Composite Restoration #16 Occlusal',
                'estimated_cost_centavos' => 250000,
                'status' => TreatmentItem::STATUS_PLANNED,
                'sort_order' => 0,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'treatment_plan_id' => $planBId,
                'phase_number' => 1,
                'tooth_fdi' => 21,
                'procedure_code' => 'D2740',
                'description' => 'Patient B Porcelain Crown',
                'estimated_cost_centavos' => 1800000,
                'status' => TreatmentItem::STATUS_PLANNED,
                'sort_order' => 0,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $migrator->table('odontogram_entries')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientAId,
                'recorded_by_user_id' => $dentist->id,
                'tooth_fdi' => 16,
                'surface' => OdontogramEntry::SURFACE_OCCLUSAL,
                'condition_code' => 'caries',
                'notes' => 'Mild pit caries tooth 16',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientBId,
                'recorded_by_user_id' => $dentist->id,
                'tooth_fdi' => 36,
                'surface' => OdontogramEntry::SURFACE_WHOLE,
                'condition_code' => 'crown',
                'notes' => 'Patient B charting entry',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Insert private SOAP clinical_notes for BOTH Patient A and Patient B
        $migrator->table('clinical_notes')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientAId,
                'author_user_id' => $dentist->id,
                'appointment_id' => null,
                'subjective' => 'PRIVATE-SOAP-SUBJECTIVE-SECRET-A: patient reports anxiety',
                'objective' => 'PRIVATE-SOAP-OBJECTIVE-SECRET-A: deep probing',
                'assessment' => 'PRIVATE-SOAP-ASSESSMENT-SECRET-A: differential dx',
                'plan' => 'PRIVATE-SOAP-PLAN-SECRET-A: internal dentist memo',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientBId,
                'author_user_id' => $dentist->id,
                'appointment_id' => null,
                'subjective' => 'PRIVATE-SOAP-SECRET-B',
                'objective' => 'PRIVATE-SOAP-OBJ-B',
                'assessment' => 'PRIVATE-SOAP-ASSESS-B',
                'plan' => 'PRIVATE-SOAP-PLAN-B',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Patient A calls GET /api/v1/patient/me/treatments
        $this->app['auth']->forgetGuards();
        $response = $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/treatments');

        $response->assertOk()
            ->assertJsonCount(1, 'treatment_plans')
            ->assertJsonPath('treatment_plans.0.id', $planAId)
            ->assertJsonPath('treatment_plans.0.title', 'Patricia Restorative Plan')
            ->assertJsonPath('treatment_plans.0.total_estimated_centavos', 250000)
            ->assertJsonCount(1, 'treatment_plans.0.items')
            ->assertJsonPath('odontogram_summary.total_entries', 1)
            ->assertJsonPath('odontogram_summary.teeth_charted_count', 1)
            ->assertJsonPath('odontogram_summary.condition_counts.caries', 1)
            ->assertJsonPath('odontogram_summary.entries.0.tooth_fdi', 16)
            ->assertJsonMissingPath('clinical_notes');

        $rawBody = (string) $response->getContent();
        $this->assertStringNotContainsString('PRIVATE-SOAP-SUBJECTIVE-SECRET-A', $rawBody);
        $this->assertStringNotContainsString('PRIVATE-SOAP-OBJECTIVE-SECRET-A', $rawBody);
        $this->assertStringNotContainsString('PRIVATE-SOAP-ASSESSMENT-SECRET-A', $rawBody);
        $this->assertStringNotContainsString('PRIVATE-SOAP-PLAN-SECRET-A', $rawBody);
        $this->assertStringNotContainsString('PRIVATE-SOAP-SECRET-B', $rawBody);
        $this->assertStringNotContainsString('Gabriel Confidential Ortho Plan', $rawBody);
        $this->assertStringNotContainsString('Patient B charting entry', $rawBody);
    }

    public function test_patient_self_files_signed_urls_and_consents_renewal_with_isolation(): void
    {
        $frozenNow = Carbon::parse('2026-12-27T11:00:00Z');
        Carbon::setTestNow($frozenNow);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        // Register Patient A and Patient B (each gets an initial sealed consent PDF)
        $regA = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Hannah',
            'last_name' => 'Velasco',
            'birthdate' => '1996-05-03',
            'sex' => 'female',
            'phone' => '09179001122',
            'email' => 'hannah.velasco@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $regA->assertCreated();
        $tokenA = (string) $regA->json('token');
        $patientAId = (string) $regA->json('patient.id');

        $this->app['auth']->forgetGuards();
        $regB = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Diego',
            'last_name' => 'Morales',
            'birthdate' => '1990-09-20',
            'sex' => 'male',
            'phone' => '09179003344',
            'email' => 'diego.morales@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $regB->assertCreated();
        $tokenB = (string) $regB->json('token');
        $patientBId = (string) $regB->json('patient.id');

        // Owner uploads an X-ray for Patient A and an intraoral photo for Patient B
        $this->app['auth']->forgetGuards();
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientAId}/files", [
                'file' => UploadedFile::fake()->image('hannah-periapical-xray.png', 200, 200),
                'category' => PatientFile::CATEGORY_XRAY,
                'notes' => 'Tooth 16 periapical X-ray',
            ], ['Accept' => 'application/json'])
            ->assertCreated();

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post("/api/v1/patients/{$patientBId}/files", [
                'file' => UploadedFile::fake()->image('diego-private-photo.jpg', 200, 200),
                'category' => PatientFile::CATEGORY_INTRAORAL_PHOTO,
                'notes' => 'Patient B private image',
            ], ['Accept' => 'application/json'])
            ->assertCreated();

        // Patient A lists own files -> sees ONLY her sealed consent PDF + her X-ray (2 files), with 5-min signed URLs
        $this->app['auth']->forgetGuards();
        $filesRes = $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/files');

        $filesRes->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('meta.total_files', 2)
            ->assertJsonPath('meta.signed_url_ttl_seconds', 300);

        $rawFilesBody = (string) $filesRes->getContent();
        $this->assertStringContainsString('hannah-periapical-xray.png', $rawFilesBody);
        $this->assertStringNotContainsString('diego-private-photo.jpg', $rawFilesBody);

        foreach ($filesRes->json('data') as $fileItem) {
            $this->assertNotEmpty($fileItem['signed_url']);
            $this->assertSame($frozenNow->copy()->addSeconds(300)->toIso8601String(), $fileItem['signed_url_expires_at']);
            $this->assertStringContainsString('expiration='.$frozenNow->copy()->addSeconds(300)->getTimestamp(), (string) $fileItem['signed_url']);
        }

        // Category filter works cleanly
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/files?category=xray')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.category', PatientFile::CATEGORY_XRAY);

        // Audit log recorded patient_file.self_listed
        $migrator = DB::connection('pgsql_migrations');
        $this->assertNotNull(
            $migrator->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('action', 'patient_file.self_listed')
                ->where('auditable_id', $patientAId)
                ->first()
        );

        // Patient A lists own consents -> sees only her initial consent with 5-min sealed PDF URL
        $consentsRes = $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/consents');

        $consentsRes->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.patient_id', $patientAId)
            ->assertJsonPath('data.0.sealed_pdf_expires_at', $frozenNow->copy()->addSeconds(300)->toIso8601String());
        $this->assertNotEmpty($consentsRes->json('data.0.sealed_pdf_url'));

        // Patient A consent renewal rejects ra_10173_privacy_consent = false
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/consents', [
                'ra_10173_privacy_consent' => false,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['ra_10173_privacy_consent']);

        // Patient A submits a valid RA 10173 consent renewal + intake update
        Carbon::setTestNow($frozenNow->copy()->addMinutes(5));
        $renewal = $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('User-Agent', 'NgitiTapPatientPWA/2.0')
            ->postJson('/api/v1/patient/me/consents', [
                'ra_10173_privacy_consent' => true,
                'consent_version' => 'ra10173-v2.0',
                'life_threatening_allergies' => ['Aspirin'],
                'medical_history_json' => ['hypertension' => false, 'notes' => 'Annual self-renewal'],
            ]);

        $renewal->assertCreated()
            ->assertJsonPath('consent.patient_id', $patientAId)
            ->assertJsonPath('consent.consent_version', 'ra10173-v2.0')
            ->assertJsonPath('patient.life_threatening_allergies', ['Aspirin'])
            ->assertJsonPath('patient.medical_history_json.notes', 'Annual self-renewal');

        $renewedConsentId = (string) $renewal->json('consent.id');
        $expectedKey = "clinics/{$smilecare->id}/patients/{$patientAId}/consents/{$renewedConsentId}.pdf";
        Storage::disk('s3')->assertExists($expectedKey);

        $pdfBytes = (string) Storage::disk('s3')->get($expectedKey);
        $this->assertStringStartsWith('%PDF-1.4', $pdfBytes);
        $this->assertStringContainsString('Hannah Velasco', $pdfBytes);
        $this->assertStringContainsString('ra10173-v2.0', $pdfBytes);
        $this->assertStringContainsString('SHA-256 Consent Seal:', $pdfBytes);

        // Verify audit_logs recorded patient_consent.renewed_self
        $this->assertNotNull(
            $migrator->table('audit_logs')
                ->where('clinic_id', $smilecare->id)
                ->where('action', 'patient_consent.renewed_self')
                ->where('auditable_id', $renewedConsentId)
                ->first()
        );

        // Patient A now has 2 consents (newest first), while Patient B still has only 1 consent
        $this->withToken($tokenA)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/consents')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.id', $renewedConsentId);

        $this->app['auth']->forgetGuards();
        $this->withToken($tokenB)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/patient/me/consents')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.patient_id', $patientBId);

        $this->assertSame(
            2,
            $migrator->table('patient_consents')->where('patient_id', $patientAId)->count(),
        );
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
