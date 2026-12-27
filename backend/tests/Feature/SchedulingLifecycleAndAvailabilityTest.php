<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\ClinicBlockedTime;
use App\Models\ClinicMembership;
use App\Models\InAppNotification;
use App\Models\Patient;
use App\Models\Reminder;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class SchedulingLifecycleAndAvailabilityTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE clinic_blocked_times, in_app_notifications, reminders, appointments, inventory_items, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_clinic_blocked_times_rls_isolation_as_ngititap_app_and_api_crud(): void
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
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $smilecareBlockId = (string) Str::uuid();
        $brighttoothBlockId = (string) Str::uuid();

        $migrator->table('clinic_blocked_times')->insert([
            [
                'id' => $smilecareBlockId,
                'clinic_id' => $smilecare->id,
                'dentist_user_id' => $smilecareOwner->id,
                'starts_at' => '2027-01-12 04:00:00+00',
                'ends_at' => '2027-01-12 05:00:00+00',
                'reason' => 'SmileCare Lunch Break',
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothBlockId,
                'clinic_id' => $brighttooth->id,
                'dentist_user_id' => $brighttoothOwner->id,
                'starts_at' => '2027-01-12 04:00:00+00',
                'ends_at' => '2027-01-12 06:00:00+00',
                'reason' => 'BrightTooth Staff Meeting',
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context, ngititap_app sees ZERO rows
        $this->assertSame(0, DB::table('clinic_blocked_times')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareBlockId, $brighttoothBlockId): void {
            $this->assertSame([$smilecareBlockId], DB::table('clinic_blocked_times')->pluck('id')->all());
            $this->assertSame([$smilecareBlockId], ClinicBlockedTime::query()->pluck('id')->all());

            // Cross-tenant UPDATE/DELETE must affect 0 rows
            $this->assertSame(
                0,
                DB::table('clinic_blocked_times')->where('id', $brighttoothBlockId)->update(['reason' => 'Tampered'])
            );
            $this->assertSame(
                0,
                DB::table('clinic_blocked_times')->where('id', $brighttoothBlockId)->delete()
            );
        });

        // Cross-tenant INSERT must fail RLS WITH CHECK
        $insertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth): void {
                DB::table('clinic_blocked_times')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'dentist_user_id' => null,
                    'starts_at' => '2027-01-13 01:00:00+00',
                    'ends_at' => '2027-01-13 02:00:00+00',
                    'reason' => 'Cross-tenant injection',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $insertBlocked = true;
        }
        $this->assertTrue($insertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant blocked_time insert.');

        // Patient receives 403 on blocked-times endpoints
        $patientToken = $patientUser->createToken('patient')->plainTextToken;
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/blocked-times')
            ->assertForbidden();

        // Owner can list, create, soft-delete, and cannot touch BrightTooth's block
        $this->app['auth']->forgetGuards();
        $ownerToken = $smilecareOwner->createToken('owner')->plainTextToken;

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/blocked-times')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $smilecareBlockId);

        $createRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/blocked-times', [
                'dentist_user_id' => null,
                'starts_at' => '2027-01-15T00:00:00+08:00',
                'ends_at' => '2027-01-15T23:59:00+08:00',
                'reason' => 'Clinic Holiday Closure',
            ])
            ->assertCreated()
            ->assertJsonPath('blocked_time.reason', 'Clinic Holiday Closure');

        $createdId = (string) $createRes->json('blocked_time.id');

        // Cross-tenant delete returns 404
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/clinic/blocked-times/{$brighttoothBlockId}")
            ->assertNotFound();

        // Soft-delete preserves row with deleted_at
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/clinic/blocked-times/{$createdId}")
            ->assertOk();

        $softDeletedRow = $migrator->table('clinic_blocked_times')->where('id', $createdId)->first();
        $this->assertNotNull($softDeletedRow);
        $this->assertNotNull($softDeletedRow->deleted_at);
    }

    public function test_online_booking_approval_toggle_both_false_and_true_with_notifications_and_reminders(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $associate = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();

        // Add an active receptionist to verify both owner & receptionist receive online booking alerts
        $receptionist = User::query()->create([
            'name' => 'Carla Frontdesk',
            'email' => 'receptionist.lifecycle@smilecare.test',
            'phone' => '+639178889900',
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

        // Clear seeded notifications/reminders for clean assertions
        DB::connection('pgsql_migrations')->table('in_app_notifications')->where('clinic_id', $smilecare->id)->delete();
        DB::connection('pgsql_migrations')->table('reminders')->where('clinic_id', $smilecare->id)->delete();

        $patientToken = $patientUser->createToken('patient')->plainTextToken;
        $ownerToken = $owner->createToken('owner')->plainTextToken;

        // 1. Default require_online_booking_approval = false -> immediately scheduled + notifies owner & receptionist
        $futureStart = now('Asia/Manila')->addDays(5)->setTime(10, 0)->utc();
        $futureEnd = $futureStart->copy()->addMinutes(45);

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'dentist_user_id' => $owner->id,
                'scheduled_start' => $futureStart->toIso8601String(),
                'scheduled_end' => $futureEnd->toIso8601String(),
                'notes' => 'Auto-confirmed prophylaxis',
            ])
            ->assertCreated()
            ->assertJsonPath('appointment.status', Appointment::STATUS_SCHEDULED);

        $migrator = DB::connection('pgsql_migrations');
        $staffAlerts = $migrator->table('in_app_notifications')
            ->where('clinic_id', $smilecare->id)
            ->where('category', InAppNotification::CATEGORY_APPOINTMENT)
            ->get();

        $this->assertEqualsCanonicalizing(
            [$owner->id, $receptionist->id],
            $staffAlerts->pluck('user_id')->all(),
        );
        $this->assertSame('/app?tab=schedule', $staffAlerts->first()->action_url);
        $this->assertNotContains($associate->id, $staffAlerts->pluck('user_id')->all());

        // 2. Owner enables require_online_booking_approval = true & sets default channel = email
        $this->app['auth']->forgetGuards();
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/settings', [
                'timezone' => 'Asia/Manila',
                'workflow_settings_json' => [
                    'require_online_booking_approval' => true,
                    'auto_schedule_24h_reminder' => true,
                    'auto_schedule_6m_recall' => true,
                    'default_reminder_channel' => Reminder::CHANNEL_EMAIL,
                ],
            ])
            ->assertOk()
            ->assertJsonPath('clinic.timezone', 'Asia/Manila')
            ->assertJsonPath('clinic.workflow_settings_json.require_online_booking_approval', true)
            ->assertJsonPath('clinic.workflow_settings_json.default_reminder_channel', Reminder::CHANNEL_EMAIL);

        // 3. Patient books >24h away -> pending_approval
        $this->app['auth']->forgetGuards();
        $approvalStart = now('Asia/Manila')->addDays(6)->setTime(14, 0)->utc();
        $approvalEnd = $approvalStart->copy()->addMinutes(45);

        $pendingRes = $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'dentist_user_id' => $owner->id,
                'scheduled_start' => $approvalStart->toIso8601String(),
                'scheduled_end' => $approvalEnd->toIso8601String(),
                'notes' => 'Needs front-desk approval',
            ])
            ->assertCreated()
            ->assertJsonPath('appointment.status', Appointment::STATUS_PENDING_APPROVAL);

        $pendingApptId = (string) $pendingRes->json('appointment.id');

        // No 24h reminder yet while pending approval
        $this->assertFalse(
            $migrator->table('reminders')
                ->where('appointment_id', $pendingApptId)
                ->where('type', Reminder::TYPE_APPOINTMENT_24H)
                ->exists()
        );

        // 4. Owner approves -> notifies patient AND auto-creates pending appointment_24h reminder
        $this->app['auth']->forgetGuards();
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/appointments/{$pendingApptId}/approve")
            ->assertOk()
            ->assertJsonPath('appointment.status', Appointment::STATUS_SCHEDULED);

        $patientApprovedNotif = $migrator->table('in_app_notifications')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $patientUser->id)
            ->where('category', InAppNotification::CATEGORY_APPOINTMENT)
            ->where('title', 'Appointment Approved')
            ->first();

        $this->assertNotNull($patientApprovedNotif);
        $this->assertSame('/app?tab=home', $patientApprovedNotif->action_url);

        $reminder24h = $migrator->table('reminders')
            ->where('appointment_id', $pendingApptId)
            ->where('type', Reminder::TYPE_APPOINTMENT_24H)
            ->where('status', Reminder::STATUS_PENDING)
            ->first();

        $this->assertNotNull($reminder24h);
        $this->assertSame(Reminder::CHANNEL_EMAIL, $reminder24h->channel);

        // 5. Patient books another slot & owner declines -> notifies patient with reason
        $this->app['auth']->forgetGuards();
        $declineStart = now('Asia/Manila')->addDays(7)->setTime(15, 0)->utc();
        $declineEnd = $declineStart->copy()->addMinutes(45);

        $declineRes = $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/patient/me/appointments', [
                'dentist_user_id' => $owner->id,
                'scheduled_start' => $declineStart->toIso8601String(),
                'scheduled_end' => $declineEnd->toIso8601String(),
                'notes' => 'Consultation',
            ])
            ->assertCreated()
            ->assertJsonPath('appointment.status', Appointment::STATUS_PENDING_APPROVAL);

        $declinedApptId = (string) $declineRes->json('appointment.id');

        $this->app['auth']->forgetGuards();
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/appointments/{$declinedApptId}/decline", [
                'decline_reason' => 'Doctor attending dental convention',
            ])
            ->assertOk()
            ->assertJsonPath('appointment.status', Appointment::STATUS_CANCELLED);

        $patientDeclinedNotif = $migrator->table('in_app_notifications')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $patientUser->id)
            ->where('title', 'Appointment Request Declined')
            ->first();

        $this->assertNotNull($patientDeclinedNotif);
        $this->assertStringContainsString('Doctor attending dental convention', (string) $patientDeclinedNotif->body);
        $this->assertSame('/app?tab=book', $patientDeclinedNotif->action_url);

        // 6. NotificationController includes action_url
        $this->app['auth']->forgetGuards();
        $notifListRes = $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/notifications')
            ->assertOk();

        $actionUrls = collect($notifListRes->json('data'))->pluck('action_url')->all();
        $this->assertContains('/app?tab=home', $actionUrls);
        $this->assertContains('/app?tab=book', $actionUrls);
    }

    public function test_status_transitions_trigger_dentist_queue_alert_6m_recall_and_24h_cancellation(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $associate = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $patientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $migrator->table('in_app_notifications')->where('clinic_id', $smilecare->id)->delete();
        $migrator->table('reminders')->where('clinic_id', $smilecare->id)->delete();

        $ownerToken = $owner->createToken('owner')->plainTextToken;

        // Create appointment assigned to associate dentist
        $start = now('Asia/Manila')->addDays(8)->setTime(11, 0)->utc();
        $end = $start->copy()->addMinutes(45);

        $apptRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $associate->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => $start->toIso8601String(),
                'scheduled_end' => $end->toIso8601String(),
                'status' => Appointment::STATUS_SCHEDULED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
            ])
            ->assertCreated();

        $apptId = (string) $apptRes->json('appointment.id');

        // 1. Check in -> notifies assigned associate dentist (category: queue)
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$apptId}/status", [
                'status' => Appointment::STATUS_CHECKED_IN,
            ])
            ->assertOk();

        $queueNotif = $migrator->table('in_app_notifications')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $associate->id)
            ->where('category', InAppNotification::CATEGORY_QUEUE)
            ->first();

        $this->assertNotNull($queueNotif);
        $this->assertSame('/app?tab=schedule', $queueNotif->action_url);

        // 2. Seat in chair -> Complete -> auto-creates pending recall_6m reminder
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$apptId}/status", [
                'status' => Appointment::STATUS_IN_CHAIR,
            ])
            ->assertOk();

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$apptId}/status", [
                'status' => Appointment::STATUS_COMPLETED,
            ])
            ->assertOk();

        $recallReminder = $migrator->table('reminders')
            ->where('clinic_id', $smilecare->id)
            ->where('appointment_id', $apptId)
            ->where('type', Reminder::TYPE_RECALL_6M)
            ->where('status', Reminder::STATUS_PENDING)
            ->first();

        $this->assertNotNull($recallReminder);

        // 3. Cancelling an appointment auto-cancels linked pending appointment_24h reminders
        $cancelStart = now('Asia/Manila')->addDays(9)->setTime(11, 0)->utc();
        $cancelRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $patientId,
                'dentist_user_id' => $associate->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => $cancelStart->toIso8601String(),
                'scheduled_end' => $cancelStart->copy()->addMinutes(45)->toIso8601String(),
                'status' => Appointment::STATUS_SCHEDULED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
            ])
            ->assertCreated();

        $cancelApptId = (string) $cancelRes->json('appointment.id');
        $linkedReminderId = (string) Str::uuid();

        $migrator->table('reminders')->insert([
            'id' => $linkedReminderId,
            'clinic_id' => $smilecare->id,
            'patient_id' => $patientId,
            'appointment_id' => $cancelApptId,
            'type' => Reminder::TYPE_APPOINTMENT_24H,
            'channel' => Reminder::CHANNEL_SMS,
            'scheduled_for' => $cancelStart->copy()->subHours(24),
            'status' => Reminder::STATUS_PENDING,
            'message' => '24h reminder',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/appointments/{$cancelApptId}/status", [
                'status' => Appointment::STATUS_CANCELLED,
            ])
            ->assertOk();

        $this->assertSame(
            Reminder::STATUS_CANCELLED,
            $migrator->table('reminders')->where('id', $linkedReminderId)->value('status'),
        );
    }

    public function test_inventory_low_stock_adjustment_notifies_active_owner(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $migrator->table('in_app_notifications')->where('clinic_id', $smilecare->id)->delete();

        $itemId = (string) $migrator->table('inventory_items')
            ->where('clinic_id', $smilecare->id)
            ->where('sku', 'GLV-NIT-M')
            ->value('id'); // seeded qty 18, reorder_level 6

        $ownerToken = $owner->createToken('owner')->plainTextToken;

        // Reduce stock from 18 to 5 (<= reorder_level 6)
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$itemId}/adjust", [
                'delta' => -13,
                'reason' => 'Operatory restock consumption',
            ])
            ->assertOk()
            ->assertJsonPath('item.quantity_on_hand', 5)
            ->assertJsonPath('item.is_low_stock', true);

        $alert = $migrator->table('in_app_notifications')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $owner->id)
            ->where('category', InAppNotification::CATEGORY_SYSTEM)
            ->first();

        $this->assertNotNull($alert);
        $this->assertSame('/app?tab=inventory', $alert->action_url);
        $this->assertStringContainsString('GLV-NIT-M', (string) $alert->body);
    }

    public function test_availability_slot_engine_respects_schedule_blocks_appointments_timezone_and_zero_phi(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        // Pick a Monday in the future: 2027-01-18 is a Monday
        $targetDate = '2027-01-18';
        $sundayDate = '2027-01-17';

        // Owner availability in DatabaseSeeder is Mon-Fri 09:00-18:00. Narrow to 09:00-12:00 for deterministic assertions.
        $migrator->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $owner->id)
            ->update([
                'availability_json' => json_encode([
                    ['day' => 'Mon', 'start' => '09:00', 'end' => '12:00'],
                ]),
            ]);

        $patientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Book an active appointment for owner at 09:30-10:15 Asia/Manila
        $migrator->table('appointments')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'patient_id' => $patientId,
            'dentist_user_id' => $owner->id,
            'chair_label' => 'Chair 1',
            'scheduled_start' => Carbon::createFromFormat('Y-m-d H:i', "{$targetDate} 09:30", 'Asia/Manila')->utc(),
            'scheduled_end' => Carbon::createFromFormat('Y-m-d H:i', "{$targetDate} 10:15", 'Asia/Manila')->utc(),
            'status' => Appointment::STATUS_SCHEDULED,
            'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
            'notes' => 'CONFIDENTIAL_PATIENT_PHI_NOTE',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Block 11:00-12:00 Asia/Manila clinic-wide
        $migrator->table('clinic_blocked_times')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'dentist_user_id' => null,
            'starts_at' => Carbon::createFromFormat('Y-m-d H:i', "{$targetDate} 11:00", 'Asia/Manila')->utc(),
            'ends_at' => Carbon::createFromFormat('Y-m-d H:i', "{$targetDate} 12:00", 'Asia/Manila')->utc(),
            'reason' => 'PRIVATE_STAFF_MEETING',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Query as authenticated patient (zero PHI allowed!)
        $patientToken = $patientUser->createToken('patient')->plainTextToken;
        $res = $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/appointments/available-slots?date={$targetDate}&dentist_user_id={$owner->id}&duration_minutes=30&step_minutes=30")
            ->assertOk()
            ->assertJsonPath('timezone', 'Asia/Manila')
            ->assertJsonPath('has_configured_schedule', true);

        // 09:00-09:30 is open; 09:30 & 10:00 overlap appt (09:30-10:15); 10:30-11:00 is open; 11:00 & 11:30 blocked!
        $localStarts = collect($res->json('slots'))->pluck('local_start')->all();
        $this->assertSame(['09:00', '10:30'], $localStarts);

        // Zero PHI leaked in response
        $rawBody = $res->getContent();
        $this->assertStringNotContainsString('Clarissa', (string) $rawBody);
        $this->assertStringNotContainsString('CONFIDENTIAL_PATIENT_PHI_NOTE', (string) $rawBody);
        $this->assertStringNotContainsString('PRIVATE_STAFF_MEETING', (string) $rawBody);

        // Sunday -> has_configured_schedule true, 0 slots
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/appointments/available-slots?date={$sundayDate}&dentist_user_id={$owner->id}")
            ->assertOk()
            ->assertJsonPath('has_configured_schedule', true)
            ->assertJsonCount(0, 'slots');

        // Timezone ?date= filtering: 07:30 PHT on 2027-01-19 = 2027-01-18 23:30 UTC!
        $earlyPhtStart = Carbon::createFromFormat('Y-m-d H:i', '2027-01-19 07:30', 'Asia/Manila')->utc();
        $earlyPhtEnd = $earlyPhtStart->copy()->addMinutes(30);
        $earlyApptId = (string) Str::uuid();

        $migrator->table('appointments')->insert([
            'id' => $earlyApptId,
            'clinic_id' => $smilecare->id,
            'patient_id' => $patientId,
            'dentist_user_id' => $owner->id,
            'chair_label' => 'Chair 1',
            'scheduled_start' => $earlyPhtStart,
            'scheduled_end' => $earlyPhtEnd,
            'status' => Appointment::STATUS_SCHEDULED,
            'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
            'notes' => 'Early PHT appointment',
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        $this->app['auth']->forgetGuards();
        $ownerToken = $owner->createToken('owner')->plainTextToken;

        // Must appear on 2027-01-19 (Asia/Manila), NOT on 2027-01-18
        $jan19Ids = collect(
            $this->withToken($ownerToken)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/appointments?date=2027-01-19')
                ->assertOk()
                ->json('data')
        )->pluck('id')->all();

        $jan18Ids = collect(
            $this->withToken($ownerToken)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/appointments?date=2027-01-18')
                ->assertOk()
                ->json('data')
        )->pluck('id')->all();

        $this->assertContains($earlyApptId, $jan19Ids);
        $this->assertNotContains($earlyApptId, $jan18Ids);
    }

    public function test_recurring_series_atomic_creation_conflict_rollback_cancellation_and_db_exclusion(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $patientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $ownerToken = $owner->createToken('owner')->plainTextToken;

        // 1. Create a 4-occurrence ortho series every 4 weeks starting 2027-02-01 10:00 PHT
        $firstStart = Carbon::createFromFormat('Y-m-d H:i', '2027-02-01 10:00', 'Asia/Manila')->utc();
        $firstEnd = $firstStart->copy()->addMinutes(45);

        $seriesRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments/series', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Ortho Bay 1',
                'scheduled_start' => $firstStart->toIso8601String(),
                'scheduled_end' => $firstEnd->toIso8601String(),
                'frequency' => 'weekly',
                'interval' => 4,
                'count' => 4,
                'notes' => 'Braces wire adjustment',
            ])
            ->assertCreated()
            ->assertJsonCount(4, 'data')
            ->assertJsonPath('recurrence_rule.frequency', 'weekly')
            ->assertJsonPath('recurrence_rule.interval', 4)
            ->assertJsonPath('recurrence_rule.count', 4)
            ->assertJsonPath('reminders_created', 4);

        $seriesId = (string) $seriesRes->json('appointment_series_id');
        $createdApptIds = collect($seriesRes->json('data'))->pluck('id')->all();
        $this->assertCount(4, $createdApptIds);

        // 2. Atomic conflict check: attempting a monthly series that collides with occurrence #1 must fail with 422 and create 0 rows
        $beforeCount = $migrator->table('appointments')->where('clinic_id', $smilecare->id)->count();

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments/series', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 2',
                'scheduled_start' => $firstStart->copy()->subWeeks(4)->toIso8601String(),
                'scheduled_end' => $firstEnd->copy()->subWeeks(4)->toIso8601String(),
                'frequency' => 'weekly',
                'interval' => 4,
                'count' => 3, // occurrence index 1 lands exactly on $firstStart!
                'notes' => 'Should fail atomically',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['occurrences.1']);

        $this->assertSame(
            $beforeCount,
            $migrator->table('appointments')->where('clinic_id', $smilecare->id)->count(),
            'Failed series creation must create zero appointments.',
        );

        // 3. PostgreSQL btree_gist exclusion constraint blocks direct overlapping active insert for same dentist
        $exclusionTriggered = false;
        try {
            $migrator->table('appointments')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 9',
                'scheduled_start' => $firstStart->copy()->addMinutes(15),
                'scheduled_end' => $firstEnd->copy()->addMinutes(15),
                'status' => Appointment::STATUS_SCHEDULED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        } catch (QueryException $e) {
            $exclusionTriggered = ($e->errorInfo[0] ?? '') === '23P01'
                || str_contains($e->getMessage(), 'appointments_no_overlapping_active_dentist_slot');
        }
        $this->assertTrue($exclusionTriggered, 'Expected PostgreSQL btree_gist exclusion constraint to prevent overlapping active dentist slot.');

        // 4. Mark first occurrence completed, then cancel future occurrences in series
        $migrator->table('appointments')
            ->where('id', $createdApptIds[0])
            ->update(['status' => Appointment::STATUS_COMPLETED]);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/appointments/series/{$seriesId}?scope=future")
            ->assertOk()
            ->assertJsonPath('cancelled_count', 3)
            ->assertJsonPath('cancelled_reminders_count', 3);

        // First occurrence remains completed, remaining 3 are cancelled
        $this->assertSame(
            Appointment::STATUS_COMPLETED,
            $migrator->table('appointments')->where('id', $createdApptIds[0])->value('status'),
        );
        foreach (array_slice($createdApptIds, 1) as $cancelledId) {
            $this->assertSame(
                Appointment::STATUS_CANCELLED,
                $migrator->table('appointments')->where('id', $cancelledId)->value('status'),
            );
        }
    }
}
