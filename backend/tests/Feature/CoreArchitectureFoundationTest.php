<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Contracts\SmsTransportInterface;
use App\Database\Concerns\HasTenantRlsMigration;
use App\Jobs\SendPatientReminderJob;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\InventoryItem;
use App\Models\Invoice;
use App\Models\LabCase;
use App\Models\Patient;
use App\Models\PatientFile;
use App\Models\Reminder;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Services\AuditLogger;
use App\Tenancy\TenantContext;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\QueryException;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Mail\Events\MessageSending;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use InvalidArgumentException;
use RuntimeException;
use Tests\Concerns\InteractsWithTenants;
use Tests\TestCase;

class CoreArchitectureFoundationTest extends TestCase
{
    use InteractsWithTenants;

    protected function setUp(): void
    {
        parent::setUp();

        $this->truncateAllTenantTables();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        config(['sanctum.expiration' => null]);

        parent::tearDown();
    }

    public function test_audit_logger_records_append_only_entries_from_tenant_context_auth_and_ip(): void
    {
        $this->assertRunningAsAppRole();

        $clinic = Clinic::factory()->create();
        $owner = $this->actingAsClinicRole($clinic, ClinicMembership::ROLE_OWNER);

        $patient = $this->inTenantContext($clinic, fn (): Patient => Patient::factory()->forClinic($clinic)->create());

        // Calling AuditLogger without an active clinic context must fail loudly
        $missingContextFailed = false;
        try {
            AuditLogger::record('patient.orphaned', Patient::class, [], auditableId: $patient->id);
        } catch (RuntimeException) {
            $missingContextFailed = true;
        }
        $this->assertTrue($missingContextFailed);

        // Inside an active tenant transaction + authenticated user, AuditLogger resolves clinic_id, actor_user_id, and ip_address
        $this->be($owner);
        $this->app['request']->server->set('REMOTE_ADDR', '203.177.10.25');

        $log = $this->inTenantContext($clinic, function () use ($patient): AuditLog {
            return AuditLogger::record(
                action: 'patient.chart_viewed',
                auditable: $patient,
                metadata: ['source' => 'core_arch_test'],
            );
        });

        $this->assertSame($clinic->id, $log->clinic_id);
        $this->assertSame($owner->id, $log->actor_user_id);
        $this->assertSame('patient.chart_viewed', $log->action);
        $this->assertSame(Patient::class, $log->auditable_type);
        $this->assertSame($patient->id, $log->auditable_id);
        $this->assertSame(['source' => 'core_arch_test'], $log->metadata_json);
        $this->assertSame('203.177.10.25', $log->ip_address);

        // Append-only PostgreSQL trigger must still reject UPDATE and DELETE on audit_logs
        $updateBlocked = false;
        try {
            $this->inTenantContext($clinic, function () use ($log): void {
                DB::table('audit_logs')->where('id', $log->id)->update(['action' => 'tampered']);
            });
        } catch (QueryException) {
            $updateBlocked = true;
        }
        $this->assertTrue($updateBlocked, 'Expected PostgreSQL append-only trigger to block audit_logs UPDATE.');
    }

