<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Clinic;
use App\Models\ClinicalNote;
use App\Models\ClinicMembership;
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

class ClinicalNotesAndTreatmentPlansTest extends TestCase
{
    protected function setUp(): void
    {
        parent::setUp();

        DB::connection('pgsql_migrations')->statement(
            'TRUNCATE TABLE clinical_notes, treatment_items, treatment_plans, appointments, odontogram_entries, audit_logs, patient_consents, patients, clinic_landing_configs, clinic_memberships, personal_access_tokens, clinics, users RESTART IDENTITY CASCADE'
        );

        Cache::flush();

        (new DatabaseSeeder)->run();
    }

    public function test_treatment_plans_items_and_clinical_notes_are_isolated_by_postgresql_rls_as_ngititap_app(): void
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

        $smilecareOwner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();
        $brighttoothOwner = User::query()->where('email', 'dr.reyes@brighttooth.test')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $smilecarePatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $brighttoothPatientId = (string) $migrator->table('patients')
            ->where('clinic_id', $brighttooth->id)
            ->where('first_name', 'Rafael')
            ->value('id');

        $smilecarePlanId = (string) Str::uuid();
        $brighttoothPlanId = (string) Str::uuid();
        $smilecareItemId = (string) Str::uuid();
        $brighttoothItemId = (string) Str::uuid();
        $smilecareNoteId = (string) Str::uuid();
        $brighttoothNoteId = (string) Str::uuid();

