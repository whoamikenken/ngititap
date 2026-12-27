<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\CommissionPayout;
use App\Models\CommissionPayoutLine;
use App\Models\InAppNotification;
use App\Models\LabCase;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class CommissionAttributionAndPayoutsTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE in_app_notifications, lab_cases, commission_payout_lines, commission_payouts, clinic_sequences, clinic_procedures, treatment_items, treatment_plans, payments, invoice_items, invoices, appointments, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_commission_payouts_and_lines_enforce_postgresql_rls_as_ngititap_app(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();
        $smilecareDentist = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();

        $tenantContext = app(TenantContext::class);

        $payoutAId = $tenantContext->runInTransaction($smilecare, function () use ($smilecare, $smilecareDentist): string {
            $payout = CommissionPayout::query()->create([
                'clinic_id' => $smilecare->id,
                'dentist_user_id' => $smilecareDentist->id,
                'period_start' => '2026-12-01',
                'period_end' => '2026-12-31',
                'commission_rate_bps_snapshot' => 3500,
                'gross_collections_centavos' => 500_000,
                'lab_fee_deduction_centavos' => 0,
                'commission_centavos' => 175_000,
                'status' => CommissionPayout::STATUS_DRAFT,
            ]);
            CommissionPayoutLine::query()->create([
                'clinic_id' => $smilecare->id,
                'commission_payout_id' => $payout->id,
                'description' => 'SmileCare Line',
                'attributed_amount_centavos' => 500_000,
                'attribution_source' => CommissionPayoutLine::SOURCE_EXPLICIT_INVOICE,
            ]);

            return $payout->id;
        });

        $payoutBId = $tenantContext->runInTransaction($brighttooth, function () use ($brighttooth, $brighttoothOwner): string {
            $payout = CommissionPayout::query()->create([
                'clinic_id' => $brighttooth->id,
                'dentist_user_id' => $brighttoothOwner->id,
                'period_start' => '2026-12-01',
                'period_end' => '2026-12-31',
                'commission_rate_bps_snapshot' => 4000,
                'gross_collections_centavos' => 300_000,
                'lab_fee_deduction_centavos' => 0,
                'commission_centavos' => 120_000,
                'status' => CommissionPayout::STATUS_DRAFT,
            ]);
            CommissionPayoutLine::query()->create([
                'clinic_id' => $brighttooth->id,
                'commission_payout_id' => $payout->id,
                'description' => 'BrightTooth Line',
                'attributed_amount_centavos' => 300_000,
                'attribution_source' => CommissionPayoutLine::SOURCE_EXPLICIT_INVOICE,
            ]);

            return $payout->id;
        });

        // Without context, zero rows visible
        $this->assertSame(0, DB::table('commission_payouts')->count());
        $this->assertSame(0, DB::table('commission_payout_lines')->count());

        // Inside SmileCare, only payoutA and its line are visible
        $tenantContext->runInTransaction($smilecare, function () use ($payoutAId, $payoutBId): void {
            $visiblePayouts = DB::table('commission_payouts')->pluck('id')->all();
            $this->assertContains($payoutAId, $visiblePayouts);
            $this->assertNotContains($payoutBId, $visiblePayouts);
            $this->assertSame(1, DB::table('commission_payout_lines')->count());
        });

        // Cross-tenant INSERT blocked by RLS WITH CHECK
        $this->expectException(QueryException::class);
        $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothOwner): void {
            DB::table('commission_payouts')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'dentist_user_id' => $brighttoothOwner->id,
                'period_start' => '2026-12-01',
                'period_end' => '2026-12-31',
                'commission_rate_bps_snapshot' => 3000,
                'gross_collections_centavos' => 100_000,
                'lab_fee_deduction_centavos' => 0,
                'commission_centavos' => 30_000,
                'status' => 'draft',
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });
    }

    public function test_explicit_multi_provider_item_attribution_overrides_legacy_heuristic_and_conserves_centavos(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $dentist = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Clear seeded invoices/payments for clean period math
        DB::connection('pgsql_migrations')->statement('TRUNCATE TABLE payments, invoice_items, invoices CASCADE');

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Multi-provider invoice: Item 1 = 200,000 centavos (Owner), Item 2 = 300,000 centavos (Associate Dentist)
        $invRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'items' => [
                    [
                        'description' => 'Surgical Extraction',
                        'quantity' => 1,
                        'unit_price_centavos' => 200_000,
                        'dentist_user_id' => $owner->id,
                    ],
                    [
                        'description' => 'Ortho Braces Adjustment',
                        'quantity' => 1,
                        'unit_price_centavos' => 300_000,
                        'dentist_user_id' => $dentist->id,
                    ],
                ],
            ]);
        $invRes->assertCreated();
        $invoiceId = (string) $invRes->json('invoice.id');

        // Partial payment of 250,001 centavos (odd number to test largest-remainder centavo conservation!)
        // Owner weight = 2/5 -> 100,000.4 -> 100,000; Dentist weight = 3/5 -> 150,000.6 -> 150,001; sum = 250,001
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 250_001,
                'method' => 'cash',
                'paid_at' => '2026-12-15T10:00:00Z',
            ])
            ->assertCreated();

        $report = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/commissions?from=2026-12-01&to=2026-12-31');

        $report->assertOk();
        $rowsByUserId = collect($report->json('data'))->keyBy('user_id');

        $this->assertSame(100_000, $rowsByUserId[$owner->id]['gross_collections_centavos']);
        $this->assertSame(150_001, $rowsByUserId[$dentist->id]['gross_collections_centavos']);
        $this->assertSame(250_001, $report->json('totals.gross_collections_centavos'));
        $this->assertSame(0, $report->json('totals.unassigned_collections_centavos'));
    }

    public function test_immutable_commission_payout_lifecycle_lab_deduction_rbac_and_notifications(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $dentist = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $dentistToken = $dentist->createToken('dentist')->plainTextToken;
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Create receptionist for RBAC check
        $receptionist = User::query()->create([
            'name' => 'Maya Reception',
            'email' => 'maya.rec@smilecare.test',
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
        $receptionistToken = $receptionist->createToken('rec')->plainTextToken;

        // Clear seeded invoices/payments & lab cases
        DB::connection('pgsql_migrations')->statement('TRUNCATE TABLE lab_cases, payments, invoice_items, invoices CASCADE');

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Ensure dentist commission rate is 3500 bps (35%)
        DB::connection('pgsql_migrations')
            ->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $dentist->id)
            ->update(['commission_rate_bps' => 3500]);

        // Create explicitly attributed invoice (PHP 10,000.00 = 1,000,000 centavos) and pay in full
        $invRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'dentist_user_id' => $dentist->id,
                'items' => [
                    ['description' => 'Zirconia Crown', 'quantity' => 1, 'unit_price_centavos' => 1_000_000],
                ],
            ]);
        $invRes->assertCreated();
        $invoiceId = (string) $invRes->json('invoice.id');

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 1_000_000,
                'method' => 'bank_transfer',
                'paid_at' => '2026-12-10T09:00:00Z',
            ])
            ->assertCreated();

        // Add lab case fee of PHP 2,000.00 (200,000 centavos) for dentist in December 2026
        DB::connection('pgsql_migrations')->table('lab_cases')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $smilecare->id,
            'patient_id' => $patientId,
            'dentist_user_id' => $dentist->id,
            'lab_name' => 'Manila Precision Dental Lab',
            'case_type' => 'Zirconia Crown',
            'status' => LabCase::STATUS_DELIVERED,
            'delivered_at' => '2026-12-10 08:00:00+00',
            'lab_fee_centavos' => 200_000,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        // Receptionist blocked from viewing/creating payouts
        app('auth')->forgetGuards();
        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/commission-payouts')
            ->assertForbidden();

        // Associate dentist cannot create payout
        app('auth')->forgetGuards();
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reports/commission-payouts', [
                'dentist_user_id' => $dentist->id,
                'period_start' => '2026-12-01',
                'period_end' => '2026-12-31',
            ])
            ->assertForbidden();

        // Owner creates draft payout with lab fee deduction:
        // Gross = 1,000,000; Lab deduction = 200,000; Net = 800,000; 35% of 800,000 = 280,000
        app('auth')->forgetGuards();
        $draftRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reports/commission-payouts', [
                'dentist_user_id' => $dentist->id,
                'period_start' => '2026-12-01',
                'period_end' => '2026-12-31',
                'deduct_lab_fees' => true,
                'notes' => 'December 2026 associate settlement',
            ]);

        $draftRes->assertCreated()
            ->assertJsonPath('payout.status', CommissionPayout::STATUS_DRAFT)
            ->assertJsonPath('payout.commission_rate_bps_snapshot', 3500)
            ->assertJsonPath('payout.gross_collections_centavos', 1_000_000)
            ->assertJsonPath('payout.lab_fee_deduction_centavos', 200_000)
            ->assertJsonPath('payout.commission_centavos', 280_000)
            ->assertJsonCount(1, 'payout.lines');

        $payoutId = (string) $draftRes->json('payout.id');

        // Draft is NOT visible to associate dentist yet
        app('auth')->forgetGuards();
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/commission-payouts')
            ->assertOk()
            ->assertJsonCount(0, 'data');

        // Owner finalizes payout -> locks snapshot & notifies dentist
        app('auth')->forgetGuards();
        $finalized = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reports/commission-payouts/{$payoutId}/finalize");

        $finalized->assertOk()
            ->assertJsonPath('payout.status', CommissionPayout::STATUS_FINALIZED)
            ->assertJsonPath('payout.finalized_by_user_id', $owner->id);

        // Verify InAppNotification was created for dentist
        $notifExists = DB::connection('pgsql_migrations')
            ->table('in_app_notifications')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $dentist->id)
            ->where('category', InAppNotification::CATEGORY_SYSTEM)
            ->where('title', 'Commission Statement Finalized')
            ->exists();
        $this->assertTrue($notifExists);

        // Changing clinic_memberships.commission_rate_bps afterward MUST NOT mutate finalized payout
        DB::connection('pgsql_migrations')
            ->table('clinic_memberships')
            ->where('clinic_id', $smilecare->id)
            ->where('user_id', $dentist->id)
            ->update(['commission_rate_bps' => 5000]);

        // Associate dentist now sees their finalized statement with original locked 35% rate & 280,000 centavos
        app('auth')->forgetGuards();
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/reports/commission-payouts')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $payoutId)
            ->assertJsonPath('data.0.commission_rate_bps_snapshot', 3500)
            ->assertJsonPath('data.0.commission_centavos', 280_000);

        // Cannot archive a finalized payout (422)
        app('auth')->forgetGuards();
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/reports/commission-payouts/{$payoutId}")
            ->assertUnprocessable();

        // Owner marks finalized payout as paid
        $paidRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/reports/commission-payouts/{$payoutId}/mark-paid", [
                'payment_reference' => 'BPI-INSTAPAY-20261231-01',
            ]);

        $paidRes->assertOk()
            ->assertJsonPath('payout.status', CommissionPayout::STATUS_PAID)
            ->assertJsonPath('payout.payment_reference', 'BPI-INSTAPAY-20261231-01');

        // Creating another draft for a different period and soft-deleting it leaves tombstone in DB
        $otherDraft = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/reports/commission-payouts', [
                'dentist_user_id' => $dentist->id,
                'period_start' => '2026-11-01',
                'period_end' => '2026-11-30',
            ]);
        $otherDraft->assertCreated();
        $otherId = (string) $otherDraft->json('payout.id');

        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/reports/commission-payouts/{$otherId}")
            ->assertOk();

        $deletedAt = DB::connection('pgsql_migrations')
            ->table('commission_payouts')
            ->where('id', $otherId)
            ->value('deleted_at');
        $this->assertNotNull($deletedAt);
    }
}