    public function test_require_clinic_role_middleware_enforces_roles_and_caches_membership_on_tenant_context(): void
    {
        $this->assertRunningAsAppRole();

        Route::middleware(['auth:sanctum', 'tenant', 'clinic.role:owner'])
            ->get('/api/v1/_test/role-owner', function (Request $request, TenantContext $tenantContext) {
                DB::enableQueryLog();
                DB::flushQueryLog();

                $cached = $tenantContext->membership();
                $resolvedAgain = $tenantContext->resolveMembership($request->user());
                $queryCount = count(DB::getQueryLog());
                DB::disableQueryLog();

                return response()->json([
                    'membership_id' => $cached?->id,
                    'role' => $cached?->role,
                    'same_instance' => $cached !== null && $cached->is($resolvedAgain),
                    'extra_queries' => $queryCount,
                ]);
            });

        Route::middleware(['auth:sanctum', 'tenant', 'clinic.role:staff'])
            ->get('/api/v1/_test/role-staff', fn (TenantContext $tc) => response()->json(['role' => $tc->membership()?->role]));

        Route::middleware(['auth:sanctum', 'tenant', 'clinic.role:clinical'])
            ->get('/api/v1/_test/role-clinical', fn (TenantContext $tc) => response()->json(['role' => $tc->membership()?->role]));

        Route::middleware(['auth:sanctum', 'tenant', 'clinic.role:owner,receptionist'])
            ->get('/api/v1/_test/role-owner-or-desk', fn (TenantContext $tc) => response()->json(['role' => $tc->membership()?->role]));

        $clinicA = Clinic::factory()->withSlug('alpha-clinic')->create();
        $clinicB = Clinic::factory()->withSlug('beta-clinic')->create();

        // Unauthenticated -> 401
        $this->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->getJson('/api/v1/_test/role-owner')
            ->assertUnauthorized();

        // Owner passes all checks and hits zero extra DB queries when resolving cached membership
        $this->actingAsClinicRole($clinicA, ClinicMembership::ROLE_OWNER);
        $this->getJson('/api/v1/_test/role-owner')
            ->assertOk()
            ->assertJsonPath('role', ClinicMembership::ROLE_OWNER)
            ->assertJsonPath('same_instance', true)
            ->assertJsonPath('extra_queries', 0);

        // TenantContext is completely cleared after request transaction finishes
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);
        $this->assertNull($tenantContext->clinic());
        $this->assertNull($tenantContext->membership());

        // Receptionist passes staff & owner,receptionist, but is blocked on owner & clinical
        $this->actingAsClinicRole($clinicA, ClinicMembership::ROLE_RECEPTIONIST);
        $this->getJson('/api/v1/_test/role-staff')->assertOk()->assertJsonPath('role', ClinicMembership::ROLE_RECEPTIONIST);
        $this->getJson('/api/v1/_test/role-owner-or-desk')->assertOk();
        $this->getJson('/api/v1/_test/role-owner')->assertForbidden();
        $this->getJson('/api/v1/_test/role-clinical')->assertForbidden();

        // Hygienist passes staff & clinical, blocked on owner
        $this->actingAsClinicRole($clinicA, ClinicMembership::ROLE_HYGIENIST);
        $this->getJson('/api/v1/_test/role-staff')->assertOk();
        $this->getJson('/api/v1/_test/role-clinical')->assertOk()->assertJsonPath('role', ClinicMembership::ROLE_HYGIENIST);
        $this->getJson('/api/v1/_test/role-owner')->assertForbidden();

        // Patient is blocked from staff, clinical, and owner
        $this->actingAsClinicRole($clinicA, ClinicMembership::ROLE_PATIENT);
        $this->getJson('/api/v1/_test/role-staff')->assertForbidden();
        $this->getJson('/api/v1/_test/role-clinical')->assertForbidden();
        $this->getJson('/api/v1/_test/role-owner')->assertForbidden();

        // Owner of Clinic B cannot access Clinic A's staff route (403)
        $this->actingAsClinicRole($clinicB, ClinicMembership::ROLE_OWNER);
        $this->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->getJson('/api/v1/_test/role-staff')
            ->assertForbidden();

        // Inactive owner membership is blocked (403)
        $inactiveOwner = $this->actingAsClinicRole($clinicA, ClinicMembership::ROLE_OWNER);
        DB::connection('pgsql_migrations')
            ->table('clinic_memberships')
            ->where('clinic_id', $clinicA->id)
            ->where('user_id', $inactiveOwner->id)
            ->update(['is_active' => false]);

