<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Tenancy\TenantContext;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Tests\TestCase;

class BillingLedgerTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE payments, invoice_items, invoices, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_non_vat_invoice_sc_pwd_and_installment_balance_tracking(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('first_name', 'Clarissa')
            ->value('id');

        // 1. Create SC/PWD invoice on non_vat clinic (smilecare)
        // Subtotal = 150,000 + (2 * 50,000) = 250,000 (PHP 2,500.00)
        // Non-VAT SC/PWD: VAT = 0, Discount = 50,000, Total = 200,000 (PHP 2,000.00)
        $create = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'is_senior_or_pwd' => true,
                'senior_pwd_id_number' => 'OSCA-MKT-2026-0042',
                'items' => [
                    ['description' => 'Oral Prophylaxis', 'quantity' => 1, 'unit_price_centavos' => 150_000],
                    ['description' => 'Fluoride Varnish', 'quantity' => 2, 'unit_price_centavos' => 50_000],
                ],
            ]);

        $create->assertCreated()
            ->assertJsonPath('invoice.tax_status_snapshot', 'non_vat')
            ->assertJsonPath('invoice.is_senior_or_pwd', true)
            ->assertJsonPath('invoice.senior_pwd_id_number', 'OSCA-MKT-2026-0042')
            ->assertJsonPath('invoice.subtotal_centavos', 250_000)
            ->assertJsonPath('invoice.vat_centavos', 0)
            ->assertJsonPath('invoice.discount_centavos', 50_000)
            ->assertJsonPath('invoice.total_centavos', 200_000)
            ->assertJsonPath('invoice.amount_paid_centavos', 0)
            ->assertJsonPath('invoice.balance_due_centavos', 200_000)
            ->assertJsonPath('invoice.status', 'issued')
            ->assertJsonCount(2, 'invoice.items');

        $invoiceId = (string) $create->json('invoice.id');

        // 2. Record partial installment #1 (PHP 800.00 via GCash)
        $pay1 = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 80_000,
                'method' => 'gcash',
                'reference_number' => 'GCASH-99887766',
                'notes' => 'Down payment',
            ]);

        $pay1->assertCreated()
            ->assertJsonPath('payment.method', 'gcash')
            ->assertJsonPath('payment.amount_centavos', 80_000)
            ->assertJsonPath('invoice.status', 'partially_paid')
            ->assertJsonPath('invoice.amount_paid_centavos', 80_000)
            ->assertJsonPath('invoice.balance_due_centavos', 120_000);

        // 3. Overpayment beyond remaining balance must be rejected with 422
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 120_001,
                'method' => 'cash',
            ])
            ->assertUnprocessable();

        // 4. Record final installment #2 (PHP 1,200.00 via cash) -> auto transitions to paid
        $pay2 = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 120_000,
                'method' => 'cash',
                'notes' => 'Final settlement',
            ]);

        $pay2->assertCreated()
            ->assertJsonPath('invoice.status', 'paid')
            ->assertJsonPath('invoice.amount_paid_centavos', 200_000)
            ->assertJsonPath('invoice.balance_due_centavos', 0)
            ->assertJsonCount(2, 'invoice.payments');

        // 5. Additional payment on already-paid invoice must be rejected with 422
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 100,
                'method' => 'cash',
            ])
            ->assertUnprocessable();

        // 6. Verify append-only audit log entries
        $actions = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $invoiceId)
            ->pluck('action')
            ->all();

        $this->assertEqualsCanonicalizing(
            ['invoice.created', 'invoice.payment_recorded', 'invoice.payment_recorded'],
            $actions,
        );
    }

    public function test_vat_registered_clinic_calculates_standard_vat_and_sc_pwd_exemption(): void
    {
        $owner = User::query()->where('email', 'admin@brighttooth.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('first_name', 'Rafael')
            ->value('id');

        // Standard VAT-inclusive invoice (PHP 1,120.00)
        $standard = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'is_senior_or_pwd' => false,
                'items' => [
                    ['description' => 'Braces Monthly Adjustment', 'quantity' => 1, 'unit_price_centavos' => 112_000],
                ],
            ]);

        $standard->assertCreated()
            ->assertJsonPath('invoice.tax_status_snapshot', 'vat_registered')
            ->assertJsonPath('invoice.subtotal_centavos', 112_000)
            ->assertJsonPath('invoice.vatable_sales_centavos', 100_000)
            ->assertJsonPath('invoice.vat_centavos', 12_000)
            ->assertJsonPath('invoice.discount_centavos', 0)
            ->assertJsonPath('invoice.total_centavos', 112_000);

        // VAT-registered + SC/PWD (RA 9994 / RA 10754): VAT removed first, then 20% discount
        $scPwd = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'is_senior_or_pwd' => true,
                'senior_pwd_id_number' => 'PWD-QC-2026-9981',
                'items' => [
                    ['description' => 'Braces Monthly Adjustment', 'quantity' => 1, 'unit_price_centavos' => 112_000],
                ],
            ]);

        $scPwd->assertCreated()
            ->assertJsonPath('invoice.tax_status_snapshot', 'vat_registered')
            ->assertJsonPath('invoice.subtotal_centavos', 112_000)
            ->assertJsonPath('invoice.vat_exempt_sales_centavos', 100_000)
            ->assertJsonPath('invoice.less_vat_centavos', 12_000)
            ->assertJsonPath('invoice.vat_centavos', 0)
            ->assertJsonPath('invoice.discount_centavos', 20_000)
            ->assertJsonPath('invoice.total_centavos', 80_000);
    }

    public function test_voiding_invoice_preserves_record_blocks_payments_and_writes_audit_log(): void
    {
        $owner = User::query()->where('email', 'admin@smilecare.com')->firstOrFail();
        $token = $owner->createToken('test')->plainTextToken;

        $patientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('first_name', 'Clarissa')
            ->value('id');

        $create = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'items' => [
                    ['description' => 'Consultation', 'quantity' => 1, 'unit_price_centavos' => 80_000],
                ],
            ]);
        $create->assertCreated();
        $invoiceId = (string) $create->json('invoice.id');

        // Void with mandatory audit reason
        $void = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/void", [
                'void_reason' => 'Duplicate billing entry created in error',
            ]);

        $void->assertOk()
            ->assertJsonPath('invoice.status', 'voided')
            ->assertJsonPath('invoice.void_reason', 'Duplicate billing entry created in error')
            ->assertJsonPath('invoice.balance_due_centavos', 0);

        $this->assertNotNull($void->json('invoice.voided_at'));

        // Row must still exist in DB (NO hard deletes)
        $dbInvoice = DB::connection('pgsql_migrations')
            ->table('invoices')
            ->where('id', $invoiceId)
            ->first();
        $this->assertNotNull($dbInvoice);
        $this->assertSame('voided', $dbInvoice->status);

        // Payment against voided invoice is rejected
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 80_000,
                'method' => 'cash',
            ])
            ->assertUnprocessable();

        // Double-void is rejected
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/void", [
                'void_reason' => 'Second void attempt',
            ])
            ->assertUnprocessable();

        // Audit log contains invoice.voided
        $hasVoidAudit = DB::connection('pgsql_migrations')
            ->table('audit_logs')
            ->where('auditable_id', $invoiceId)
            ->where('action', 'invoice.voided')
            ->exists();
        $this->assertTrue($hasVoidAudit);
    }

    public function test_billing_tables_enforce_postgresql_rls_isolation_as_ngititap_app(): void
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
            ->value('id');
        $brighttoothPatientId = (string) DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->value('id');

        // Create invoice + payment in SmileCare
        $smilecareToken = $smilecareOwner->createToken('test')->plainTextToken;
        $smilecareInv = $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $smilecarePatientId,
                'items' => [['description' => 'Scaling', 'quantity' => 1, 'unit_price_centavos' => 150_000]],
            ])
            ->assertCreated();
        $smilecareInvoiceId = (string) $smilecareInv->json('invoice.id');

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$smilecareInvoiceId}/payments", [
                'amount_centavos' => 50_000,
                'method' => 'cash',
            ])
            ->assertCreated();

        // Create invoice + payment in BrightTooth
        $this->app['auth']->forgetGuards();
        $brighttoothToken = $brighttoothOwner->createToken('test')->plainTextToken;
        $brighttoothInv = $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $brighttoothPatientId,
                'items' => [['description' => 'Braces Adjustment', 'quantity' => 1, 'unit_price_centavos' => 224_000]],
            ])
            ->assertCreated();
        $brighttoothInvoiceId = (string) $brighttoothInv->json('invoice.id');

        $this->withToken($brighttoothToken)
            ->withHeader('X-Clinic-Slug', 'brighttooth')
            ->postJson("/api/v1/invoices/{$brighttoothInvoiceId}/payments", [
                'amount_centavos' => 100_000,
                'method' => 'maya',
            ])
            ->assertCreated();

        // Without tenant context, ngititap_app sees ZERO rows across all 3 billing tables
        $this->assertSame(0, DB::table('invoices')->count());
        $this->assertSame(0, DB::table('invoice_items')->count());
        $this->assertSame(0, DB::table('payments')->count());

        // Inside SmileCare transaction context, raw DB queries see ONLY SmileCare rows
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $expectedSmilecareInvoiceIds = DB::connection('pgsql_migrations')
            ->table('invoices')
            ->where('clinic_id', $smilecare->id)
            ->pluck('id')
            ->all();

        $tenantContext->runInTransaction($smilecare, function () use ($smilecareInvoiceId, $expectedSmilecareInvoiceIds, $brighttoothInvoiceId): void {
            $invoiceIds = DB::table('invoices')->pluck('id')->all();
            $this->assertEqualsCanonicalizing($expectedSmilecareInvoiceIds, $invoiceIds);
            $this->assertContains($smilecareInvoiceId, $invoiceIds);
            $this->assertNotContains($brighttoothInvoiceId, $invoiceIds);

            $itemInvoiceIds = DB::table('invoice_items')->pluck('invoice_id')->unique()->values()->all();
            $this->assertEqualsCanonicalizing($expectedSmilecareInvoiceIds, $itemInvoiceIds);
            $this->assertNotContains($brighttoothInvoiceId, $itemInvoiceIds);

            $paymentInvoiceIds = DB::table('payments')->pluck('invoice_id')->unique()->values()->all();
            $this->assertEqualsCanonicalizing($expectedSmilecareInvoiceIds, $paymentInvoiceIds);
            $this->assertNotContains($brighttoothInvoiceId, $paymentInvoiceIds);

            // Cross-tenant UPDATE and DELETE affect 0 rows
            $this->assertSame(0, DB::table('invoices')->where('id', $brighttoothInvoiceId)->update(['status' => 'voided']));
            $this->assertSame(0, DB::table('invoices')->where('id', $brighttoothInvoiceId)->delete());
        });

        // Cross-tenant INSERT into invoices must fail PostgreSQL RLS WITH CHECK
        $crossTenantInsertFailed = false;
        try {
            $tenantContext->runInTransaction($smilecare, function () use ($brighttooth, $brighttoothPatientId): void {
                DB::table('invoices')->insert([
                    'id' => (string) Str::uuid(),
                    'clinic_id' => $brighttooth->id,
                    'patient_id' => $brighttoothPatientId,
                    'invoice_number' => 'INV-HACK-0001',
                    'tax_status_snapshot' => 'vat_registered',
                    'is_senior_or_pwd' => false,
                    'subtotal_centavos' => 100_000,
                    'vat_centavos' => 10_714,
                    'discount_centavos' => 0,
                    'total_centavos' => 100_000,
                    'status' => 'issued',
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            });
        } catch (QueryException) {
            $crossTenantInsertFailed = true;
        }
        $this->assertTrue($crossTenantInsertFailed, 'Expected PostgreSQL RLS WITH CHECK to reject cross-tenant invoice insert.');

        // HTTP API cross-tenant isolation: SmileCare owner cannot read, pay, or void BrightTooth's invoice
        $this->app['auth']->forgetGuards();
        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/invoices/{$brighttoothInvoiceId}")
            ->assertNotFound();

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$brighttoothInvoiceId}/payments", [
                'amount_centavos' => 10_000,
                'method' => 'cash',
            ])
            ->assertNotFound();

        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$brighttoothInvoiceId}/void", [
                'void_reason' => 'Cross-tenant attempt',
            ])
            ->assertNotFound();

        // SmileCare cannot create an invoice for BrightTooth's patient UUID
        $this->withToken($smilecareToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $brighttoothPatientId,
                'items' => [['description' => 'Test', 'quantity' => 1, 'unit_price_centavos' => 10_000]],
            ])
            ->assertNotFound();
    }

    public function test_rbac_blocks_patients_with_403_and_allows_receptionist_staff(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();

        // Register a real patient via public signup
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Miguel',
            'last_name' => 'Patient',
            'birthdate' => '1994-07-20',
            'sex' => 'male',
            'phone' => '09173334455',
            'email' => 'miguel.billing@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Patient gets 403 on all staff billing endpoints
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson('/api/v1/invoices')
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'items' => [['description' => 'Checkup', 'quantity' => 1, 'unit_price_centavos' => 50_000]],
            ])
            ->assertForbidden();

        // Receptionist CAN list, create invoices, and record payments
        $this->app['auth']->forgetGuards();
        $receptionist = User::query()->create([
            'name' => 'Front Desk Billing',
            'email' => 'desk.billing@smilecare.test',
            'phone' => '+639170003333',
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

        $inv = $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/invoices', [
                'patient_id' => $patientId,
                'items' => [['description' => 'Oral Exam', 'quantity' => 1, 'unit_price_centavos' => 100_000]],
            ])
            ->assertCreated();

        $invoiceId = (string) $inv->json('invoice.id');

        $this->withToken($deskToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/invoices?patient_id={$patientId}")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        // Patient gets 403 trying to pay or void this invoice
        $this->app['auth']->forgetGuards();
        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/payments", [
                'amount_centavos' => 50_000,
                'method' => 'cash',
            ])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/invoices/{$invoiceId}/void", [
                'void_reason' => 'Patient attempt',
            ])
            ->assertForbidden();
    }
}
