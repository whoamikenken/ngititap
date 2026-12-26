<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\Patient;
use App\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\TestCase;

class TenantRlsIsolationTest extends TestCase
{
    private Clinic $clinicA;

    private Clinic $clinicB;

    private string $patientAId;

    private string $patientBId;

    private string $auditAId;

    private string $auditBId;

    protected function setUp(): void
    {
        parent::setUp();

        // Clean test tables via privileged migrator role
        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        $migrator = DB::connection('pgsql_migrations');

        $clinicAId = (string) Str::uuid();
        $clinicBId = (string) Str::uuid();

        $migrator->table('clinics')->insert([
            [
                'id' => $clinicAId,
                'slug' => 'clinic-a-rls',
                'name' => 'Clinic A Dental',
                'tax_status' => 'non_vat',
                'default_tooth_notation' => 'fdi',
                'plan_tier' => 'reverse_trial',
                'patient_cap' => 50,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $clinicBId,
                'slug' => 'clinic-b-rls',
                'name' => 'Clinic B Dental',
                'tax_status' => 'vat_registered',
                'default_tooth_notation' => 'fdi',
                'plan_tier' => 'solo',
                'patient_cap' => 500,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $this->clinicA = Clinic::query()->findOrFail($clinicAId);
        $this->clinicB = Clinic::query()->findOrFail($clinicBId);

        $this->patientAId = (string) Str::uuid();
        $this->patientBId = (string) Str::uuid();

        $migrator->table('patients')->insert([
            [
                'id' => $this->patientAId,
                'clinic_id' => $this->clinicA->id,
                'first_name' => 'Ana',
                'last_name' => 'Cruz',
                'birthdate' => '1992-05-14',
                'sex' => 'female',
                'phone' => '+639171111111',
                'email' => 'ana@clinica.test',
                'life_threatening_allergies' => json_encode(['Penicillin']),
                'medical_history_json' => json_encode([]),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $this->patientBId,
                'clinic_id' => $this->clinicB->id,
                'first_name' => 'Marco',
                'last_name' => 'Reyes',
                'birthdate' => '1988-11-02',
                'sex' => 'male',
                'phone' => '+639182222222',
                'email' => 'marco@clinicb.test',
                'life_threatening_allergies' => json_encode([]),
                'medical_history_json' => json_encode([]),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $this->auditAId = (string) Str::uuid();
        $this->auditBId = (string) Str::uuid();

        $migrator->table('audit_logs')->insert([
            [
                'id' => $this->auditAId,
                'clinic_id' => $this->clinicA->id,
                'action' => 'patient.created',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->patientAId,
                'metadata_json' => json_encode(['tenant' => 'A']),
                'ip_address' => '127.0.0.1',
                'created_at' => now(),
            ],
            [
                'id' => $this->auditBId,
                'clinic_id' => $this->clinicB->id,
                'action' => 'patient.created',
                'auditable_type' => Patient::class,
                'auditable_id' => $this->patientBId,
                'metadata_json' => json_encode(['tenant' => 'B']),
                'ip_address' => '127.0.0.1',
                'created_at' => now(),
            ],
        ]);
    }

    public function test_runtime_connection_uses_non_superuser_nobypassrls_role(): void
    {
        $role = DB::selectOne(
            'SELECT current_user AS name, r.rolsuper, r.rolbypassrls FROM pg_roles r WHERE r.rolname = current_user'
        );

        $this->assertSame('ngititap_app', $role->name);
        $this->assertFalse((bool) $role->rolsuper);
        $this->assertFalse((bool) $role->rolbypassrls);
    }

    public function test_rls_blocks_reading_and_mutating_clinic_b_rows_from_clinic_a_context(): void
    {
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        // Without tenant context set, ngititap_app sees zero rows in RLS tables
        $this->assertSame(0, DB::table('patients')->count());
        $this->assertSame(0, DB::table('audit_logs')->count());

        $tenantContext->runInTransaction($this->clinicA, function (): void {
            // Raw query builder (bypasses Eloquent Global Scopes) must still be isolated by PostgreSQL RLS
            $patientIds = DB::table('patients')->pluck('id')->all();
            $this->assertSame([$this->patientAId], $patientIds);

            $eloquentIds = Patient::query()->pluck('id')->all();
            $this->assertSame([$this->patientAId], $eloquentIds);

            $auditIds = DB::table('audit_logs')->pluck('id')->all();
            $this->assertSame([$this->auditAId], $auditIds);

            // Attempting to update or delete Clinic B's patient must affect 0 rows
            $updated = DB::table('patients')
                ->where('id', $this->patientBId)
                ->update(['first_name' => 'Hacked']);
            $this->assertSame(0, $updated);

            $deleted = DB::table('patients')
                ->where('id', $this->patientBId)
                ->delete();
            $this->assertSame(0, $deleted);
        });

        // Verify Clinic B's patient is completely untouched
        $clinicBPatient = DB::connection('pgsql_migrations')
            ->table('patients')
            ->where('id', $this->patientBId)
            ->first();

        $this->assertNotNull($clinicBPatient);
        $this->assertSame('Marco', $clinicBPatient->first_name);
    }

    public function test_rls_blocks_inserting_row_for_clinic_b_while_in_clinic_a_context(): void
    {
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $this->expectException(QueryException::class);

        $tenantContext->runInTransaction($this->clinicA, function (): void {
            DB::table('patients')->insert([
                'id' => (string) Str::uuid(),
                'clinic_id' => $this->clinicB->id,
                'first_name' => 'CrossTenant',
                'last_name' => 'Injection',
                'birthdate' => '1995-01-01',
                'sex' => 'other',
                'phone' => '+639170000000',
                'life_threatening_allergies' => json_encode([]),
                'medical_history_json' => json_encode([]),
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        });
    }

    public function test_audit_logs_rejects_update_and_delete_at_database_level(): void
    {
        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        // UPDATE must throw PostgreSQL trigger error
        $updateFailed = false;
        try {
            $tenantContext->runInTransaction($this->clinicA, function (): void {
                DB::table('audit_logs')
                    ->where('id', $this->auditAId)
                    ->update(['action' => 'tampered.action']);
            });
        } catch (QueryException $e) {
            $updateFailed = str_contains($e->getMessage(), 'audit_logs is append-only');
        }
        $this->assertTrue($updateFailed, 'Expected PostgreSQL trigger to block UPDATE on audit_logs.');

        // DELETE must throw PostgreSQL trigger error
        $deleteFailed = false;
        try {
            $tenantContext->runInTransaction($this->clinicA, function (): void {
                AuditLog::query()->where('id', $this->auditAId)->delete();
            });
        } catch (QueryException $e) {
            $deleteFailed = str_contains($e->getMessage(), 'audit_logs is append-only');
        }
        $this->assertTrue($deleteFailed, 'Expected PostgreSQL trigger to block DELETE on audit_logs.');
    }
}