        $this->getJson('/api/v1/_test/role-owner')->assertForbidden();
    }

    public function test_has_tenant_rls_migration_trait_enables_forces_and_disables_postgresql_rls(): void
    {
        $this->assertRunningAsAppRole();

        $tableName = 'rls_trait_probe_'.strtolower(Str::random(6));
        $migrator = DB::connection('pgsql_migrations');

        $migration = new class($tableName) extends Migration
        {
            use HasTenantRlsMigration;

            public function __construct(private readonly string $probeTable) {}

            public function getConnection(): string
            {
                return 'pgsql_migrations';
            }

            public function up(): void
            {
                Schema::connection('pgsql_migrations')->create($this->probeTable, function (Blueprint $table): void {
                    $table->uuid('id')->primary();
                    $table->uuid('clinic_id')->index();
                    $table->string('label', 64);
                });

                DB::connection('pgsql_migrations')->unprepared(
                    "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE {$this->probeTable} TO ngititap_app;"
                );

                $this->enableTenantRls($this->probeTable);
            }

            public function down(): void
            {
                $this->disableTenantRls($this->probeTable);
                Schema::connection('pgsql_migrations')->dropIfExists($this->probeTable);
            }

            public function attemptInvalidIdentifier(): void
            {
                $this->enableTenantRls('bad; DROP TABLE users; --');
            }
        };

        $invalidRejected = false;
        try {
            $migration->attemptInvalidIdentifier();
        } catch (InvalidArgumentException) {
            $invalidRejected = true;
        }
        $this->assertTrue($invalidRejected);

        try {
            $migration->up();

            // Verify PostgreSQL relrowsecurity + relforcerowsecurity + tenant_isolation_policy
            $pgClass = $migrator->selectOne(
                'SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE relname = ?',
                [$tableName],
            );
            $this->assertTrue((bool) $pgClass->relrowsecurity);
            $this->assertTrue((bool) $pgClass->relforcerowsecurity);

            $policy = $migrator->selectOne(
                "SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = ? AND policyname = 'tenant_isolation_policy'",
                [$tableName],
            );
            $this->assertNotNull($policy);

            $clinicA = Clinic::factory()->create();
            $clinicB = Clinic::factory()->create();

            $rowAId = (string) Str::uuid();
            $rowBId = (string) Str::uuid();

            $migrator->table($tableName)->insert([
                ['id' => $rowAId, 'clinic_id' => $clinicA->id, 'label' => 'Tenant A'],
                ['id' => $rowBId, 'clinic_id' => $clinicB->id, 'label' => 'Tenant B'],
            ]);

            // Without tenant context, ngititap_app sees 0 rows
            $this->assertSame(0, DB::table($tableName)->count());

            // Inside Clinic A context, ngititap_app sees ONLY Clinic A's row
            $visibleIds = $this->inTenantContext($clinicA, fn (): array => DB::table($tableName)->pluck('id')->all());
            $this->assertSame([$rowAId], $visibleIds);

            // Cross-tenant INSERT fails PostgreSQL RLS WITH CHECK
            $crossInsertBlocked = false;
            try {
                $this->inTenantContext($clinicA, function () use ($tableName, $clinicB): void {
                    DB::table($tableName)->insert([
                        'id' => (string) Str::uuid(),
                        'clinic_id' => $clinicB->id,
                        'label' => 'Cross-tenant leak',
                    ]);
                });
            } catch (QueryException) {
                $crossInsertBlocked = true;
            }
            $this->assertTrue($crossInsertBlocked);

            // down() disables RLS & drops table cleanly
            $migration->down();
            $this->assertFalse(Schema::connection('pgsql_migrations')->hasTable($tableName));
        } finally {
            Schema::connection('pgsql_migrations')->dropIfExists($tableName);
        }
    }

    public function test_tenant_context_run_in_transaction_read_only_enforces_rls_reads_and_blocks_writes(): void
    {
        $this->assertRunningAsAppRole();

        $clinicA = Clinic::factory()->create();
        $clinicB = Clinic::factory()->create();

        $patientA = $this->inTenantContext($clinicA, fn (): Patient => Patient::factory()->forClinic($clinicA)->create());
        $this->inTenantContext($clinicB, fn (): Patient => Patient::factory()->forClinic($clinicB)->create());

        // Read-only transaction returns Clinic A's rows strictly under RLS
        $ids = $this->inTenantContext($clinicA, function (): array {
            return Patient::query()->pluck('id')->all();
        }, readOnly: true);

        $this->assertSame([$patientA->id], $ids);

        // Attempting a write inside a read-only transaction is rejected by PostgreSQL (SQLSTATE 25006)
        $writeBlocked = false;
        try {
            $this->inTenantContext($clinicA, function () use ($clinicA): void {
                Patient::factory()->forClinic($clinicA)->create();
            }, readOnly: true);
        } catch (QueryException $e) {
            $writeBlocked = str_contains($e->getMessage(), 'read-only') || $e->getCode() === '25006';
        }
        $this->assertTrue($writeBlocked, 'Expected PostgreSQL SET TRANSACTION READ ONLY to reject INSERT.');
    }

    public function test_send_patient_reminder_job_executes_io_outside_db_transaction_and_supports_retries(): void
    {
        $this->assertRunningAsAppRole();

        // Use real `array` mailer driver (from phpunit.xml) so MessageSending event fires
        // and we can assert DB::transactionLevel() === 0 at the exact moment Mail I/O runs.
        $mailTxLevels = [];
        $sentRecipients = [];
        Event::listen(MessageSending::class, function (MessageSending $event) use (&$mailTxLevels, &$sentRecipients): void {
            $mailTxLevels[] = DB::transactionLevel();
            foreach ($event->message->getTo() as $address) {
                $sentRecipients[] = $address->getAddress();
            }
        });

        $smsSpy = new class implements SmsTransportInterface
        {
            /** @var list<int> */
            public array $txLevels = [];

            /** @var list<array{to: string, message: string}> */
            public array $sent = [];

            public int $failuresRemaining = 0;

            public function send(string $toPhone, string $message, array $context = []): void
            {
                $this->txLevels[] = DB::transactionLevel();

                if ($this->failuresRemaining > 0) {
                    $this->failuresRemaining--;
                    throw new RuntimeException('Transient SMS provider 503');
                }

                $this->sent[] = ['to' => $toPhone, 'message' => $message];
            }
        };
        $this->app->instance(SmsTransportInterface::class, $smsSpy);

        $clinic = Clinic::factory()->create();
        $patient = $this->inTenantContext($clinic, fn (): Patient => Patient::factory()->forClinic($clinic)->create([
            'email' => 'patient.io@example.test',
            'phone' => '+639178889999',
        ]));
        $patientWithoutEmail = $this->inTenantContext($clinic, fn (): Patient => Patient::factory()->forClinic($clinic)->withoutEmail()->create());

        [$emailReminder, $retrySmsReminder, $exhaustedSmsReminder, $missingEmailReminder] = $this->inTenantContext(
            $clinic,
            fn (): array => [
                Reminder::factory()->forPatient($patient)->email()->queued()->create(),
                Reminder::factory()->forPatient($patient)->sms()->queued()->create(),
                Reminder::factory()->forPatient($patient)->sms()->queued()->create(),
                Reminder::factory()->forPatient($patientWithoutEmail)->email()->queued()->create(),
            ],
        );

        // 1. Email I/O runs strictly outside any DB transaction (transactionLevel === 0)
        $this->app->call([new SendPatientReminderJob($clinic->id, $emailReminder->id), 'handle']);
        $this->assertSame(['patient.io@example.test'], $sentRecipients);
        $this->assertSame([0], $mailTxLevels);

        // 2. Transient SMS failure rethrows on attempt #1 (reminder stays queued), then succeeds on attempt #2
        $smsSpy->failuresRemaining = 1;
        $retryJob = new SendPatientReminderJob($clinic->id, $retrySmsReminder->id);

        $threwOnAttempt1 = false;
        try {
            $this->app->call([$retryJob, 'handle']);
        } catch (RuntimeException $e) {
            $threwOnAttempt1 = str_contains($e->getMessage(), 'Transient SMS provider 503');
        }
        $this->assertTrue($threwOnAttempt1, 'Transient SMS exception must be rethrown so Laravel Queue retries.');
        $this->assertSame([0], $smsSpy->txLevels);

        $midRetryRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $retrySmsReminder->id)->first();
        $this->assertSame(Reminder::STATUS_QUEUED, $midRetryRow->status);

        // Attempt #2 succeeds
        $this->app->call([$retryJob, 'handle']);
        $this->assertSame([0, 0], $smsSpy->txLevels);

        $sentRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $retrySmsReminder->id)->first();
        $this->assertSame(Reminder::STATUS_SENT, $sentRow->status);
        $this->assertNotNull($sentRow->sent_at);

        // 3. Exhausted retries -> failed(Throwable) persists STATUS_FAILED + reminder.failed audit log under RLS
        $smsSpy->failuresRemaining = 5;
        $exhaustedJob = new SendPatientReminderJob($clinic->id, $exhaustedSmsReminder->id);
        $finalException = null;
        try {
            $this->app->call([$exhaustedJob, 'handle']);
        } catch (RuntimeException $e) {
            $finalException = $e;
        }
        $this->assertInstanceOf(RuntimeException::class, $finalException);

        $exhaustedJob->failed($finalException);

        $exhaustedRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $exhaustedSmsReminder->id)->first();
        $this->assertSame(Reminder::STATUS_FAILED, $exhaustedRow->status);
        $this->assertStringContainsString('Transient SMS provider 503', (string) $exhaustedRow->failure_reason);

        $exhaustedAudit = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('clinic_id', $clinic->id)
            ->where('auditable_id', $exhaustedSmsReminder->id)
            ->where('action', 'reminder.failed')
            ->exists();
        $this->assertTrue($exhaustedAudit);

        // 4. Permanent domain error (missing email) immediately persists failed without throwing
        $this->app->call([new SendPatientReminderJob($clinic->id, $missingEmailReminder->id), 'handle']);
        $missingRow = DB::connection('pgsql_migrations')->table('reminders')->where('id', $missingEmailReminder->id)->first();
        $this->assertSame(Reminder::STATUS_FAILED, $missingRow->status);
        $this->assertStringContainsString('email address', (string) $missingRow->failure_reason);
    }

    public function test_patient_file_upload_defers_s3_put_outside_postgresql_transaction(): void
    {
        $this->assertRunningAsAppRole();

        $txLevelsDuringPut = [];
        $realFakeDisk = Storage::disk('s3');

        $spyDisk = new class($realFakeDisk, $txLevelsDuringPut)
        {
            /** @var list<int> */
            public array $txLevels;

            public function __construct(
                private readonly mixed $inner,
                array &$txLevels,
            ) {
                $this->txLevels = &$txLevels;
            }

            public function putFileAs(mixed ...$args): mixed
            {
                $this->txLevels[] = DB::transactionLevel();

                return $this->inner->putFileAs(...$args);
            }

            public function __call(string $method, array $args): mixed
            {
                return $this->inner->{$method}(...$args);
            }
        };

        Storage::set('s3', $spyDisk);

        $clinic = Clinic::factory()->create();
        $this->actingAsClinicRole($clinic, ClinicMembership::ROLE_OWNER);
        $patient = $this->inTenantContext($clinic, fn (): Patient => Patient::factory()->forClinic($clinic)->create());

        $photo = UploadedFile::fake()->image('chairside-xray.jpg', 200, 200);
        $expectedBytes = file_get_contents((string) $photo->getRealPath());
        $this->assertIsString($expectedBytes);

        $response = $this->post("/api/v1/patients/{$patient->id}/files", [
            'file' => $photo,
            'category' => PatientFile::CATEGORY_XRAY,
            'notes' => 'Periapical tooth 26',
        ], ['Accept' => 'application/json']);

        $response->assertCreated()
            ->assertJsonPath('file.category', PatientFile::CATEGORY_XRAY)
            ->assertJsonPath('file.sha256_hash', hash('sha256', $expectedBytes));

        // S3 upload executed strictly AFTER PostgreSQL transaction committed (transactionLevel === 0)
        $this->assertSame([0], $txLevelsDuringPut);

        $fileId = (string) $response->json('file.id');
        $storageKey = "clinics/{$clinic->id}/patients/{$patient->id}/{$fileId}.jpg";

        $this->assertTrue($realFakeDisk->exists($storageKey));
        $this->assertSame($expectedBytes, $realFakeDisk->get($storageKey));
    }

    public function test_sanctum_token_expiration_and_staff_auth_security_audit_logs(): void
    {
        $this->assertRunningAsAppRole();

        // Default testing expiration is null
        $this->assertNull(config('sanctum.expiration'));

        $clinicA = Clinic::factory()->withSlug('audit-clinic-a')->create();
        $clinicB = Clinic::factory()->withSlug('audit-clinic-b')->create();

        $staffUser = User::factory()->create([
            'email' => 'dr.santos@audit-clinic.test',
            'password' => Hash::make('ClinicPass123!'),
        ]);
        $patientUser = User::factory()->create([
            'email' => 'patient.only@audit-clinic.test',
            'password' => Hash::make('PatientPass123!'),
        ]);

        $migrator = DB::connection('pgsql_migrations');
        $migrator->table('clinic_memberships')->insert([
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $clinicA->id,
                'user_id' => $staffUser->id,
                'role' => ClinicMembership::ROLE_OWNER,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $clinicB->id,
                'user_id' => $staffUser->id,
                'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => (string) Str::uuid(),
                'clinic_id' => $clinicA->id,
                'user_id' => $patientUser->id,
                'role' => ClinicMembership::ROLE_PATIENT,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // 1. Failed staff login logs auth.staff_login_failed scoped to requested clinic slug
        $this->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->postJson('/api/v1/auth/login', [
                'email' => 'dr.santos@audit-clinic.test',
                'password' => 'WrongPassword!',
            ])
            ->assertUnauthorized();

        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $clinicA->id)
            ->where('actor_user_id', $staffUser->id)
            ->where('action', 'auth.staff_login_failed')
            ->exists());
        // Did NOT leak into Clinic B when X-Clinic-Slug targeted Clinic A
        $this->assertFalse($migrator->table('audit_logs')
            ->where('clinic_id', $clinicB->id)
            ->where('action', 'auth.staff_login_failed')
            ->exists());

        // 2. Configure 60-minute Sanctum expiration & verify login, valid window, expiry, and logout audit logs
        $startTime = Carbon::parse('2026-12-27T09:00:00Z');
        Carbon::setTestNow($startTime);
        config(['sanctum.expiration' => 60]);

        $login = $this->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->postJson('/api/v1/auth/login', [
                'email' => 'dr.santos@audit-clinic.test',
                'password' => 'ClinicPass123!',
                'device_name' => 'front-desk-ipad',
            ])
            ->assertOk();
        $token = (string) $login->json('token');

        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $clinicA->id)
            ->where('actor_user_id', $staffUser->id)
            ->where('action', 'auth.staff_login')
            ->exists());

        // Token works at t + 30 minutes
        Carbon::setTestNow($startTime->copy()->addMinutes(30));
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/auth/me')->assertOk();

        // Token expires at t + 61 minutes
        Carbon::setTestNow($startTime->copy()->addMinutes(61));
        $this->app['auth']->forgetGuards();
        $this->withToken($token)->getJson('/api/v1/auth/me')->assertUnauthorized();

        // Issue a fresh token and verify logout revokes it + logs auth.staff_logout
        config(['sanctum.expiration' => null]);
        $freshLogin = $this->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->postJson('/api/v1/auth/login', [
                'email' => 'dr.santos@audit-clinic.test',
                'password' => 'ClinicPass123!',
            ])
            ->assertOk();

        $this->app['auth']->forgetGuards();
        $this->withToken((string) $freshLogin->json('token'))
            ->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $clinicA->id)
            ->where('actor_user_id', $staffUser->id)
            ->where('action', 'auth.staff_logout')
            ->exists());

        // 3. Patient-only login & logout do NOT record staff auth events
        $this->app['auth']->forgetGuards();
        $patientLogin = $this->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->postJson('/api/v1/auth/login', [
                'email' => 'patient.only@audit-clinic.test',
                'password' => 'PatientPass123!',
            ])
            ->assertOk();

        $this->app['auth']->forgetGuards();
        $this->withToken((string) $patientLogin->json('token'))
            ->withHeader('X-Clinic-Slug', $clinicA->slug)
            ->postJson('/api/v1/auth/logout')
            ->assertOk();

        $this->assertFalse($migrator->table('audit_logs')
            ->where('actor_user_id', $patientUser->id)
            ->whereIn('action', ['auth.staff_login', 'auth.staff_logout'])
            ->exists());
    }

    public function test_tenant_aware_factories_and_interacts_with_tenants_work_under_rls(): void
    {
        $this->assertRunningAsAppRole();

        $clinic = Clinic::factory()->vatRegistered()->clinicTier()->create();
        $owner = $this->actingAsClinicRole($clinic, ClinicMembership::ROLE_OWNER);

        $records = $this->inTenantContext($clinic, function () use ($clinic, $owner): array {
            $patient = Patient::factory()
                ->seniorCitizen()
                ->withAllergies(['Penicillin'])
                ->create();

            $appointment = Appointment::factory()
                ->forPatient($patient)
                ->forDentist($owner)
                ->pendingApproval()
                ->create();

            $invoice = Invoice::factory()
                ->forPatient($patient)
                ->seniorCitizen('OSCA-2026-9999')
                ->create();

            $treatmentPlan = TreatmentPlan::factory()
                ->forPatient($patient)
                ->createdBy($owner)
                ->approved()
                ->create();

            $labCase = LabCase::factory()
                ->forPatient($patient)
                ->forDentist($owner)
                ->overdue()
                ->create();

            $inventoryItem = InventoryItem::factory()
                ->lowStock(1, 5)
                ->expiringSoon(10)
                ->create();

            $reminder = Reminder::factory()
                ->forAppointment($appointment)
                ->sms()
                ->due()
                ->create();

            return compact('clinic', 'patient', 'appointment', 'invoice', 'treatmentPlan', 'labCase', 'inventoryItem', 'reminder');
        });

        $this->assertSame(Clinic::TAX_STATUS_VAT_REGISTERED, $records['clinic']->tax_status);
        $this->assertSame($clinic->id, $records['patient']->clinic_id);
        $this->assertSame(['Penicillin'], $records['patient']->life_threatening_allergies);
        $this->assertSame(Appointment::STATUS_PENDING_APPROVAL, $records['appointment']->status);
        $this->assertTrue($records['invoice']->is_senior_or_pwd);
        $this->assertSame(TreatmentPlan::STATUS_APPROVED, $records['treatmentPlan']->status);
        $this->assertTrue($records['labCase']->isOverdue());
        $this->assertTrue($records['inventoryItem']->isLowStock());
        $this->assertSame(Reminder::CHANNEL_SMS, $records['reminder']->channel);
        $this->assertSame($records['appointment']->id, $records['reminder']->appointment_id);

        // Verify actingAsClinicRole wired real Sanctum auth + X-Clinic-Slug against live /api/v1/patients
        $this->getJson('/api/v1/patients')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $records['patient']->id);

        // Verify dynamic truncation clears all tenant tables while preserving migrations table
        $this->truncateAllTenantTables();
        $this->assertSame(0, Clinic::query()->count());
        $this->assertGreaterThan(0, DB::connection('pgsql_migrations')->table('migrations')->count());
    }
}