        $migrator->table('treatment_plans')->insert([
            [
                'id' => $smilecarePlanId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'created_by_user_id' => $smilecareOwner->id,
                'title' => 'SmileCare Restorative Plan',
                'status' => 'proposed',
                'notes' => 'Two-phase restorative plan',
                'approved_at' => null,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothPlanId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'created_by_user_id' => $brighttoothOwner->id,
                'title' => 'BrightTooth Ortho Plan',
                'status' => 'approved',
                'notes' => 'Self-ligating braces',
                'approved_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $migrator->table('treatment_items')->insert([
            [
                'id' => $smilecareItemId,
                'clinic_id' => $smilecare->id,
                'treatment_plan_id' => $smilecarePlanId,
                'phase_number' => 1,
                'tooth_fdi' => 16,
                'procedure_code' => 'D2391',
                'description' => 'Composite restoration #16',
                'estimated_cost_centavos' => 250000,
                'status' => 'planned',
                'sort_order' => 0,
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothItemId,
                'clinic_id' => $brighttooth->id,
                'treatment_plan_id' => $brighttoothPlanId,
                'phase_number' => 1,
                'tooth_fdi' => null,
                'procedure_code' => 'D8080',
                'description' => 'Upper & lower brackets',
                'estimated_cost_centavos' => 4500000,
                'status' => 'in_progress',
                'sort_order' => 0,
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        $migrator->table('clinical_notes')->insert([
            [
                'id' => $smilecareNoteId,
                'clinic_id' => $smilecare->id,
                'patient_id' => $smilecarePatientId,
                'author_user_id' => $smilecareOwner->id,
                'appointment_id' => null,
                'subjective' => 'Mild sensitivity to cold on upper right molar.',
                'objective' => 'Occlusal pit caries on tooth 16, percussion negative.',
                'assessment' => 'Dentinal caries #16.',
                'plan' => 'Schedule composite restoration next visit.',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
            [
                'id' => $brighttoothNoteId,
                'clinic_id' => $brighttooth->id,
                'patient_id' => $brighttoothPatientId,
                'author_user_id' => $brighttoothOwner->id,
                'appointment_id' => null,
                'subjective' => 'Monthly orthodontic adjustment check.',
                'objective' => 'All brackets intact; mild crowding resolving.',
                'assessment' => 'Progressing on schedule.',
                'plan' => 'Upgrade to 0.016 NiTi wire.',
                'recorded_at' => now(),
                'created_at' => now(),
                'updated_at' => now(),
            ],
        ]);

        // Without tenant context set, ngititap_app sees zero rows across all three tables
        $this->assertSame(0, DB::table('treatment_plans')->count());
        $this->assertSame(0, DB::table('treatment_items')->count());
        $this->assertSame(0, DB::table('clinical_notes')->count());

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction(
            $smilecare,
            function () use (
                $smilecarePlanId,
                $brighttoothPlanId,
                $smilecareItemId,
                $brighttoothItemId,
                $smilecareNoteId,
                $brighttoothNoteId
            ): void {
                // Raw query builder bypassing Eloquent Global Scopes is still isolated by PostgreSQL RLS
                $this->assertSame([$smilecarePlanId], DB::table('treatment_plans')->pluck('id')->all());
                $this->assertSame([$smilecareItemId], DB::table('treatment_items')->pluck('id')->all());
                $this->assertSame([$smilecareNoteId], DB::table('clinical_notes')->pluck('id')->all());

                // Cross-tenant UPDATE and DELETE affect 0 rows on all 3 tables
                $this->assertSame(0, DB::table('treatment_plans')->where('id', $brighttoothPlanId)->update(['title' => 'Tampered']));
                $this->assertSame(0, DB::table('treatment_items')->where('id', $brighttoothItemId)->update(['description' => 'Tampered']));
                $this->assertSame(0, DB::table('clinical_notes')->where('id', $brighttoothNoteId)->update(['subjective' => 'Tampered']));

                $this->assertSame(0, DB::table('treatment_plans')->where('id', $brighttoothPlanId)->delete());
                $this->assertSame(0, DB::table('treatment_items')->where('id', $brighttoothItemId)->delete());
                $this->assertSame(0, DB::table('clinical_notes')->where('id', $brighttoothNoteId)->delete());
            },
        );

        // Cross-tenant INSERT fails PostgreSQL RLS WITH CHECK on all 3 tables
        foreach (['treatment_plans', 'treatment_items', 'clinical_notes'] as $table) {
            $blocked = false;
            try {
                $tenantContext->runInTransaction(
                    $smilecare,
                    function () use ($table, $brighttooth, $brighttoothPatientId, $brighttoothPlanId, $smilecareOwner): void {
                        if ($table === 'treatment_plans') {
                            DB::table('treatment_plans')->insert([
                                'id' => (string) Str::uuid(),
                                'clinic_id' => $brighttooth->id,
                                'patient_id' => $brighttoothPatientId,
                                'created_by_user_id' => $smilecareOwner->id,
                                'title' => 'Cross-tenant hijack',
                                'status' => 'draft',
                                'created_at' => now(),
                                'updated_at' => now(),
                            ]);
                        } elseif ($table === 'treatment_items') {
                            DB::table('treatment_items')->insert([
                                'id' => (string) Str::uuid(),
                                'clinic_id' => $brighttooth->id,
                                'treatment_plan_id' => $brighttoothPlanId,
                                'phase_number' => 1,
                                'description' => 'Cross-tenant item',
                                'estimated_cost_centavos' => 10000,
                                'status' => 'planned',
                                'sort_order' => 0,
                                'created_at' => now(),
                                'updated_at' => now(),
                            ]);
                        } else {
                            DB::table('clinical_notes')->insert([
                                'id' => (string) Str::uuid(),
                                'clinic_id' => $brighttooth->id,
                                'patient_id' => $brighttoothPatientId,
                                'author_user_id' => $smilecareOwner->id,
                                'subjective' => 'Cross-tenant',
                                'objective' => 'Cross-tenant',
                                'assessment' => 'Cross-tenant',
                                'plan' => 'Cross-tenant',
                                'recorded_at' => now(),
                                'created_at' => now(),
                                'updated_at' => now(),
                            ]);
                        }
                    },
                );
            } catch (QueryException) {
                $blocked = true;
            }
            $this->assertTrue($blocked, "Expected PostgreSQL RLS WITH CHECK to block cross-tenant insert into {$table}.");
        }

        // HTTP layer: SmileCare owner requesting BrightTooth patient's plans or notes receives 404
        $token = $smilecareOwner->createToken('test')->plainTextToken;

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$brighttoothPatientId}/treatment-plans")
            ->assertNotFound();

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$brighttoothPatientId}/clinical-notes")
            ->assertNotFound();
    }

    public function test_rbac_strictly_blocks_receptionist_and_patient_from_private_clinical_soap_notes(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();

        // Register a patient so we can verify both patient & receptionist RBAC
        $reg = $this->postJson('/api/v1/clinics/smilecare/patients/register', [
            'first_name' => 'Bianca',
            'last_name' => 'Soriano',
            'birthdate' => '1993-05-14',
            'sex' => 'female',
            'phone' => '09174445566',
            'email' => 'bianca.soap@example.test',
            'password' => 'SecurePass123!',
            'ra_10173_privacy_consent' => true,
        ]);
        $reg->assertCreated();
        $patientToken = (string) $reg->json('token');
        $patientId = (string) $reg->json('patient.id');

        // Owner creates a private SOAP note and a treatment plan
        $this->app['auth']->forgetGuards();
        $ownerToken = $owner->createToken('test')->plainTextToken;

        $noteId = (string) $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/clinical-notes", [
                'subjective' => 'Patient reports sharp pain when biting on lower left molar.',
                'objective' => 'Cracked disto-occlusal margin on tooth 36; cold test lingering.',
                'assessment' => 'Irreversible pulpitis, tooth 36.',
                'plan' => 'Initiate root canal therapy; prescribe analgesics PRN.',
            ])
            ->assertCreated()
            ->json('clinical_note.id');

        $planResponse = $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans", [
                'title' => 'Endodontic & Crown Plan #36',
                'status' => 'proposed',
                'items' => [
                    [
                        'phase_number' => 1,
                        'tooth_fdi' => 36,
                        'procedure_code' => 'D3330',
                        'description' => 'Molar Root Canal Therapy',
                        'estimated_cost_centavos' => 1200000,
                    ],
                ],
            ])
            ->assertCreated();

        $planId = (string) $planResponse->json('treatment_plan.id');
        $itemId = (string) $planResponse->json('treatment_plan.items.0.id');

        // CRITICAL RBAC: Receptionist gets 403 Forbidden on GET (list & show), POST, PATCH, and DELETE /clinical-notes
        $this->app['auth']->forgetGuards();
        $receptionist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_RECEPTIONIST, 'frontdesk.clinical@smilecare.test');
        $receptionistToken = $receptionist->createToken('test')->plainTextToken;

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/clinical-notes")
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/clinical-notes/{$noteId}")
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/clinical-notes", [
                'subjective' => 'Unauthorized attempt',
                'objective' => 'Unauthorized',
                'assessment' => 'Unauthorized',
                'plan' => 'Unauthorized',
            ])
            ->assertForbidden();

        // Even with an empty payload, FormRequest::authorize blocks receptionist with 403 (never 422)
        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/clinical-notes", [])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$patientId}/clinical-notes/{$noteId}", [
                'plan' => 'Tampered by receptionist',
            ])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/clinical-notes/{$noteId}")
            ->assertForbidden();

        // Receptionist CAN view treatment plans (for billing/scheduling), but CANNOT mutate them (403)
        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/treatment-plans")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}")
            ->assertOk()
            ->assertJsonPath('treatment_plan.id', $planId);

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans", [
                'title' => 'Unauthorized Plan',
            ])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}", [
                'status' => 'approved',
            ])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/approve")
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}")
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/items", [
                'description' => 'Unauthorized item',
            ])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/items/{$itemId}", [
                'status' => 'completed',
            ])
            ->assertForbidden();

        $this->withToken($receptionistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/treatment-plans/{$planId}/items/{$itemId}")
            ->assertForbidden();

        // Patient receives 403 Forbidden on ALL clinical-notes and treatment-plans endpoints
        $this->app['auth']->forgetGuards();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/clinical-notes")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/clinical-notes/{$noteId}")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/clinical-notes", [
                'subjective' => 'Self-note',
                'objective' => 'Self-note',
                'assessment' => 'Self-note',
                'plan' => 'Self-note',
            ])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$patientId}/clinical-notes/{$noteId}", ['plan' => 'Edit'])
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$patientId}/clinical-notes/{$noteId}")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$patientId}/treatment-plans")
            ->assertForbidden();

        $this->withToken($patientToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$patientId}/treatment-plans", ['title' => 'Self plan'])
            ->assertForbidden();
    }

    public function test_clinical_staff_crud_soap_notes_with_appointment_link_soft_delete_and_audit_logs(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $clarissaId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');
        $mateoId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Mateo')
            ->value('id');

        // Create an appointment for Clarissa to link the SOAP note to
        $ownerToken = $owner->createToken('test')->plainTextToken;
        $appointmentId = (string) $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson('/api/v1/appointments', [
                'patient_id' => $clarissaId,
                'dentist_user_id' => $owner->id,
                'chair_label' => 'Chair 1',
                'scheduled_start' => '2026-12-28T09:00:00Z',
                'scheduled_end' => '2026-12-28T09:45:00Z',
            ])
            ->assertCreated()
            ->json('appointment.id');

        // Attempting to link Clarissa's appointment to Mateo's SOAP note fails with 422
        $this->withToken($ownerToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$mateoId}/clinical-notes", [
                'appointment_id' => $appointmentId,
                'subjective' => 'Checkup',
                'objective' => 'Healthy',
                'assessment' => 'Normal',
                'plan' => 'Recall in 6 months',
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['appointment_id']);

        // Associate dentist creates SOAP note linked to Clarissa's appointment
        $this->app['auth']->forgetGuards();
        $associate = $this->createClinicUser($smilecare, ClinicMembership::ROLE_ASSOCIATE_DENTIST, 'assoc.soap@smilecare.test');
        $associateToken = $associate->createToken('test')->plainTextToken;

        $created = $this->withToken($associateToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/clinical-notes", [
                'appointment_id' => $appointmentId,
                'subjective' => 'Mild bleeding on brushing upper molars.',
                'objective' => 'Supragingival calculus on lingual lower anteriors; BoP at 16, 26.',
                'assessment' => 'Plaque-induced gingivitis.',
                'plan' => 'Full-mouth ultrasonic scaling and oral hygiene instruction.',
            ]);

        $created->assertCreated()
            ->assertJsonPath('clinical_note.author_user_id', $associate->id)
            ->assertJsonPath('clinical_note.appointment_id', $appointmentId)
            ->assertJsonPath('clinical_note.appointment.chair_label', 'Chair 1');

        $noteId = (string) $created->json('clinical_note.id');

        // Hygienist can read, update, and soft-delete SOAP notes
        $this->app['auth']->forgetGuards();
        $hygienist = $this->createClinicUser($smilecare, ClinicMembership::ROLE_HYGIENIST, 'hygienist.soap@smilecare.test');
        $hygienistToken = $hygienist->createToken('test')->plainTextToken;

        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$clarissaId}/clinical-notes")
            ->assertOk()
            ->assertJsonCount(1, 'data');

        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$clarissaId}/clinical-notes/{$noteId}")
            ->assertOk()
            ->assertJsonPath('clinical_note.assessment', 'Plaque-induced gingivitis.');

        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$clarissaId}/clinical-notes/{$noteId}", [
                'plan' => 'Completed ultrasonic scaling, polishing, and flossing demo; 6-month recall.',
            ])
            ->assertOk()
            ->assertJsonPath(
                'clinical_note.plan',
                'Completed ultrasonic scaling, polishing, and flossing demo; 6-month recall.'
            );

        // Soft-delete SOAP note (RA 9484 retention)
        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$clarissaId}/clinical-notes/{$noteId}")
            ->assertOk();

        // Confirm RA 9484 soft-delete tombstone persists in DB
        $row = $migrator->table('clinical_notes')->where('id', $noteId)->first();
        $this->assertNotNull($row);
        $this->assertNotNull($row->deleted_at);

        // Soft-deleted note no longer appears in active list
        $this->withToken($hygienistToken)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->getJson("/api/v1/patients/{$clarissaId}/clinical-notes")
            ->assertOk()
            ->assertJsonCount(0, 'data');

        // Confirm append-only audit_logs recorded create, update, and archive without leaking raw SOAP body
        $auditRows = $migrator->table('audit_logs')
            ->where('auditable_type', ClinicalNote::class)
            ->where('auditable_id', $noteId)
            ->get();

        $this->assertEqualsCanonicalizing(
            ['clinical_note.created', 'clinical_note.updated', 'clinical_note.archived'],
            $auditRows->pluck('action')->all(),
        );

        foreach ($auditRows as $auditRow) {
            $metadata = (string) $auditRow->metadata_json;
            $this->assertStringNotContainsString('Plaque-induced gingivitis', $metadata);
            $this->assertStringNotContainsString('Mild bleeding on brushing', $metadata);
        }
    }

    public function test_phased_treatment_plan_crud_approval_item_management_and_soft_delete(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->firstOrFail();
        $owner = User::query()->where('email', 'dr.santos@smilecare.test')->firstOrFail();

        $migrator = DB::connection('pgsql_migrations');
        $clarissaId = (string) $migrator->table('patients')
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->value('id');

        $token = $owner->createToken('test')->plainTextToken;

        // 1. Validation rejects invalid FDI code and negative cost
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/treatment-plans", [
                'title' => 'Invalid Plan',
                'items' => [
                    [
                        'phase_number' => 1,
                        'tooth_fdi' => 99,
                        'description' => 'Bad tooth',
                        'estimated_cost_centavos' => -500,
                    ],
                ],
            ])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['items.0.tooth_fdi', 'items.0.estimated_cost_centavos']);

        // 2. Create multi-phase treatment plan with exact centavo estimates
        $create = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/treatment-plans", [
                'title' => 'Comprehensive Restorative & Preventive Plan',
                'status' => 'proposed',
                'notes' => 'Patient prefers Phase 1 completed this month.',
                'items' => [
                    [
                        'phase_number' => 1,
                        'tooth_fdi' => null,
                        'procedure_code' => 'D1110',
                        'description' => 'Oral Prophylaxis & Fluoride Varnish',
                        'estimated_cost_centavos' => 150000, // PHP 1,500.00
                    ],
                    [
                        'phase_number' => 1,
                        'tooth_fdi' => 16,
                        'procedure_code' => 'D2391',
                        'description' => 'Composite Restoration #16 Occlusal',
                        'estimated_cost_centavos' => 250000, // PHP 2,500.00
                    ],
                    [
                        'phase_number' => 2,
                        'tooth_fdi' => 46,
                        'procedure_code' => 'D2740',
                        'description' => 'Zirconia Crown #46',
                        'estimated_cost_centavos' => 1800000, // PHP 18,000.00
                    ],
                ],
            ]);

        $create->assertCreated()
            ->assertJsonPath('treatment_plan.status', 'proposed')
            ->assertJsonPath('treatment_plan.approved_at', null)
            ->assertJsonPath('treatment_plan.total_estimated_centavos', 2200000)
            ->assertJsonCount(3, 'treatment_plan.items')
            ->assertJsonPath('treatment_plan.phase_summaries.0.phase_number', 1)
            ->assertJsonPath('treatment_plan.phase_summaries.0.estimated_cost_centavos', 400000)
            ->assertJsonPath('treatment_plan.phase_summaries.1.phase_number', 2)
            ->assertJsonPath('treatment_plan.phase_summaries.1.estimated_cost_centavos', 1800000);

        $planId = (string) $create->json('treatment_plan.id');
        $phase2CrownItemId = (string) $create->json('treatment_plan.items.2.id');

        // 3. Approve treatment plan
        $approved = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/treatment-plans/{$planId}/approve")
            ->assertOk()
            ->assertJsonPath('treatment_plan.status', 'approved');

        $this->assertNotNull($approved->json('treatment_plan.approved_at'));

        // 4. Add a new Phase 2 item and cancel the crown item; verify cancelled cost excluded from total
        $addedItem = $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->postJson("/api/v1/patients/{$clarissaId}/treatment-plans/{$planId}/items", [
                'phase_number' => 2,
                'tooth_fdi' => 26,
                'procedure_code' => 'D2392',
                'description' => 'Composite Restoration #26 MO',
                'estimated_cost_centavos' => 300000, // PHP 3,000.00
            ])
            ->assertCreated()
            ->assertJsonPath('treatment_plan.total_estimated_centavos', 2500000);

        $addedItemId = (string) $addedItem->json('item.id');

        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$clarissaId}/treatment-plans/{$planId}/items/{$phase2CrownItemId}", [
                'status' => 'cancelled',
            ])
            ->assertOk()
            ->assertJsonPath('item.status', 'cancelled')
            ->assertJsonPath('treatment_plan.total_estimated_centavos', 700000); // 1500 + 2500 + 3000

        // 5. Soft-delete added item and verify RA 9484 tombstone in DB
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$clarissaId}/treatment-plans/{$planId}/items/{$addedItemId}")
            ->assertOk()
            ->assertJsonPath('treatment_plan.total_estimated_centavos', 400000);

        $deletedItemRow = $migrator->table('treatment_items')->where('id', $addedItemId)->first();
        $this->assertNotNull($deletedItemRow);
        $this->assertNotNull($deletedItemRow->deleted_at);

        // 6. Update treatment plan status to in_progress
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->patchJson("/api/v1/patients/{$clarissaId}/treatment-plans/{$planId}", [
                'status' => 'in_progress',
                'notes' => 'Phase 1 started.',
            ])
            ->assertOk()
            ->assertJsonPath('treatment_plan.status', 'in_progress');

        // 7. Archive entire treatment plan (RA 9484 soft-delete on plan + items)
        $this->withToken($token)
            ->withHeader('X-Clinic-Slug', 'smilecare')
            ->deleteJson("/api/v1/patients/{$clarissaId}/treatment-plans/{$planId}")
            ->assertOk();

        $deletedPlanRow = $migrator->table('treatment_plans')->where('id', $planId)->first();
        $this->assertNotNull($deletedPlanRow);
        $this->assertNotNull($deletedPlanRow->deleted_at);

        $remainingActiveItems = $migrator->table('treatment_items')
            ->where('treatment_plan_id', $planId)
            ->whereNull('deleted_at')
            ->count();
        $this->assertSame(0, $remainingActiveItems);

        // Verify all 4 items still exist in DB as tombstones (never hard-deleted)
        $totalItemsInDb = $migrator->table('treatment_items')
            ->where('treatment_plan_id', $planId)
            ->count();
        $this->assertSame(4, $totalItemsInDb);

        // Confirm audit logs captured lifecycle
        $planActions = $migrator->table('audit_logs')
            ->where('auditable_type', TreatmentPlan::class)
            ->where('auditable_id', $planId)
            ->pluck('action')
            ->all();

        $this->assertEqualsCanonicalizing(
            [
                'treatment_plan.created',
                'treatment_plan.approved',
                'treatment_plan.updated',
                'treatment_plan.archived',
            ],
            $planActions,
        );

        $itemActions = $migrator->table('audit_logs')
            ->where('auditable_type', TreatmentItem::class)
            ->whereIn('auditable_id', [$addedItemId, $phase2CrownItemId])
            ->pluck('action')
            ->all();

        $this->assertEqualsCanonicalizing(
            ['treatment_item.created', 'treatment_item.updated', 'treatment_item.archived'],
            $itemActions,
        );
    }

    private function createClinicUser(Clinic $clinic, string $role, string $email): User
    {
        $user = User::query()->create([
            'name' => ucfirst(str_replace('_', ' ', $role)),
            'email' => $email,
            'phone' => '+63917'.random_int(1000000, 9999999),
            'password' => Hash::make('Password123!'),
        ]);

        DB::connection('pgsql_migrations')->table('clinic_memberships')->insert([
            'id' => (string) Str::uuid(),
            'clinic_id' => $clinic->id,
            'user_id' => $user->id,
            'role' => $role,
            'is_active' => true,
            'created_at' => now(),
            'updated_at' => now(),
        ]);

        return $user;
    }
}
