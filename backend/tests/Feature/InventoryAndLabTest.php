<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\InventoryItem;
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

class InventoryAndLabTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE lab_cases, inventory_items, appointments, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_database_seeder_populates_idempotent_smilecare_inventory_and_lab_cases(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Run seeder a second time to verify idempotency (updateOrCreate must never duplicate)
        (new DatabaseSeeder)->run();

        $migrator = DB::connection('pgsql_migrations');
        $inventoryItems = $migrator->table('inventory_items')
            ->where('clinic_id', $smilecare->id)
            ->whereNull('deleted_at')
            ->get();

        $this->assertCount(3, $inventoryItems);

        $compositeSyringe = $inventoryItems->firstWhere('sku', 'COMP-A2-SYR');
        $this->assertNotNull($compositeSyringe);
        $this->assertSame(2, (int) $compositeSyringe->quantity_on_hand);
        $this->assertSame(5, (int) $compositeSyringe->reorder_level);

        $labCases = $migrator->table('lab_cases')
            ->where('clinic_id', $smilecare->id)
            ->whereNull('deleted_at')
            ->get();

        $this->assertCount(2, $labCases);
    }

    public function test_inventory_and_lab_cases_rls_isolation_as_ngititap_app(): void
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

        // Start from clean inventory_items and lab_cases for exact RLS assertions
        $migrator->statement('TRUNCATE TABLE lab_cases, inventory_items RESTART IDENTITY CASCADE');

        $smilecarePatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->value('id');
        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->value('id');

        $smilecareOwner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();

        $smilecareItemId = (string) Str::uuid();
        $brighttoothItemId = (string) Str::uuid();

        $migrator->table('inventory_items')->insert([
            [
                'id' => $smilecareItemId,
                'clinic_id' => $smilecare->id,
                'sku' => 'SC-RLS-01',
                'name' => 'SmileCare Composite',
                'category' => InventoryItem::CATEGORY_CONSUMABLE,
                'unit' => 'syringe',
                'quantity_on_hand' => 3,
                'reorder_level' => 5,
                'unit_cost_centavos' => 150000,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothItemId,
                'clinic_id' => $brighttooth->id,
                'sku' => 'BT-RLS-01',
                'name' => 'BrightTooth Brackets',
                'category' => InventoryItem::CATEGORY_ORTHODONTIC,
                'unit' => 'pack',
                'quantity_on_hand' => 12,
                'reorder_level' => 4,
                'unit_cost_centavos' => 280000,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $smilecareCaseId = (string) Str::uuid();
        $brighttoothCaseId = (string) Str::uuid();

        $migrator->table('lab_cases')->insert([
            [
                'id' => $smilecareCaseId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'dentist_user_id' => $smilecareOwner->id,
                'lab_name' => 'SmileCare Lab',
                'case_type' => 'Zirconia Crown',
                'tooth_fdi' => 16,
                'shade' => 'A2',
                'status' => LabCase::STATUS_ORDERED,
                'lab_fee_centavos' => 550000,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothCaseId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'dentist_user_id' => $brighttoothOwner->id,
                'lab_name' => 'BrightTooth Ortho Lab',
                'case_type' => 'Clear Aligner',
                'tooth_fdi' => null,
                'shade' => null,
                'status' => LabCase::STATUS_IN_PRODUCTION,
                'lab_fee_centavos' => 950000,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context set, ngititap_app sees 0 rows in both tables
        $this->assertSame(0, DB::table('inventory_items')->count());
        $this->assertSame(0, DB::table('lab_cases')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction($smilecare, function () use (
            $smilecareItemId,
            $brighttoothItemId,
            $smilecareCaseId,
            $brighttoothCaseId,
        ): void {
            // Raw query builder (bypassing Eloquent Global Scopes) strictly isolated by PostgreSQL RLS
            $this->assertSame([$smilecareItemId], DB::table('inventory_items')->pluck('id')->all());
            $this->assertSame([$smilecareItemId], InventoryItem::query()->pluck('id')->all());

            $this->assertSame([$smilecareCaseId], DB::table('lab_cases')->pluck('id')->all());
            $this->assertSame([$smilecareCaseId], LabCase::query()->pluck('id')->all());

            // Cross-tenant updates/deletes affect 0 rows
            $this->assertSame(
                0,
                DB::table('inventory_items')->where('id', $brighttoothItemId)->update(['name' => 'Tampered'])
            );
            $this->assertSame(
                0,
                DB::table('inventory_items')->where('id', $brighttoothItemId)->delete()
            );
            $this->assertSame(
                0,
                DB::table('lab_cases')->where('id', $brighttoothCaseId)->update(['lab_name' => 'Tampered'])
            );
            $this->assertSame(
                0,
                DB::table('lab_cases')->where('id', $brighttoothCaseId)->delete()
            );
        });

        // Cross-tenant INSERT into inventory_items while in SmileCare context fails WITH CHECK RLS
        $inventoryInsertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth): void {
                DB::table('inventory_items')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'name' => 'Injected Item',
                    'category' => InventoryItem::CATEGORY_OTHER,
                    'unit' => 'pcs',
                    'quantity_on_hand' => 1,
                    'reorder_level' => 1,
                    'unit_cost_centavos' => 1000,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $inventoryInsertBlocked = true;
        }
        $this->assertTrue($inventoryInsertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant inventory_items insert.');

        // Cross-tenant INSERT into lab_cases while in SmileCare context fails WITH CHECK RLS
        $labInsertBlocked = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId): void {
                DB::table('lab_cases')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'lab_name' => 'Injected Lab',
                    'case_type' => 'Crown',
                    'status' => LabCase::STATUS_ORDERED,
                    'lab_fee_centavos' => 1000,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $labInsertBlocked = true;
        }
        $this->assertTrue($labInsertBlocked, 'Expected PostgreSQL RLS WITH CHECK to block cross-tenant lab_cases insert.');

        // HTTP API tenant isolation checks
        $token = $smilecareOwner->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/inventory')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $smilecareItemId);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/inventory/{$brighttoothItemId}")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/inventory/{$brighttoothItemId}", ['name' => 'Cross-tenant hijack'])
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$brighttoothItemId}/adjust", ['delta' => -1, 'reason' => 'Cross-tenant test'])
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/inventory/{$brighttoothItemId}")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/lab-cases')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $smilecareCaseId);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/lab-cases/{$brighttoothCaseId}")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$brighttoothCaseId}", ['notes' => 'Hijack'])
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$brighttoothCaseId}/status", ['status' => 'received'])
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/lab-cases/{$brighttoothCaseId}")
            ->assertNotFound();
    }

    public function test_inventory_crud_stock_adjustment_negative_guard_filters_soft_delete_and_audit_logs(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        // Seeded SmileCare inventory: 3 items, 1 low-stock (qty=2, reorder=5), total value = 2*185000 + 18*32000 + 8*245000 = 2906000
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/inventory')
            ->assertOk()
            ->assertJsonCount(3, 'data')
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.low_stock_count', 1)
            ->assertJsonPath('meta.total_value_centavos', 2906000);

        // low_stock=true returns only the seeded low-stock composite syringe
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/inventory?low_stock=true')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.sku', 'COMP-A2-SYR')
            ->assertJsonPath('data.0.is_low_stock', true);

        // low_stock=false returns the 2 well-stocked items
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/inventory?low_stock=false')
            ->assertOk()
            ->assertJsonCount(2, 'data');

        // category & search filters
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/inventory?category=medication&q=Articaine')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.sku', 'MED-ART-4P');

        // Create a new inventory item
        $created = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/inventory', [
                'sku' => 'IMP-TIT-40',
                'name' => 'Titanium Implant Fixture 4.0x10mm',
                'category' => 'implant',
                'unit' => 'pcs',
                'quantity_on_hand' => 4,
                'reorder_level' => 2,
                'unit_cost_centavos' => 950000,
                'supplier_name' => 'Osstem PH',
                'expires_at' => '2029-12-31',
                'notes' => 'Sterile double-packaged fixture',
            ]);

        $created->assertCreated()
            ->assertJsonPath('item.sku', 'IMP-TIT-40')
            ->assertJsonPath('item.quantity_on_hand', 4)
            ->assertJsonPath('item.is_low_stock', false)
            ->assertJsonPath('item.total_value_centavos', 3800000);

        $itemId = (string) $created->json('item.id');

        // Update metadata & reorder threshold
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/inventory/{$itemId}", [
                'reorder_level' => 3,
                'supplier_name' => 'Osstem Philippines Inc.',
            ])
            ->assertOk()
            ->assertJsonPath('item.reorder_level', 3)
            ->assertJsonPath('item.supplier_name', 'Osstem Philippines Inc.');

        // Stock adjustment: reject zero delta (422)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$itemId}/adjust", [
                'delta' => 0,
                'reason' => 'No-op adjustment',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['delta']);

        // Stock adjustment: reject negative resulting stock (4 - 5 = -1 => 422)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$itemId}/adjust", [
                'delta' => -5,
                'reason' => 'Over-deduction test',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['delta']);

        // Stock adjustment: consume 2 units (4 -> 2, now <= reorder_level 3 => is_low_stock = true)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$itemId}/adjust", [
                'delta' => -2,
                'reason' => 'Used in Chair 1 implant surgery',
            ])
            ->assertOk()
            ->assertJsonPath('item.quantity_on_hand', 2)
            ->assertJsonPath('item.is_low_stock', true);

        // Stock adjustment: restock +5 units (2 -> 7, is_low_stock = false)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$itemId}/adjust", [
                'delta' => 5,
                'reason' => 'PO-2026-014 supplier delivery',
            ])
            ->assertOk()
            ->assertJsonPath('item.quantity_on_hand', 7)
            ->assertJsonPath('item.is_low_stock', false);

        // Soft-delete (NEVER hard-delete)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/inventory/{$itemId}")
            ->assertOk();

        $row = DB::connection('pgsql_migrations')
            ->table('inventory_items')
            ->where('id', $itemId)
            ->first();
        $this->assertNotNull($row);
        $this->assertNotNull($row->deleted_at);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/inventory/{$itemId}")
            ->assertNotFound();

        // Verify immutable audit_logs recorded every lifecycle event & adjustment before/after
        $audits = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $itemId)
            ->orderBy('created_at')
            ->get();

        $actions = $audits->pluck('action')->all();
        $this->assertContains('inventory_item.created', $actions);
        $this->assertContains('inventory_item.updated', $actions);
        $this->assertContains('inventory_item.archived', $actions);

        $adjustAudits = $audits->where('action', 'inventory_item.adjusted')->values();
        $this->assertCount(2, $adjustAudits);

        $firstAdjustMeta = json_decode((string) $adjustAudits[0]->metadata_json, true);
        $this->assertSame(-2, $firstAdjustMeta['delta']);
        $this->assertSame(4, $firstAdjustMeta['quantity_before']);
        $this->assertSame(2, $firstAdjustMeta['quantity_after']);
        $this->assertSame('Used in Chair 1 implant surgery', $firstAdjustMeta['reason']);
    }

    public function test_lab_cases_crud_status_transitions_overdue_count_soft_delete_and_audit_logs(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $brighttoothPatientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('first_name', 'Rafael')
            ->value('id');

        // Cross-tenant patient_id must be rejected on creation (RLS prevents cross-clinic linking)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/lab-cases', [
                'patient_id' => $brighttoothPatientId,
                'lab_name' => 'Precision Dental Lab',
                'case_type' => 'Zirconia Crown',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['patient_id']);

        // Create an overdue lab case (due 2 days ago, status ordered)
        $created = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/lab-cases', [
                'patient_id' => $patientId,
                'dentist_user_id' => $owner->id,
                'lab_name' => 'Manila Ceramics Dental Lab',
                'case_type' => 'Implant Abutment',
                'tooth_fdi' => 26,
                'shade' => 'A1',
                'sent_at' => now()->subDays(6)->toIso8601String(),
                'due_at' => now()->subDays(2)->toIso8601String(),
                'lab_fee_centavos' => 820000,
                'notes' => 'Custom titanium abutment + crown',
            ]);

        $created->assertCreated()
            ->assertJsonPath('lab_case.status', 'ordered')
            ->assertJsonPath('lab_case.tooth_fdi', 26)
            ->assertJsonPath('lab_case.notation.universal', '14')
            ->assertJsonPath('lab_case.is_overdue', true)
            ->assertJsonPath('lab_case.patient.first_name', 'Clarissa')
            ->assertJsonPath('lab_case.dentist.id', $owner->id);

        $caseId = (string) $created->json('lab_case.id');

        // Listing returns 3 active cases (2 seeded + 1 created) and 1 overdue case
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/lab-cases')
            ->assertOk()
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.active_count', 3)
            ->assertJsonPath('meta.overdue_count', 1);

        // Filters: status, patient_id, dentist_user_id, q
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/lab-cases?status=ordered&patient_id={$patientId}&dentist_user_id={$owner->id}&q=Abutment")
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $caseId);

        // Update details/fee
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$caseId}", [
                'lab_fee_centavos' => 875000,
                'shade' => 'A2',
            ])
            ->assertOk()
            ->assertJsonPath('lab_case.lab_fee_centavos', 875000)
            ->assertJsonPath('lab_case.shade', 'A2');

        // Invalid transition: ordered -> delivered directly must fail (422)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$caseId}/status", [
                'status' => 'delivered',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        // Valid transition: ordered -> in_production -> received (auto-stamps received_at, clears overdue) -> delivered (auto-stamps delivered_at)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$caseId}/status", [
                'status' => 'in_production',
            ])
            ->assertOk()
            ->assertJsonPath('lab_case.status', 'in_production')
            ->assertJsonPath('lab_case.received_at', null);

        $received = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$caseId}/status", [
                'status' => 'received',
            ]);
        $received->assertOk()
            ->assertJsonPath('lab_case.status', 'received')
            ->assertJsonPath('lab_case.is_overdue', false);
        $this->assertNotNull($received->json('lab_case.received_at'));
        $this->assertNull($received->json('lab_case.delivered_at'));

        // Overdue count drops back to 0 once received from lab
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/lab-cases')
            ->assertOk()
            ->assertJsonPath('meta.overdue_count', 0)
            ->assertJsonPath('meta.active_count', 3);

        $delivered = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$caseId}/status", [
                'status' => 'delivered',
                'notes' => 'Seated and cemented cleanly.',
            ]);
        $delivered->assertOk()
            ->assertJsonPath('lab_case.status', 'delivered')
            ->assertJsonPath('lab_case.notes', 'Seated and cemented cleanly.');
        $this->assertNotNull($delivered->json('lab_case.delivered_at'));

        // Terminal delivered status rejects further transitions
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$caseId}/status", [
                'status' => 'cancelled',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['status']);

        // Active count drops to 2 (the 2 seeded cases) after delivery
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/lab-cases')
            ->assertOk()
            ->assertJsonPath('meta.active_count', 2);

        // Soft-delete preserves RA 9484 tombstone
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/lab-cases/{$caseId}")
            ->assertOk();

        $row = DB::connection('pgsql_migrations')
            ->table('lab_cases')
            ->where('id', $caseId)
            ->first();
        $this->assertNotNull($row);
        $this->assertNotNull($row->deleted_at);

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/lab-cases/{$caseId}")
            ->assertNotFound();

        // Verify append-only audit_logs captured all events
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $caseId)
            ->pluck('action')
            ->all();

        $this->assertContains('lab_case.created', $actions);
        $this->assertContains('lab_case.updated', $actions);
        $this->assertContains('lab_case.archived', $actions);
        $this->assertSame(3, count(array_filter($actions, static fn (string $a): bool => $a === 'lab_case.status_changed')));
    }

    public function test_rbac_permits_all_staff_roles_and_blocks_patient_role_with_403(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        $seededItemId = (string) DB::connection('pgsql_migrations')
            ->table('inventory_items')
            ->where('clinic_id', $smilecare->id)
            ->value('id');
        $seededCaseId = (string) DB::connection('pgsql_migrations')
            ->table('lab_cases')
            ->where('clinic_id', $smilecare->id)
            ->value('id');

        // Register a real patient via public endpoint
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Paolo',
            'last_name' => 'Garcia',
            'birthdate' => '1993-02-14',
            'sex' => 'male',
            'phone' => '09174445566',
            'email' => 'paolo.garcia@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Patient is strictly blocked with 403 across all inventory & lab case endpoints
        $this->app['auth']->forgetGuards();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/inventory')
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/inventory', [
                'name' => 'Unauthorized Item',
                'category' => 'other',
            ])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/inventory/{$seededItemId}")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/inventory/{$seededItemId}", ['notes' => 'Blocked'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/inventory/{$seededItemId}/adjust", ['delta' => 1, 'reason' => 'Blocked'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/inventory/{$seededItemId}")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/lab-cases')
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/lab-cases', [
                'patient_id' => $patientId,
                'lab_name' => 'Blocked Lab',
                'case_type' => 'Crown',
            ])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/lab-cases/{$seededCaseId}")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$seededCaseId}", ['notes' => 'Blocked'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/lab-cases/{$seededCaseId}/status", ['status' => 'received'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/lab-cases/{$seededCaseId}")
            ->assertForbidden();

        // Receptionist, hygienist, and associate_dentist are all permitted
        foreach ([
            ClinicMembership::ROLE_RECEPTIONIST,
            ClinicMembership::ROLE_HYGIENIST,
            ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ] as $idx => $role) {
            $staffUser = User::query()->create([
                'name' => "Staff {$role}",
                'email' => "{$role}.invlab@smilecare.test",
                'phone' => '+63917000440'.$idx,
                'password' => Hash::make('Password123!'),
            ]);
            DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $smilecare->id,
                'user_id' => $staffUser->id,
                'role' => $role,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);

            $this->app['auth']->forgetGuards();
            $staffToken = $staffUser->createToken('test')->plainTextToken;

            $this->withToken($staffToken)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/inventory')
                ->assertOk()
                ->assertJsonCount(3, 'data');

            $this->withToken($staffToken)
                ->withHeader('X-Clinic-Slug', 'smilecare')
                ->getJson('/api/v1/lab-cases')
                ->assertOk()
                ->assertJsonCount(2, 'data');
        }
    }
}
