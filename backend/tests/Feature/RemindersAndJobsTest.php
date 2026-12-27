<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Contracts\SmsTransportInterface;
use App\Jobs\SendPatientReminderJob;
use App\Mail\PatientReminderMail;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\Reminder;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Facades\Queue;
use Illuminate\Support\Str;
use RuntimeException;
use Tests\TestCase;

class RemindersAndJobsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE reminders, appointments, payments, invoice_items, invoices, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_reminders_enforce_postgresql_rls_isolation_as_ngititap_app(): void
    {
        // Verify runtime role is ngititap_app (NOSUPERUSER, NOBYPASSRLS)
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();

        $smilecarePatientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $brighttoothPatientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->where('first_name', 'Rafael')
            ->value('id');

        $smilecareToken = $smilecareOwner->createToken('test')->plainTextToken;
        $smilecareCreate = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $smilecarePatientId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->addDays(2)->toIso8601String(),
                'message' => 'SmileCare 6-month recall checkup.',
            ])
            ->assertCreated();
        $smilecareReminderId = (string) $smilecareCreate->json('reminder.id');

        $this->app['auth']->forgetGuards();
        $brighttoothToken = $brighttoothOwner->createToken('test')->plainTextToken;
        $brighttoothCreate = $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $brighttoothPatientId,
                'type' => Reminder::TYPE_BRACES_ADJUSTMENT,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->addDays(3)->toIso8601String(),
                'message' => 'BrightTooth monthly braces adjustment.',
            ])
            ->assertCreated();
        $brighttoothReminderId = (string) $brighttoothCreate->json('reminder.id');

        // Without tenant context, ngititap_app sees ZERO rows in reminders
        $this->assertSame(0, DB::table('reminders')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        // Inside SmileCare transaction context, raw DB queries see ONLY SmileCare rows
        $tenantContext->runInTransaction($smilecare, function () use ($smilecareReminderId, $brighttoothReminderId): void {
            $this->assertSame([$smilecareReminderId], DB::table('reminders')->pluck('id')->all());

            // Cross-tenant UPDATE and DELETE affect 0 rows
            $this->assertSame(0, DB::table('reminders')->where('id', $brighttoothReminderId)->update(['status' => Reminder::STATUS_CANCELLED]));
            $this->assertSame(0, DB::table('reminders')->where('id', $brighttoothReminderId)->delete());
        });

        // Cross-tenant INSERT into reminders must fail PostgreSQL RLS WITH CHECK
        $crossTenantInsertFailed = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId): void {
                DB::table('reminders')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'type' => Reminder::TYPE_RECALL_6M,
                    'channel' => Reminder::CHANNEL_EMAIL,
                    'scheduled_for' => now()->addDay(),
                    'status' => Reminder::STATUS_PENDING,
                    'message' => 'Cross-tenant injection attempt',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $crossTenantInsertFailed = true;
        }
        $this->assertTrue($crossTenantInsertFailed, 'Expected PostgreSQL RLS WITH CHECK to reject cross-tenant reminder insert.');

        // HTTP cross-tenant isolation
        $this->app['auth']->forgetGuards();
        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reminders')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $smilecareReminderId);

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$brighttoothReminderId}/send-now")
            ->assertNotFound();

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$brighttoothReminderId}/cancel")
            ->assertNotFound();

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $brighttoothPatientId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->addDay()->toIso8601String(),
            ])
            ->assertNotFound();
    }

    public function test_staff_can_create_filter_send_now_and_cancel_reminders_with_audit_logs(): void
    {
        Queue::fake();

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Create an appointment to link to an appointment_24h reminder
        $apptResponse = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => now()->addDays(2)->setTime(10, 0)->toIso8601String(),
                'scheduled_end' => now()->addDays(2)->setTime(10, 45)->toIso8601String(),
                'visit_type' => 'appointment',
            ])
            ->assertCreated();
        $appointmentId = (string) $apptResponse->json('appointment.id');

        // 1. Create appointment_24h email reminder linked to appointment
        $createApptRem = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $patientId,
                'appointment_id' => $appointmentId,
                'type' => Reminder::TYPE_APPOINTMENT_24H,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->addDay()->setTime(10, 0)->toIso8601String(),
            ])
            ->assertCreated()
            ->assertJsonPath('reminder.status', Reminder::STATUS_PENDING)
            ->assertJsonPath('reminder.appointment_id', $appointmentId)
            ->assertJsonPath('reminder.type', Reminder::TYPE_APPOINTMENT_24H)
            ->assertJsonPath('reminder.channel', Reminder::CHANNEL_EMAIL);

        $apptReminderId = (string) $createApptRem->json('reminder.id');
        $this->assertNotEmpty($createApptRem->json('reminder.message'));

        // 2. Create recall_6m sms reminder
        $createRecall = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $patientId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->addMonths(6)->toIso8601String(),
                'message' => 'Time for your 6-month scaling!',
            ])
            ->assertCreated();
        $recallReminderId = (string) $createRecall->json('reminder.id');

        // 3. Create braces_adjustment sms reminder
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $patientId,
                'type' => Reminder::TYPE_BRACES_ADJUSTMENT,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->addWeeks(4)->toIso8601String(),
            ])
            ->assertCreated();

        // 4. Filter by type + channel + status
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reminders?type=recall_6m&channel=sms&status=pending')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $recallReminderId)
            ->assertJsonPath('meta.pending_count', 3);

        // 5. Send Now queues SendPatientReminderJob with scalar clinicId & reminderId
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$apptReminderId}/send-now")
            ->assertAccepted()
            ->assertJsonPath('reminder.status', Reminder::STATUS_QUEUED);

        Queue::assertPushed(SendPatientReminderJob::class, function (SendPatientReminderJob $job) use ($smilecare, $apptReminderId): bool {
            return $job->clinicId === $smilecare->id && $job->reminderId === $apptReminderId;
        });

        // Calling send-now on already queued reminder returns 422
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$apptReminderId}/send-now")
            ->assertUnprocessable();

        // 6. Cancel pending reminder
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$recallReminderId}/cancel")
            ->assertOk()
            ->assertJsonPath('reminder.status', Reminder::STATUS_CANCELLED);

        // Double cancel and send-now on cancelled reminder both fail with 422
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$recallReminderId}/cancel")
            ->assertUnprocessable();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$recallReminderId}/send-now")
            ->assertUnprocessable();

        // 7. Verify append-only audit logs
        $apptAuditActions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $apptReminderId)
            ->pluck('action')
            ->all();
        $this->assertEqualsCanonicalizing(['reminder.created', 'reminder.queued'], $apptAuditActions);

        $recallAuditActions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $recallReminderId)
            ->pluck('action')
            ->all();
        $this->assertEqualsCanonicalizing(['reminder.created', 'reminder.cancelled'], $recallAuditActions);
    }

    public function test_rbac_blocks_patients_with_403_and_allows_clinic_staff(): void
    {
        Queue::fake();

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Register a patient via public signup
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Bianca',
            'last_name' => 'Patient',
            'birthdate' => '1995-03-11',
            'sex' => 'female',
            'phone' => '09174445566',
            'email' => 'bianca.reminders@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ])->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Patient gets 403 on list & create
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reminders')
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $patientId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->addDay()->toIso8601String(),
            ])
            ->assertForbidden();

        // Receptionist CAN create, list, send-now, and cancel reminders
        $this->app['auth']->forgetGuards();
        $receptionist = User::query()->create([
            'name' => 'Front Desk Reminders',
            'email' => 'desk.reminders@smilecare.test',
            'phone' => '+639170004444',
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

        $created = $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reminders', [
                'patient_id' => $patientId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->addDay()->toIso8601String(),
            ])
            ->assertCreated();
        $reminderId = (string) $created->json('reminder.id');

        $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reminders')
            ->assertOk()
            ->assertJsonCount(1, 'data');

        // Patient gets 403 trying to send-now or cancel
        $this->app['auth']->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$reminderId}/send-now")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$reminderId}/cancel")
            ->assertForbidden();

        // Receptionist can cancel
        $this->app['auth']->forgetGuards();
        $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reminders/{$reminderId}/cancel")
            ->assertOk()
            ->assertJsonPath('reminder.status', Reminder::STATUS_CANCELLED);
    }

    public function test_send_patient_reminder_job_delivers_email_and_sms_under_rls_and_records_failures(): void
    {
        Mail::fake();

        $smsRecorder = new class implements SmsTransportInterface
        {
            /** @var list<array{to: string, message: string, context: array<string, mixed>}> */
            public array $sent = [];

            public bool $shouldFail = false;

            public function send(string $toPhone, string $message, array $context = []): void
            {
                if ($this->shouldFail) {
                    throw new RuntimeException('Simulated upstream SMS gateway timeout');
                }

                $this->sent[] = [
                    'to' => $toPhone,
                    'message' => $message,
                    'context' => $context,
                ];
            }
        };
        $this->app->instance(SmsTransportInterface::class, $smsRecorder);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        $clarissaId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Mateo Villanueva has email = null in DatabaseSeeder (used to verify failure handling)
        $mateoId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Mateo')
            ->value('id');

        $emailReminderId = (string) Str::uuid();
        $smsReminderId = (string) Str::uuid();
        $missingEmailReminderId = (string) Str::uuid();
        $failingSmsReminderId = (string) Str::uuid();

        DB::connection('pgsql_migrations')->table('reminders')->insert([
            [
                'id' => $emailReminderId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_APPOINTMENT_24H,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->subMinutes(5),
                'status' => Reminder::STATUS_QUEUED,
                'message' => 'See you tomorrow at SmileCare!',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $smsReminderId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->subMinutes(5),
                'status' => Reminder::STATUS_QUEUED,
                'message' => '6-month scaling SMS reminder',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $missingEmailReminderId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $mateoId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->subMinutes(5),
                'status' => Reminder::STATUS_QUEUED,
                'message' => 'Pediatric checkup email',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $failingSmsReminderId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_BRACES_ADJUSTMENT,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->subMinutes(5),
                'status' => Reminder::STATUS_QUEUED,
                'message' => 'Braces adjustment SMS',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Ensure TenantContext is completely empty (simulating a fresh Redis queue worker)
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);
        $this->assertNull($tenantContext->clinic());

        // 1. Email delivery succeeds under RLS
        $emailJob = new SendPatientReminderJob($smilecare->id, $emailReminderId);
        $this->app->call([$emailJob, 'handle']);

        Mail::assertSent(PatientReminderMail::class, function (PatientReminderMail $mail): bool {
            return $mail->hasTo('clarissa.mendoza@example.test')
                && $mail->clinicName === 'SmileCare Dental Studio'
                && $mail->reminderMessage === 'See you tomorrow at SmileCare!';
        });

        $emailRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $emailReminderId)->first();
        $this->assertSame(Reminder::STATUS_SENT, $emailRow->status);
        $this->assertNotNull($emailRow->sent_at);
        $this->assertNull($emailRow->failure_reason);

        // Idempotency: re-running job on an already-sent reminder must NOT send a duplicate email
        $this->app->call([$emailJob, 'handle']);
        Mail::assertSentCount(1);

        // 2. SMS delivery succeeds via pluggable SmsTransportInterface
        $smsJob = new SendPatientReminderJob($smilecare->id, $smsReminderId);
        $this->app->call([$smsJob, 'handle']);

        $this->assertCount(1, $smsRecorder->sent);
        $this->assertSame('+639175001122', $smsRecorder->sent[0]['to']);
        $this->assertSame('6-month scaling SMS reminder', $smsRecorder->sent[0]['message']);
        $this->assertSame($smilecare->id, $smsRecorder->sent[0]['context']['clinic_id']);

        $smsRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $smsReminderId)->first();
        $this->assertSame(Reminder::STATUS_SENT, $smsRow->status);
        $this->assertNotNull($smsRow->sent_at);

        // 3. Failure path: missing patient email marks reminder failed + writes reminder.failed audit log
        $missingEmailJob = new SendPatientReminderJob($smilecare->id, $missingEmailReminderId);
        $this->app->call([$missingEmailJob, 'handle']);

        $missingEmailRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $missingEmailReminderId)->first();
        $this->assertSame(Reminder::STATUS_FAILED, $missingEmailRow->status);
        $this->assertNull($missingEmailRow->sent_at);
        $this->assertStringContainsString('email address', (string) $missingEmailRow->failure_reason);

        // 4. Failure path: transient SMS transport exception rethrows for queue retries,
        //    and failed(Throwable) persists STATUS_FAILED + reminder.failed audit log once retries exhaust
        $smsRecorder->shouldFail = true;
        $failingSmsJob = new SendPatientReminderJob($smilecare->id, $failingSmsReminderId);
        $caughtTransportException = null;
        try {
            $this->app->call([$failingSmsJob, 'handle']);
        } catch (RuntimeException $e) {
            $caughtTransportException = $e;
        }
        $this->assertInstanceOf(RuntimeException::class, $caughtTransportException);
        $this->assertStringContainsString('Simulated upstream SMS gateway timeout', $caughtTransportException->getMessage());

        // Still queued while retries remain
        $inFlightRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $failingSmsReminderId)->first();
        $this->assertSame(Reminder::STATUS_QUEUED, $inFlightRow->status);

        // Once retries exhaust, Laravel Queue invokes failed(Throwable)
        $failingSmsJob->failed($caughtTransportException);

        $failingSmsRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $failingSmsReminderId)->first();
        $this->assertSame(Reminder::STATUS_FAILED, $failingSmsRow->status);
        $this->assertStringContainsString('Simulated upstream SMS gateway timeout', (string) $failingSmsRow->failure_reason);

        // Verify TenantContext was cleanly restored to null after each job
        $this->assertNull($tenantContext->clinic());

        // Verify audit_logs recorded reminder.sent and reminder.failed
        $sentAudits = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('action', 'reminder.sent')
            ->pluck('auditable_id')
            ->all();
        $this->assertEqualsCanonicalizing([$emailReminderId, $smsReminderId], $sentAudits);

        $failedAudits = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('action', 'reminder.failed')
            ->pluck('auditable_id')
            ->all();
        $this->assertEqualsCanonicalizing([$missingEmailReminderId, $failingSmsReminderId], $failedAudits);
    }

    public function test_reminders_dispatch_command_queues_due_reminders_across_clinics_without_tenant_leakage(): void
    {
        Queue::fake();
        Mail::fake();

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $clarissaId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $rafaelId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->where('first_name', 'Rafael')
            ->value('id');

        $smilecareDueId = (string) Str::uuid();
        $smilecareFutureId = (string) Str::uuid();
        $smilecareCancelledId = (string) Str::uuid();
        $brighttoothDueId = (string) Str::uuid();

        DB::connection('pgsql_migrations')->table('reminders')->insert([
            [
                'id' => $smilecareDueId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_APPOINTMENT_24H,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->subMinutes(10),
                'status' => Reminder::STATUS_PENDING,
                'message' => 'SmileCare due reminder',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $smilecareFutureId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->addHours(6),
                'status' => Reminder::STATUS_PENDING,
                'message' => 'SmileCare future reminder',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $smilecareCancelledId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $clarissaId,
                'type' => Reminder::TYPE_RECALL_6M,
                'channel' => Reminder::CHANNEL_SMS,
                'scheduled_for' => now()->subMinutes(5),
                'status' => Reminder::STATUS_CANCELLED,
                'message' => 'Cancelled reminder should never dispatch',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothDueId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $rafaelId,
                'type' => Reminder::TYPE_BRACES_ADJUSTMENT,
                'channel' => Reminder::CHANNEL_EMAIL,
                'scheduled_for' => now()->subMinutes(20),
                'status' => Reminder::STATUS_PENDING,
                'message' => 'BrightTooth due braces adjustment',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Run scheduler command across all clinics
        $this->artisan('reminders:dispatch')
            ->assertSuccessful();

        // Exactly 2 due pending reminders should have been queued, each scoped to its own clinic
        Queue::assertPushed(SendPatientReminderJob::class, 2);
        Queue::assertPushed(SendPatientReminderJob::class, function (SendPatientReminderJob $job) use ($smilecare, $smilecareDueId): bool {
            return $job->clinicId === $smilecare->id && $job->reminderId === $smilecareDueId;
        });
        Queue::assertPushed(SendPatientReminderJob::class, function (SendPatientReminderJob $job) use ($brighttooth, $brighttoothDueId): bool {
            return $job->clinicId === $brighttooth->id && $job->reminderId === $brighttoothDueId;
        });

        // Verify database statuses
        $statuses = DB::connection('pgsql_migrations')
            ->table('reminders')
            ->pluck('status', 'id')
            ->all();

        $this->assertSame(Reminder::STATUS_QUEUED, $statuses[$smilecareDueId]);
        $this->assertSame(Reminder::STATUS_PENDING, $statuses[$smilecareFutureId]);
        $this->assertSame(Reminder::STATUS_CANCELLED, $statuses[$smilecareCancelledId]);
        $this->assertSame(Reminder::STATUS_QUEUED, $statuses[$brighttoothDueId]);

        // Verify per-clinic audit_logs have zero cross-tenant leakage
        $smilecareQueuedAudits = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('action', 'reminder.queued')
            ->pluck('auditable_id')
            ->all();
        $this->assertSame([$smilecareDueId], $smilecareQueuedAudits);

        $brighttoothQueuedAudits = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $brighttooth->id)
            ->where('action', 'reminder.queued')
            ->pluck('auditable_id')
            ->all();
        $this->assertSame([$brighttoothDueId], $brighttoothQueuedAudits);

        // Execute both queued jobs end-to-end under RLS and confirm each tenant sends only its own clinic's mail
        $this->app->call([new SendPatientReminderJob($smilecare->id, $smilecareDueId), 'handle']);
        $this->app->call([new SendPatientReminderJob($brighttooth->id, $brighttoothDueId), 'handle']);

        Mail::assertSentCount(2);
        Mail::assertSent(PatientReminderMail::class, function (PatientReminderMail $mail): bool {
            return $mail->hasTo('clarissa.mendoza@example.test')
                && $mail->clinicName === 'SmileCare Dental Studio';
        });
        Mail::assertSent(PatientReminderMail::class, function (PatientReminderMail $mail): bool {
            return $mail->hasTo('rafael.aquino@example.test')
                && $mail->clinicName === 'BrightTooth Family & Braces';
        });
    }
}
