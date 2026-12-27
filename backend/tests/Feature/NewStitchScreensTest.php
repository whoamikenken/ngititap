<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\AuthVerificationCode;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\InAppNotification;
use App\Models\PatientCarePacket;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class NewStitchScreensTest extends TestCase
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

    public function test_new_stitch_screen_tables_enforce_postgresql_rls_as_ngititap_app(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->value('id');
        $brighttoothOwnerId = (string) User::query()->where('email', 'admin@brighttooth.com')->value('id');

        $migrator->table('auth_verification_codes')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'purpose' => AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP,
            'identifier' => '+639189990001',
            'code_hash' => Hash::make('111222'),
            'expires_at' => now()->addMinutes(5),
            'attempts' => 0,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $migrator->table('patient_care_packets')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'patient_id' => $brighttoothPatientId,
            'dentist_user_id' => $brighttoothOwnerId,
            'procedure_title' => 'BrightTooth Braces Bonding',
            'tooth_fdi' => 11,
            'medications_json' => json_encode([]),
            'care_instructions_json' => json_encode([]),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $migrator->table('in_app_notifications')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $brighttooth->id,
            'user_id' => $brighttoothOwnerId,
            'title' => 'BrightTooth Private Alert',
            'body' => 'Should never leak to smilecare.',
            'category' => InAppNotification::CATEGORY_SYSTEM,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Fail-closed without tenant context
        $this->assertSame(0, DB::table('auth_verification_codes')->count());
        $this->assertSame(0, DB::table('patient_care_packets')->count());
        $this->assertSame(0, DB::table('in_app_notifications')->count());

        // Inside smilecare context, brighttooth rows MUST NOT be visible
        $tenantContext = app(TenantContext::class);
        $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothOwnerId): void {
            $this->assertSame(0, AuthVerificationCode::query()->where('identifier', '+639189990001')->count());
            $this->assertSame(0, PatientCarePacket::query()->where('procedure_title', 'BrightTooth Braces Bonding')->count());
            $this->assertSame(0, InAppNotification::query()->where('title', 'BrightTooth Private Alert')->count());

            // Cross-tenant INSERT must fail RLS WITH CHECK
            $thrown = false;
            try {
                DB::table('in_app_notifications')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'user_id' => $brighttoothOwnerId,
                    'title' => 'Cross-tenant injection',
                    'body' => 'Blocked by RLS',
                    'category' => InAppNotification::CATEGORY_SYSTEM,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            } catch (QueryException) {
                $thrown = true;
            }

            $this->assertTrue($thrown, 'Cross-tenant INSERT into in_app_notifications must be rejected by RLS WITH CHECK.');
        });
    }

    public function test_patient_otp_send_cooldown_verify_expiry_and_registration(): void
    {
        // 1. Send OTP with PH local phone format
        $sendRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/otp/send', [
                'phone' => '0917 888 9900',
            ]);

        $sendRes->assertOk()
            ->assertJsonStructure([
                'message',
                'masked_phone',
                'resend_after_seconds',
                'expires_in_seconds',
                'dev_otp_code',
            ])
            ->assertJsonPath('masked_phone', '+63 917 ••• 9900')
            ->assertJsonPath('resend_after_seconds', 45);

        $otpCode = (string) $sendRes->json('dev_otp_code');
        $this->assertMatchesRegularExpression('/^\d{6}$/', $otpCode);

        // 2. Immediate resend is blocked by 45s cooldown (429)
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/otp/send', [
                'phone' => '+639178889900',
            ])
            ->assertStatus(429);

        // 3. Wrong OTP is rejected with 422
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Miguel',
                'last_name' => 'Santos',
                'birthdate' => '1994-05-12',
                'sex' => 'male',
                'phone' => '09178889900',
                'email' => 'miguel.santos@example.test',
                'password' => 'SecurePass123!',
                'ra_10173_privacy_consent' => true,
                'otp_code' => $otpCode === '000000' ? '111111' : '000000',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['otp_code']);

        // 4. Correct OTP succeeds and consumes code
        $registerRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Miguel',
                'last_name' => 'Santos',
                'birthdate' => '1994-05-12',
                'sex' => 'male',
                'phone' => '09178889900',
                'email' => 'miguel.santos@example.test',
                'password' => 'SecurePass123!',
                'ra_10173_privacy_consent' => true,
                'otp_code' => $otpCode,
            ]);

        $registerRes->assertCreated()
            ->assertJsonStructure(['token', 'user', 'clinic', 'patient', 'consent']);

        // 5. Expired OTP is rejected
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        DB::connection('pgsql_migrations')->table('auth_verification_codes')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'purpose' => AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP,
            'identifier' => '+639178887766',
            'code_hash' => Hash::make('654321'),
            'expires_at' => now()->subMinute(),
            'attempts' => 0,
            'created_at' => now()->subMinutes(6),
            'updated_at' => now()->subMinutes(6),
        ]);

        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/patient/register', [
                'first_name' => 'Liza',
                'last_name' => 'Cruz',
                'birthdate' => '1995-03-10',
                'sex' => 'female',
                'phone' => '+639178887766',
                'email' => 'liza.cruz@example.test',
                'password' => 'SecurePass123!',
                'ra_10173_privacy_consent' => true,
                'otp_code' => '654321',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['otp_code']);

        // 6. Registration WITHOUT otp_code preserves existing compatibility
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinics/smilecare/patients/register', [
                'first_name' => 'Ana',
                'last_name' => 'Reyes',
                'birthdate' => '1992-07-21',
                'sex' => 'female',
                'phone' => '+639178885544',
                'email' => 'ana.reyes@example.test',
                'password' => 'SecurePass123!',
                'ra_10173_privacy_consent' => true,
            ])
            ->assertCreated();
    }

    public function test_password_reset_is_non_enumerating_revokes_prior_tokens_and_audits(): void
    {
        // 1. Non-enumerating 200 for unknown identifier (no dev_reset_code)
        $unknownRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/password/send-code', [
                'identifier' => 'does-not-exist@example.test',
            ]);

        $unknownRes->assertOk()
            ->assertJsonMissingPath('dev_reset_code');

        // 2. Existing user has an active Sanctum token before reset
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $oldToken = $patientUser->createToken('old-device')->plainTextToken;

        $this->withToken($oldToken)
            ->getJson('/api/v1/auth/me')
            ->assertOk();

        // 3. Request reset code by email
        $sendRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/password/send-code', [
                'identifier' => 'patient@smilecare.com',
            ]);

        $sendRes->assertOk()
            ->assertJsonStructure(['message', 'resend_after_seconds', 'dev_reset_code']);

        $resetCode = (string) $sendRes->json('dev_reset_code');
        $this->assertMatchesRegularExpression('/^\d{6}$/', $resetCode);

        // 4. Wrong code rejected
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/password/reset', [
                'identifier' => 'patient@smilecare.com',
                'code' => $resetCode === '999999' ? '888888' : '999999',
                'password' => 'NewPassword123!',
                'password_confirmation' => 'NewPassword123!',
            ])
            ->assertStatus(422)
            ->assertJsonValidationErrors(['code']);

        // 5. Valid code resets password, revokes old tokens, returns fresh token
        $resetRes = $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/password/reset', [
                'identifier' => 'patient@smilecare.com',
                'code' => $resetCode,
                'password' => 'NewPassword123!',
                'password_confirmation' => 'NewPassword123!',
            ]);

        $resetRes->assertOk()
            ->assertJsonStructure(['message', 'token', 'user', 'clinic', 'memberships']);

        $newToken = (string) $resetRes->json('token');

        // Prior token MUST be revoked in DB
        $this->assertSame(1, $patientUser->tokens()->count());

        // New token works & new password hashes match
        $patientUser->refresh();
        $this->assertTrue(Hash::check('NewPassword123!', $patientUser->password));

        $this->withToken($newToken)
            ->getJson('/api/v1/auth/me')
            ->assertOk()
            ->assertJsonPath('user.email', 'patient@smilecare.com');

        // Reusing the same code MUST fail
        $this->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/auth/password/reset', [
                'identifier' => 'patient@smilecare.com',
                'code' => $resetCode,
                'password' => 'AnotherPass123!',
                'password_confirmation' => 'AnotherPass123!',
            ])
            ->assertStatus(422);

        // Audit log recorded
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $auditExists = app(TenantContext::class)->runInTransaction(
            $smilecare,
            fn (): bool => AuditLog::query()
                ->where('action', 'auth.password_reset_completed')
                ->where('actor_user_id', $patientUser->id)
                ->exists()
        );
        $this->assertTrue($auditExists);
    }

    public function test_care_packets_rbac_auto_notification_soft_delete_and_patient_acknowledge(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $dentist = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();

        // Create a receptionist user to verify RBAC blocks non-clinical staff
        $receptionist = User::query()->create([
            'name' => 'Front Desk Staff',
            'email' => 'receptionist@smilecare.com',
            'phone' => '+639171239999',
            'password' => Hash::make('password'),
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

        $clarissa = DB::connection('pgsql_migrations')->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $patientUser->id)
            ->first();
        $this->assertNotNull($clarissa);

        // Seed a private SOAP note to verify zero SOAP leak in patient care-packets response
        DB::connection('pgsql_migrations')->table('clinical_notes')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'patient_id' => $clarissa->id,
            'author_user_id' => $dentist->id,
            'subjective' => 'PRIVATE_SOAP_SECRET_SHOULD_NEVER_LEAK',
            'objective' => 'Private objective',
            'assessment' => 'Private assessment',
            'plan' => 'Private plan',
            'recorded_at' => now(),
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $dentistToken = $dentist->createToken('dentist')->plainTextToken;
        $receptionistToken = $receptionist->createToken('receptionist')->plainTextToken;
        $patientToken = $patientUser->createToken('patient')->plainTextToken;

        // Receptionist & Patient blocked on staff care-packet endpoints (403)
        $this->asToken($receptionistToken)
            ->getJson("/api/v1/patients/{$clarissa->id}/care-packets")
            ->assertForbidden();

        $this->asToken($patientToken)
            ->postJson("/api/v1/patients/{$clarissa->id}/care-packets", [
                'procedure_title' => 'Unauthorized',
            ])
            ->assertForbidden();

        // Dentist creates a new care packet -> auto-creates in_app_notification for linked patient
        $beforeUnread = $this->asToken($patientToken)
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->json('meta.unread_count');

        $createRes = $this->asToken($dentistToken)
            ->postJson("/api/v1/patients/{$clarissa->id}/care-packets", [
                'procedure_title' => 'Composite Filling (#26)',
                'tooth_fdi' => 26,
                'medications' => [
                    [
                        'name' => 'Mefenamic Acid 500mg',
                        'dosage' => '500mg Capsule',
                        'frequency' => 'Every 8 hours PRN',
                        'duration' => '2 days',
                    ],
                ],
                'care_instructions' => [
                    [
                        'title' => 'Avoid Hot Drinks for 2 Hours',
                        'detail' => 'Wait until local anesthesia wears off completely.',
                        'is_warning' => true,
                    ],
                ],
            ]);

        $createRes->assertCreated()
            ->assertJsonPath('care_packet.procedure_title', 'Composite Filling (#26)')
            ->assertJsonPath('care_packet.tooth_fdi', 26);

        $createdPacketId = (string) $createRes->json('care_packet.id');

        // Verify patient received +1 unread care_rx notification
        $afterUnread = $this->asToken($patientToken)
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->json('meta.unread_count');
        $this->assertSame($beforeUnread + 1, $afterUnread);

        // Patient lists own care packets (includes seeded Crown Prep + new Composite Filling, ZERO SOAP leak)
        $listRes = $this->asToken($patientToken)
            ->getJson('/api/v1/patient/me/care-packets');

        $listRes->assertOk()
            ->assertJsonPath('meta.total', 2)
            ->assertJsonPath('meta.unacknowledged_count', 2);
        $this->assertStringNotContainsString('PRIVATE_SOAP_SECRET_SHOULD_NEVER_LEAK', $listRes->getContent());

        // Patient acknowledges care packet
        $ackRes = $this->asToken($patientToken)
            ->postJson("/api/v1/patient/me/care-packets/{$createdPacketId}/acknowledge");

        $ackRes->assertOk();
        $this->assertNotNull($ackRes->json('care_packet.acknowledged_at'));

        // Dentist soft-deletes care packet (RA 9484 tombstone preserved in DB)
        $this->asToken($dentistToken)
            ->deleteJson("/api/v1/patients/{$clarissa->id}/care-packets/{$createdPacketId}")
            ->assertOk();

        $deletedRow = DB::connection('pgsql_migrations')->table('patient_care_packets')
            ->where('id', $createdPacketId)
            ->first();
        $this->assertNotNull($deletedRow);
        $this->assertNotNull($deletedRow->deleted_at);
    }

    public function test_notifications_scoping_single_read_and_read_all(): void
    {
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $dentistUser = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();

        $patientToken = $patientUser->createToken('patient')->plainTextToken;
        $dentistToken = $dentistUser->createToken('dentist')->plainTextToken;

        // Seeded counts: 2 unread for patient, 3 unread for dentist
        $patientNotifRes = $this->asToken($patientToken)
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->assertJsonPath('meta.unread_count', 2);

        $dentistNotifRes = $this->asToken($dentistToken)
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->assertJsonPath('meta.unread_count', 3);

        $patientNotifId = (string) $patientNotifRes->json('data.0.id');
        $dentistNotifId = (string) $dentistNotifRes->json('data.0.id');

        // Patient CANNOT mark dentist's notification as read (404)
        $this->asToken($patientToken)
            ->postJson("/api/v1/notifications/{$dentistNotifId}/read")
            ->assertNotFound();

        // Patient marks one of their own notifications as read -> unread_count drops to 1
        $this->asToken($patientToken)
            ->postJson("/api/v1/notifications/{$patientNotifId}/read")
            ->assertOk()
            ->assertJsonPath('meta.unread_count', 1);

        // Dentist marks all as read -> unread_count drops to 0, patient's remaining 1 unread untouched
        $this->asToken($dentistToken)
            ->postJson('/api/v1/notifications/read-all')
            ->assertOk()
            ->assertJsonPath('marked_count', 3)
            ->assertJsonPath('meta.unread_count', 0);

        $this->asToken($patientToken)
            ->getJson('/api/v1/notifications')
            ->assertOk()
            ->assertJsonPath('meta.unread_count', 1);
    }

    private function asToken(string $token, string $clinicSlug = 'smilecare'): static
    {
        $this->app['auth']->forgetGuards();

        return $this->withToken($token)->withHeader('X-Clinic-Slug', $clinicSlug);
    }
}
