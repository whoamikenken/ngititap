<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\ClinicProcedure;
use App\Models\ClinicSequence;
use App\Models\Invoice;
use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class ProcedureCatalogAndTreatmentBridgeTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE commission_payout_lines, commission_payouts, clinic_sequences, clinic_procedures, treatment_items, treatment_plans, payments, invoice_items, invoices, appointments, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_clinic_procedures_and_sequences_enforce_postgresql_rls_as_ngititap_app(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );
        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $brighttooth = Clinic::query()->where('slug', 'brighttooth')->firstOrFail();
        $tenantContext = app(TenantContext::class);

        // Seed procedures and sequences in both clinics via tenant-scoped transactions
        $procAId = $tenantContext->runInTransaction($smilecare, function () use ($smilecare): string {
            $proc = ClinicProcedure::query()->create([
                'clinic_id' => $smilecare->id,
                'code' => 'D1110',
                'name' => 'SmileCare Oral Prophylaxis',
                'category' => 'Preventive & Hygiene',
                'default_price_centavos' => 150_000,
                'default_duration_minutes' => 45,
                'is_active' => true,
            ]);
            ClinicSequence::nextValue($smilecare->id, 'invoice:2026');

            return $proc->id;
        });

        $procBId = $tenantContext->runInTransaction($brighttooth, function () use ($brighttooth): string {
            $proc = ClinicProcedure::query()->create([
                'clinic_id' => $brighttooth->id,
                'code' => 'D8080',
                'name' => 'BrightTooth Braces Adjustment',
                'category' => 'Orthodontics',
                'default_price_centavos' => 250_000,
                'default_duration_minutes' => 30,
                'is_active' => true,
            ]);
            ClinicSequence::nextValue($brighttooth->id, 'invoice:2026');

            return $proc->id;
        });

        // Without tenant context, raw SELECT as ngititap_app returns 0 rows
        $this->assertSame(0, DB::table('clinic_procedures')->count());
        $this->assertSame(0, DB::table('clinic_sequences')->count());

        // Inside SmileCare context, BrightTooth records are completely invisible
        $tenantContext->runInTransaction($smilecare, function () use ($procAId, $procBId): void {
            $visibleIds = DB::table('clinic_procedures')->pluck('id')->all();
            $this->assertContains($procAId, $visibleIds);
            $this->assertNotContains($procBId, $visibleIds);

            $seqRows = DB::table('clinic_sequences')->get();
            $this->assertCount(1, $seqRows);
        });

        // Cross-tenant INSERT with wrong clinic_id fails PostgreSQL RLS WITH CHECK
        $this->expectException(QueryException::class);
        $tenantContext->runInTransaction($smilecare, function () use ($brighttooth): void {
            DB::table('clinic_procedures')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $brighttooth->id,
                'code' => 'EVIL1',
                'name' => 'Cross-Tenant Injection',
                'category' => 'General Dentistry',
                'default_price_centavos' => 10_000,
                'default_duration_minutes' => 30,
                'is_vat_exempt_eligible' => false,
                'is_public_on_landing' => false,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });
    }

    public function test_procedure_catalog_crud_rbac_soft_delete_and_landing_projection(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('owner')->plainTextToken;

        $dentist = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();
        $dentistToken = $dentist->createToken('dentist')->plainTextToken;

        $patientUser = User::query()->where('email', 'patient@smilecare.com')->firstOrFail();
        $patientToken = $patientUser->createToken('patient')->plainTextToken;

        // Owner creates a public procedure
        $created = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/procedures', [
                'code' => 'd1110',
                'name' => 'Ultrasonic Oral Prophylaxis',
                'category' => 'Preventive & Hygiene',
                'description' => 'Complete scaling & polishing.',
                'default_price_centavos' => 180_000,
                'default_duration_minutes' => 45,
                'is_vat_exempt_eligible' => true,
                'is_public_on_landing' => true,
            ]);

        $created->assertCreated()
            ->assertJsonPath('procedure.code', 'D1110')
            ->assertJsonPath('procedure.default_price_centavos', 180_000)
            ->assertJsonPath('procedure.is_public_on_landing', true);

        $procId = (string) $created->json('procedure.id');

        // Duplicate code in same clinic rejected with 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/procedures', [
                'code' => 'D1110',
                'name' => 'Duplicate Code Service',
                'default_price_centavos' => 100_000,
            ])
            ->assertUnprocessable();

        // Associate dentist can read catalog, cannot create/update/delete
        app('auth')->forgetGuards();
        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/procedures')
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $this->withToken($dentistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/clinic/procedures', [
                'name' => 'Unauthorized Procedure',
                'default_price_centavos' => 50_000,
            ])
            ->assertForbidden();

        // Patient gets 403
        app('auth')->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/clinic/procedures')
            ->assertForbidden();

        // Public landing projects public procedures
        app('auth')->forgetGuards();
        $this->getJson('/api/v1/clinics/smilecare/landing')
            ->assertOk()
            ->assertJsonPath('landing.services.0.name', 'Ultrasonic Oral Prophylaxis')
            ->assertJsonPath('landing.services.0.default_price_centavos', 180_000);

        // Owner updates procedure
        app('auth')->forgetGuards();
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/clinic/procedures/{$procId}", [
                'default_price_centavos' => 200_000,
                'is_public_on_landing' => false,
            ])
            ->assertOk()
            ->assertJsonPath('procedure.default_price_centavos', 200_000)
            ->assertJsonPath('procedure.is_public_on_landing', false);

        // Owner archives (soft-deletes) procedure; row remains in DB with deleted_at set
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/clinic/procedures/{$procId}")
            ->assertOk();

        $deletedAt = DB::connection('pgsql_migrations')
            ->table('clinic_procedures')
            ->where('id', $procId)
            ->value('deleted_at');
        $this->assertNotNull($deletedAt);
    }

    public function test_treatment_plan_to_invoice_bridge_prevents_double_billing_and_uses_atomic_sequences_and_idempotency(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $ownerToken = $owner->createToken('owner')->plainTextToken;
        $dentist = User::query()->where('email', 'dentist@smilecare.com')->firstOrFail();

        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        // Create receptionist to confirm front-desk staff can convert completed plan items to invoice
        $receptionist = User::query()->create([
            'name' => 'Grace FrontDesk',
            'email' => 'reception@smilecare.test',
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
        $receptionistToken = $receptionist->createToken('reception')->plainTextToken;

        // Create treatment plan with 2 completed items and 1 planned item
        $planRes = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans", [
                'title' => 'Restorative Phase 1',
                'status' => TreatmentPlan::STATUS_APPROVED,
                'items' => [
                    [
                        'phase_number' => 1,
                        'tooth_fdi' => 16,
                        'procedure_code' => 'D2391',
                        'description' => 'Composite Restoration',
                        'estimated_cost_centavos' => 250_000,
                        'status' => TreatmentItem::STATUS_COMPLETED,
                    ],
                    [
                        'phase_number' => 1,
                        'description' => 'Periapical X-Ray',
                        'estimated_cost_centavos' => 50_000,
                        'status' => TreatmentItem::STATUS_COMPLETED,
                    ],
                    [
                        'phase_number' => 2,
                        'description' => 'Crown Prep (Pending)',
                        'estimated_cost_centavos' => 800_000,
                        'status' => TreatmentItem::STATUS_PLANNED,
                    ],
                ],
            ]);

        $planRes->assertCreated();
        $planId = (string) $planRes->json('treatment_plan.id');

        // Convert completed items to SC/PWD invoice with X-Idempotency-Key
        app('auth')->forgetGuards();
        $idempKey = 'bridge-inv-'.Str::uuid();
        $bridgePayload = [
            'dentist_user_id' => $dentist->id,
            'is_senior_or_pwd' => true,
            'senior_pwd_id_number' => 'OSCA-2026-9911',
        ];

        $bridge1 = $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $idempKey)
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/create-invoice", $bridgePayload);

        // Subtotal = 300,000; non_vat SC/PWD 20% discount = 60,000; Total = 240,000
        $bridge1->assertCreated()
            ->assertJsonPath('invoice.treatment_plan_id', $planId)
            ->assertJsonPath('invoice.dentist_user_id', $dentist->id)
            ->assertJsonPath('invoice.subtotal_centavos', 300_000)
            ->assertJsonPath('invoice.discount_centavos', 60_000)
            ->assertJsonPath('invoice.total_centavos', 240_000)
            ->assertJsonCount(2, 'invoice.items')
            ->assertJsonCount(2, 'billed_item_ids');

        $invoiceId = (string) $bridge1->json('invoice.id');
        $billedIds = $bridge1->json('billed_item_ids');

        // Replaying same idempotency key returns identical invoice without double-billing
        $bridgeReplay = $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $idempKey)
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/create-invoice", $bridgePayload);

        $bridgeReplay->assertCreated()
            ->assertHeader('X-Idempotency-Replayed', 'true')
            ->assertJsonPath('invoice.id', $invoiceId);

        // Calling again with a NEW key must fail with 422 (no unbilled completed items left!)
        $this->flushHeaders();
        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/create-invoice", [
                'item_ids' => $billedIds,
            ])
            ->assertUnprocessable();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/create-invoice", [])
            ->assertUnprocessable();

        // Confirm atomic clinic_sequences row was created & incremented for invoice numbering
        $seqValue = DB::connection('pgsql_migrations')
            ->table('clinic_sequences')
            ->where('clinic_id', $smilecare->id)
            ->where('sequence_key', 'invoice:'.now()->format('Y'))
            ->value('current_value');
        $this->assertGreaterThanOrEqual(1, (int) $seqValue);

        // Create another invoice via POST /invoices with X-Idempotency-Key and confirm sequence increments atomically
        app('auth')->forgetGuards();
        $this->flushHeaders();
        $invKey = 'inv-seq-'.Str::uuid();
        $secondInv = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $invKey)
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'dentist_user_id' => $dentist->id,
                'items' => [
                    ['description' => 'Consultation', 'quantity' => 1, 'unit_price_centavos' => 50_000],
                ],
            ]);
        $secondInv->assertCreated();
        $this->assertNotSame($bridge1->json('invoice.invoice_number'), $secondInv->json('invoice.invoice_number'));

        $secondInvReplay = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $invKey)
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'dentist_user_id' => $dentist->id,
                'items' => [
                    ['description' => 'Consultation', 'quantity' => 1, 'unit_price_centavos' => 50_000],
                ],
            ]);
        $secondInvReplay->assertCreated()
            ->assertHeader('X-Idempotency-Replayed', 'true')
            ->assertJsonPath('invoice.id', $secondInv->json('invoice.id'));

        $seqAfter = DB::connection('pgsql_migrations')
            ->table('clinic_sequences')
            ->where('clinic_id', $smilecare->id)
            ->where('sequence_key', 'invoice:'.now()->format('Y'))
            ->value('current_value');
        $this->assertSame(((int) $seqValue) + 1, (int) $seqAfter);

        // Test idempotency on POST /invoices/{id}/payments & POST /invoices/{id}/official-receipt
        app('auth')->forgetGuards();
        $this->flushHeaders();
        $payKey = 'pay-'.Str::uuid();
        $pay1 = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $payKey)
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 240_000,
                'method' => 'gcash',
                'reference_number' => 'GC-7788',
            ]);
        $pay1->assertCreated()->assertJsonPath('invoice.status', Invoice::STATUS_PAID);

        $payReplay = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $payKey)
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 240_000,
                'method' => 'gcash',
                'reference_number' => 'GC-7788',
            ]);
        $payReplay->assertCreated()
            ->assertHeader('X-Idempotency-Replayed', 'true')
            ->assertJsonPath('payment.id', $pay1->json('payment.id'));

        $orKey = 'or-'.Str::uuid();
        $or1 = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $orKey)
            ->postJson("/api/v1/invoices/{$invoiceId}/official-receipt");
        $or1->assertOk();
        $orNumber = (string) $or1->json('official_receipt_number');
        $this->assertStringStartsWith('OR-'.now()->format('Y').'-', $orNumber);

        $orReplay = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->withHeader('X-Idempotency-Key', $orKey)
            ->postJson("/api/v1/invoices/{$invoiceId}/official-receipt");
        $orReplay->assertOk()
            ->assertHeader('X-Idempotency-Replayed', 'true')
            ->assertJsonPath('official_receipt_number', $orNumber);

        $orSeqValue = DB::connection('pgsql_migrations')
            ->table('clinic_sequences')
            ->where('clinic_id', $smilecare->id)
            ->where('sequence_key', 'or:'.now()->format('Y'))
            ->value('current_value');
        $this->assertGreaterThanOrEqual(1, (int) $orSeqValue);
    }
}
