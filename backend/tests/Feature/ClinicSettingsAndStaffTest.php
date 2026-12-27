<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Tests\TestCase;

class ClinicSettingsAndStaffTest extends TestCase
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

    public function test_clinic_memberships_are_strictly_isolated_by_postgresql_rls_as_ngititap_app(): void
    {
        // Confirm runtime connection uses non-superuser, NOBYPASSRLS role
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $smilecareMembershipId = (string) $migrator->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('role', ClinicMembership::ROLE_OWNER)
            ->value('id');
        $brighttoothMembershipId = (string) $migrator->table('clinic_memberships')
            ->where('clinic_id', $brighttooth->id)
            ->where('role', ClinicMembership::ROLE_OWNER)
            ->value('id');

        // Without tenant context set, ngititap_app sees zero rows in clinic_memberships
        $this->assertSame(0, DB::table('clinic_memberships')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $smilecareMembershipIds = $migrator->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->pluck('id')
            ->all();

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareMembershipId, $smilecareMembershipIds, $brighttoothMembershipId): void {
            // Raw query builder bypassing Eloquent global scopes is still isolated by PostgreSQL RLS
            $ids = DB::table('clinic_memberships')->pluck('id')->all();
            $this->assertEqualsCanonicalizing($smilecareMembershipIds, $ids);
            $this->assertContains($smilecareMembershipId, $ids);
            $this->assertNotContains($brighttoothMembershipId, $ids);

            // Attempting to update or delete BrightTooth's membership affects 0 rows
            $this->assertSame(0, DB::table('clinic_memberships')
                ->where('id', $brighttoothMembershipId)
                ->update(['is_active' => false]));

            $this->assertSame(0, DB::table('clinic_memberships')
                ->where('id', $brighttoothMembershipId)
                ->delete());
        });

        // Attempting to INSERT a membership for BrightTooth inside SmileCare's transaction fails RLS WITH CHECK
        $insertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth): void {
                $outsider = User::query()->create([
                    'name' => 'Cross Tenant Staff',
                    'email' => 'crosstenant@example.test',
                    'password' => Hash::make('Password123!'),
                ]);

                DB::table('clinic_memberships')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'user_id' => $outsider->id,
                    'role' => ClinicMembership::ROLE_RECEPTIONIST,
                    'is_active' => true,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $insertBlocked = true;
        }
        $this->assertTrue($insertBlocked, 'PostgreSQL RLS WITH CHECK must block cross-tenant clinic_memberships INSERT.');

        // HTTP-level isolation: SmileCare owner cannot see or modify BrightTooth staff
        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $smilecareToken = $smilecareOwner->createToken('test')->plainTextToken;

        $staffList = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/staff')
            ->assertOk();

        $returnedIds = collect($staffList->json('data'))->pluck('id')->all();
        $this->assertContains($smilecareMembershipId, $returnedIds);
        $this->assertNotContains($brighttoothMembershipId, $returnedIds);

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$brighttoothMembershipId}", [
                'is_active' => false,
            ])
            ->assertNotFound();

        // BrightTooth's membership remains untouched
        $this->assertTrue((bool) $migrator->table('clinic_memberships')
            ->where('id', $brighttoothMembershipId)
            ->value('is_active'));

        // BrightTooth owner targeting SmileCare endpoints receives 403 Forbidden
        $this->app['auth']->forgetGuards();
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();
        $brighttoothToken = $brighttoothOwner->createToken('test')->plainTextToken;

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/settings')
            ->assertForbidden();

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/settings', ['name' => 'Hijacked Clinic'])
            ->assertForbidden();

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/staff')
            ->assertForbidden();

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Rogue Staff',
                'email' => 'rogue@smilecare.test',
                'role' => ClinicMembership::ROLE_RECEPTIONIST,
            ])
            ->assertForbidden();

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$smilecareMembershipId}", [
                'role' => ClinicMembership::ROLE_RECEPTIONIST,
            ])
            ->assertForbidden();
    }

    public function test_owner_can_view_and_update_clinic_settings_and_invalidate_landing_cache(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        // Warm public landing cache first
        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('clinic.name', 'SmileCare Dental Studio')
            ->assertJsonPath('clinic.default_tooth_notation', 'fdi');
        $this->assertTrue(Cache::has($smilecare->landingCacheKey()));

        // Read current settings
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/settings')
            ->assertOk()
            ->assertJsonPath('clinic.id', $smilecare->id)
            ->assertJsonPath('clinic.slug', 'smilecare')
            ->assertJsonPath('clinic.name', 'SmileCare Dental Studio')
            ->assertJsonPath('clinic.tax_status', 'non_vat')
            ->assertJsonPath('clinic.default_tooth_notation', 'fdi');

        // Reject invalid tax_status and default_tooth_notation
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/settings', [
                'tax_status' => 'exempt_invalid',
                'default_tooth_notation' => 'roman',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['tax_status', 'default_tooth_notation']);

        // Update clinic settings
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/settings', [
                'name' => 'SmileCare Premier Dental',
                'tax_status' => Clinic::TAX_STATUS_VAT_REGISTERED,
                'default_tooth_notation' => Clinic::TOOTH_NOTATION_UNIVERSAL,
            ])
            ->assertOk()
            ->assertJsonPath('clinic.name', 'SmileCare Premier Dental')
            ->assertJsonPath('clinic.tax_status', 'vat_registered')
            ->assertJsonPath('clinic.default_tooth_notation', 'universal');

        // Landing cache must be busted
        $this->assertFalse(Cache::has($smilecare->landingCacheKey()));

        // Audit log must record clinic.settings_updated
        $migrator = DB::connection('pgsql_migrations');
        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('actor_user_id', $owner->id)
            ->where('action', 'clinic.settings_updated')
            ->where('auditable_id', $smilecare->id)
            ->exists());

        // Fresh public landing reflects updated clinic name & default_tooth_notation
        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('clinic.name', 'SmileCare Premier Dental')
            ->assertJsonPath('clinic.default_tooth_notation', 'universal');
    }

    public function test_non_owners_receive_403_on_clinic_settings_and_staff_endpoints(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $migrator = DB::connection('pgsql_migrations');

        $ownerMembershipId = (string) $migrator->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('role', ClinicMembership::ROLE_OWNER)
            ->value('id');

        $nonOwnerRoles = [
            ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            ClinicMembership::ROLE_HYGIENIST,
            ClinicMembership::ROLE_RECEPTIONIST,
            ClinicMembership::ROLE_PATIENT,
        ];

        foreach ($nonOwnerRoles as $role) {
            $member = User::query()->create([
                'name' => "Test {$role}",
                'email' => "{$role}@smilecare.test",
                'phone' => '+63917111000'.random_int(0, 9),
                'password' => Hash::make('Password123!'),
            ]);

            $migrator->table('clinic_memberships')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'user_id' => $member->id,
                'role' => $role,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $this->app['auth']->forgetGuards();
            $token = $member->createToken("test-{$role}")->plainTextToken;

            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/clinic/settings')
                ->assertForbidden();

            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->patchJson('/api/v1/clinic/settings', [
                    'name' => 'Unauthorized Rename',
                ])
                ->assertForbidden();

            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/clinic/staff')
                ->assertForbidden();

            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->postJson('/api/v1/clinic/staff/invite', [
                    'name' => 'Should Fail',
                    'email' => "blocked-by-{$role}@smilecare.test",
                    'role' => ClinicMembership::ROLE_RECEPTIONIST,
                ])
                ->assertForbidden();

            $this->withToken($token)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->patchJson("/api/v1/clinic/staff/{$ownerMembershipId}", [
                    'role' => ClinicMembership::ROLE_RECEPTIONIST,
                ])
                ->assertForbidden();
        }
    }

    public function test_owner_can_invite_new_and_existing_staff_and_list_roster(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;
        $migrator = DB::connection('pgsql_migrations');

        // Seed a patient membership in smilecare to confirm GET /clinic/staff excludes patients
        $patientUser = User::query()->create([
            'name' => 'Patient Only',
            'email' => 'patient.only@smilecare.test',
            'password' => Hash::make('Password123!'),
        ]);
        $migrator->table('clinic_memberships')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'user_id' => $patientUser->id,
            'role' => ClinicMembership::ROLE_PATIENT,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // 1. Invite brand-new associate dentist without password -> auto-generates temporary password
        $inviteAutoRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Dr. Carla Lim, DMD',
                'email' => 'Dr.Carla@smilecare.test',
                'phone' => '09172223344',
                'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            ])
            ->assertCreated()
            ->assertJsonPath('user_created', true)
            ->assertJsonPath('reactivated', false)
            ->assertJsonPath('staff.role', ClinicMembership::ROLE_ASSOCIATE_DENTIST)
            ->assertJsonPath('staff.is_active', true)
            ->assertJsonPath('staff.user.email', 'dr.carla@smilecare.test')
            ->assertJsonPath('staff.user.phone', '+639172223344');

        $generatedPassword = $inviteAutoRes->json('temporary_password');
        $this->assertIsString($generatedPassword);
        $this->assertGreaterThanOrEqual(8, strlen($generatedPassword));

        // Audit log written for staff.invited
        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('action', 'staff.invited')
            ->where('auditable_id', $inviteAutoRes->json('staff.id'))
            ->exists());

        // Invited staff member can log in with the generated temporary password
        $this->postJson('/api/v1/auth/login', [
            'email' => 'dr.carla@smilecare.test',
            'password' => $generatedPassword,
        ])
            ->assertOk()
            ->assertJsonPath('memberships.0.clinic_slug', 'smilecare')
            ->assertJsonPath('memberships.0.role', ClinicMembership::ROLE_ASSOCIATE_DENTIST);

        // 2. Invite existing global user (BrightTooth owner) as visiting hygienist -> reuses user row
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Dr. Paolo Reyes',
                'email' => 'admin@brighttooth.com',
                'role' => ClinicMembership::ROLE_HYGIENIST,
            ])
            ->assertCreated()
            ->assertJsonPath('user_created', false)
            ->assertJsonPath('temporary_password', null)
            ->assertJsonPath('staff.role', ClinicMembership::ROLE_HYGIENIST);

        // Existing user's original password still works and login returns memberships for both clinics
        $multiClinicLogin = $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@brighttooth.com',
            'password' => 'password',
        ])->assertOk();

        $slugs = collect($multiClinicLogin->json('memberships'))->pluck('clinic_slug')->all();
        $this->assertContains('brighttooth', $slugs);
        $this->assertContains('smilecare', $slugs);

        // 3. Re-inviting an already active staff member returns 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Dr. Carla Lim, DMD',
                'email' => 'dr.carla@smilecare.test',
                'role' => ClinicMembership::ROLE_RECEPTIONIST,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['email']);

        // 4. Roster lists all staff (owner + seeded associate + 2 invited, excluding patient role)
        $roster = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/staff')
            ->assertOk()
            ->assertJsonPath('meta.total', 4)
            ->assertJsonPath('meta.active_count', 4)
            ->assertJsonPath('meta.active_owner_count', 1);

        $rosterEmails = collect($roster->json('data'))->pluck('user.email')->all();
        $this->assertContains('admin@smilecare.com', $rosterEmails);
        $this->assertContains('dentist@smilecare.com', $rosterEmails);
        $this->assertContains('dr.carla@smilecare.test', $rosterEmails);
        $this->assertContains('admin@brighttooth.com', $rosterEmails);
        $this->assertNotContains('patient.only@smilecare.test', $rosterEmails);
        $this->assertNotContains('patient@smilecare.com', $rosterEmails);
    }

    public function test_owner_can_change_staff_role_deactivate_reactivate_and_reinvite_inactive(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;
        $migrator = DB::connection('pgsql_migrations');

        $inviteRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Hannah Cruz',
                'email' => 'hannah@smilecare.test',
                'role' => ClinicMembership::ROLE_RECEPTIONIST,
                'password' => 'TempPass123!',
            ])
            ->assertCreated();

        $membershipId = (string) $inviteRes->json('staff.id');

        // 1. Update role: receptionist -> hygienist
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$membershipId}", [
                'role' => ClinicMembership::ROLE_HYGIENIST,
            ])
            ->assertOk()
            ->assertJsonPath('staff.role', ClinicMembership::ROLE_HYGIENIST)
            ->assertJsonPath('staff.is_active', true);

        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('auditable_id', $membershipId)
            ->where('action', 'staff.role_updated')
            ->exists());

        // 2. Deactivate staff member
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$membershipId}", [
                'is_active' => false,
            ])
            ->assertOk()
            ->assertJsonPath('staff.is_active', false);

        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('auditable_id', $membershipId)
            ->where('action', 'staff.deactivated')
            ->exists());

        // Roster includes both active and inactive staff (owner + seeded associate active, Hannah inactive)
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/staff')
            ->assertOk()
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.active_count', 2);

        // 3. Reactivate staff member
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$membershipId}", [
                'is_active' => true,
            ])
            ->assertOk()
            ->assertJsonPath('staff.is_active', true);

        $this->assertTrue($migrator->table('audit_logs')
            ->where('clinic_id', $smilecare->id)
            ->where('auditable_id', $membershipId)
            ->where('action', 'staff.reactivated')
            ->exists());

        // 4. Deactivate again, then re-invite via POST /staff/invite -> reactivates with new role
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$membershipId}", [
                'is_active' => false,
            ])
            ->assertOk();

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Hannah Cruz',
                'email' => 'hannah@smilecare.test',
                'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            ])
            ->assertCreated()
            ->assertJsonPath('reactivated', true)
            ->assertJsonPath('staff.id', $membershipId)
            ->assertJsonPath('staff.role', ClinicMembership::ROLE_ASSOCIATE_DENTIST)
            ->assertJsonPath('staff.is_active', true);
    }

    public function test_last_active_owner_cannot_be_demoted_or_deactivated(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;
        $migrator = DB::connection('pgsql_migrations');

        $ownerMembershipId = (string) $migrator->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $owner->id)
            ->value('id');

        // 1. Demoting the sole active owner -> 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$ownerMembershipId}", [
                'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['role']);

        // 2. Deactivating the sole active owner -> 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$ownerMembershipId}", [
                'is_active' => false,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['is_active']);

        // 3. Attempting both simultaneously -> 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$ownerMembershipId}", [
                'role' => ClinicMembership::ROLE_RECEPTIONIST,
                'is_active' => false,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['role', 'is_active']);

        // Owner membership remains active owner
        $ownerRow = $migrator->table('clinic_memberships')->where('id', $ownerMembershipId)->first();
        $this->assertSame(ClinicMembership::ROLE_OWNER, $ownerRow->role);
        $this->assertTrue((bool) $ownerRow->is_active);

        // 4. Invite a second owner -> now demoting/deactivating one owner succeeds
        $coOwnerRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/staff/invite', [
                'name' => 'Dr. Jose Bautista, DMD',
                'email' => 'coowner@smilecare.test',
                'role' => ClinicMembership::ROLE_OWNER,
            ])
            ->assertCreated();

        $coOwnerMembershipId = (string) $coOwnerRes->json('staff.id');

        // Demoting co-owner while Dr. Santos is still active owner succeeds
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$coOwnerMembershipId}", [
                'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            ])
            ->assertOk()
            ->assertJsonPath('staff.role', ClinicMembership::ROLE_ASSOCIATE_DENTIST)
            ->assertJsonPath('meta.active_owner_count', 1);

        // Promote co-owner back to owner, then deactivate Dr. Santos -> succeeds
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$coOwnerMembershipId}", [
                'role' => ClinicMembership::ROLE_OWNER,
            ])
            ->assertOk()
            ->assertJsonPath('meta.active_owner_count', 2);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$ownerMembershipId}", [
                'is_active' => false,
            ])
            ->assertOk()
            ->assertJsonPath('staff.is_active', false)
            ->assertJsonPath('meta.active_owner_count', 1);

        // Now co-owner is the sole active owner and cannot be deactivated or demoted
        $this->app['auth']->forgetGuards();
        $coOwner = User::query()->where('email', 'coowner@smilecare.test')->firstOrFail();
        $coOwnerToken = $coOwner->createToken('test-coowner')->plainTextToken;

        $this->withToken($coOwnerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$coOwnerMembershipId}", [
                'is_active' => false,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['is_active']);

        $this->withToken($coOwnerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/staff/{$coOwnerMembershipId}", [
                'role' => ClinicMembership::ROLE_HYGIENIST,
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['role']);
    }

    public function test_owner_can_update_full_landing_builder_fields(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        $this->getJson('/api/v1/clinics/smilecare/landing')->assertOk();
        $this->assertTrue(Cache::has($smilecare->landingCacheKey()));

        // Reject invalid template token with 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'theme_tokens' => [
                    'template' => 'unallowlisted_template',
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['theme_tokens.template']);

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'theme_tokens' => [
                    'primary' => '#1D4ED8',
                    'accent' => '#38BDF8',
                    'font' => 'alata-instrument',
                    'template' => 'cosmetic_aesthetic',
                ],
                'hero_title' => 'Boutique Dental Wellness in BGC',
                'hero_subtitle' => 'Comprehensive digital dentistry for adults and children.',
                'about_text' => 'Founded by PRC-licensed specialists with 15+ years of clinical experience.',
                'services_json' => [
                    [
                        'name' => 'Digital Smile Design',
                        'description' => 'Custom porcelain veneers and aesthetic planning.',
                        'duration_minutes' => 90,
                    ],
                ],
                'clinic_hours_json' => [
                    ['day' => 'Mon - Sat', 'hours' => '08:30 AM - 05:30 PM'],
                ],
                'contact_info_json' => [
                    'phone' => '+639179998877',
                    'email' => 'concierge@smilecare.test',
                    'address' => 'High Street South, BGC, Taguig City',
                ],
                'show_doctors_section' => false,
            ])
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'cosmetic_aesthetic')
            ->assertJsonPath('landing.hero_title', 'Boutique Dental Wellness in BGC')
            ->assertJsonPath('landing.show_doctors_section', false)
            ->assertJsonPath('landing.services.0.name', 'Digital Smile Design')
            ->assertJsonPath('landing.clinic_hours.0.day', 'Mon - Sat')
            ->assertJsonPath('landing.contact_info.email', 'concierge@smilecare.test');

        $this->assertFalse(Cache::has($smilecare->landingCacheKey()));

        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.font', 'alata-instrument')
            ->assertJsonPath('landing.theme_tokens.template', 'cosmetic_aesthetic')
            ->assertJsonPath('landing.about_text', 'Founded by PRC-licensed specialists with 15+ years of clinical experience.')
            ->assertJsonPath('landing.show_doctors_section', false);

        // Switching font and template via partial patch preserves hex colors and busts cache
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson('/api/v1/clinic/landing-config', [
                'theme_tokens' => [
                    'font' => 'lora',
                    'template' => 'classic',
                ],
            ])
            ->assertOk()
            ->assertJsonPath('landing.theme_tokens.primary', '#1D4ED8')
            ->assertJsonPath('landing.theme_tokens.accent', '#38BDF8')
            ->assertJsonPath('landing.theme_tokens.font', 'lora')
            ->assertJsonPath('landing.theme_tokens.template', 'classic');

        $this->assertFalse(Cache::has($smilecare->landingCacheKey()));
    }

    public function test_owner_can_upload_and_reset_clinic_logo_and_public_endpoint_serves_it(): void
    {
        Storage::fake('public');

        $ownerToken = (string) $this->postJson('/api/v1/auth/login', [
            'email' => 'admin@smilecare.com',
            'password' => 'password',
        ])->assertOk()->json('token');

        $dentistToken = (string) $this->postJson('/api/v1/auth/login', [
            'email' => 'dentist@smilecare.com',
            'password' => 'password',
        ])->assertOk()->json('token');

        // 1x1 transparent PNG payload
        $pngBytes = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=');
        $file = UploadedFile::fake()->createWithContent('clinic-logo.png', $pngBytes);

        // Non-owner cannot upload clinic logo
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post('/api/v1/clinic/logo', ['logo' => $file], ['Accept' => 'application/json'])
            ->assertForbidden();

        // Reset cached Sanctum guard before switching to owner token in the same test
        $this->app->make('auth')->forgetGuards();

        // Owner uploads clinic logo
        $uploadRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->post('/api/v1/clinic/logo', ['logo' => $file], ['Accept' => 'application/json'])
            ->assertOk();

        $logoUrl = (string) $uploadRes->json('logo_url');
        $this->assertStringStartsWith('/api/v1/clinics/smilecare/logo?v=', $logoUrl);
        $this->assertSame($logoUrl, $uploadRes->json('clinic.logo_url'));

        // Public landing endpoint exposes logo_url & public logo endpoint serves PNG
        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('clinic.logo_url', $logoUrl);

        $this->get('/api/v1/clinics/smilecare/logo')
            ->assertOk()
            ->assertHeader('Content-Type', 'image/png');

        // BrightTooth does NOT have SmileCare's logo (tenant isolation)
        $this->getJson('/api/v1/clinics/brighttooth/landing')
            ->assertOk()
            ->assertJsonPath('clinic.logo_url', null);

        $this->get('/api/v1/clinics/brighttooth/logo')
            ->assertNotFound();

        // Owner resets clinic logo back to default
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson('/api/v1/clinic/logo')
            ->assertOk()
            ->assertJsonPath('logo_url', null)
            ->assertJsonPath('clinic.logo_url', null);

        $this->get('/api/v1/clinics/smilecare/logo')
            ->assertNotFound();
    }
}
