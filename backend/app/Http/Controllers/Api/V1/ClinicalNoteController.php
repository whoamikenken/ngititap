<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreClinicalNoteRequest;
use App\Http\Requests\Api\V1\UpdateClinicalNoteRequest;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicalNote;
use App\Models\Patient;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

/**
 * Private Clinical SOAP Notes (Subjective, Objective, Assessment, Plan).
 *
 * CRITICAL RBAC: `ClinicalNotePolicy` strictly denies `receptionist` and `patient`
 * from both reading (`GET`) and mutating (`POST`, `PATCH`, `DELETE`) clinical notes
 * (`403 Forbidden`), permitting only `owner`, `associate_dentist`, and `hygienist`.
 */
class ClinicalNoteController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/patients/{patientId}/clinical-notes
     */
    public function index(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', ClinicalNote::class)) {
            return response()->json([
                'message' => 'Access to private clinical SOAP notes is restricted to clinical staff.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $query = ClinicalNote::query()
            ->with(['author:id,name', 'appointment:id,scheduled_start,status,chair_label'])
            ->where('patient_id', $patient->id);

        $appointmentId = trim((string) $request->query('appointment_id', ''));
        if ($appointmentId !== '' && Str::isUuid($appointmentId)) {
            $query->where('appointment_id', $appointmentId);
        }

        $notes = $query
            ->orderByDesc('recorded_at')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => $notes
                ->map(fn (ClinicalNote $note): array => $this->serializeNote($note))
                ->values(),
            'meta' => [
                'patient_id' => $patient->id,
                'total_notes' => $notes->count(),
            ],
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/clinical-notes
     */
    public function store(StoreClinicalNoteRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('create', ClinicalNote::class)) {
            return response()->json([
                'message' => 'Only clinical staff may create private clinical SOAP notes.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        $appointmentId = $data['appointment_id'] ?? null;

        if ($appointmentId !== null) {
            $appointmentExists = Appointment::query()
                ->where('patient_id', $patient->id)
                ->where('id', $appointmentId)
                ->exists();

            if (! $appointmentExists) {
                return response()->json([
                    'message' => 'The selected appointment does not belong to this patient in the active clinic.',
                    'errors' => [
                        'appointment_id' => ['The selected appointment is invalid for this patient.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $note = ClinicalNote::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'author_user_id' => $user->id,
            'appointment_id' => $appointmentId,
            'subjective' => trim((string) $data['subjective']),
            'objective' => trim((string) $data['objective']),
            'assessment' => trim((string) $data['assessment']),
            'plan' => trim((string) $data['plan']),
            'recorded_at' => isset($data['recorded_at'])
                ? Carbon::parse((string) $data['recorded_at'])
                : now(),
        ]);

        // Log metadata only (avoid duplicating private clinical note body in audit_logs)
        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinical_note.created',
            'auditable_type' => ClinicalNote::class,
            'auditable_id' => $note->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'appointment_id' => $note->appointment_id,
                'recorded_at' => $note->recorded_at?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        $note->load(['author:id,name', 'appointment:id,scheduled_start,status,chair_label']);

        return response()->json([
            'message' => 'Clinical SOAP note recorded.',
            'clinical_note' => $this->serializeNote($note),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/patients/{patientId}/clinical-notes/{noteId}
     */
    public function show(Request $request, string $patientId, string $noteId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', ClinicalNote::class)) {
            return response()->json([
                'message' => 'Access to private clinical SOAP notes is restricted to clinical staff.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $note = ClinicalNote::query()
            ->with(['author:id,name', 'appointment:id,scheduled_start,status,chair_label'])
            ->where('patient_id', $patient->id)
            ->find($noteId);

        if ($note === null) {
            return response()->json(['message' => 'Clinical note not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('view', $note)) {
            return response()->json([
                'message' => 'Access to private clinical SOAP notes is restricted to clinical staff.',
            ], Response::HTTP_FORBIDDEN);
        }

        return response()->json([
            'clinical_note' => $this->serializeNote($note),
        ]);
    }

    /**
     * PATCH /api/v1/patients/{patientId}/clinical-notes/{noteId}
     */
    public function update(UpdateClinicalNoteRequest $request, string $patientId, string $noteId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('updateAny', ClinicalNote::class)) {
            return response()->json([
                'message' => 'Only clinical staff may update private clinical SOAP notes.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $note = ClinicalNote::query()
            ->where('patient_id', $patient->id)
            ->find($noteId);

        if ($note === null) {
            return response()->json(['message' => 'Clinical note not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $note)) {
            return response()->json([
                'message' => 'Only clinical staff may update private clinical SOAP notes.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        if (array_key_exists('appointment_id', $data)) {
            $appointmentId = $data['appointment_id'];
            if ($appointmentId !== null) {
                $appointmentExists = Appointment::query()
                    ->where('patient_id', $patient->id)
                    ->where('id', $appointmentId)
                    ->exists();

                if (! $appointmentExists) {
                    return response()->json([
                        'message' => 'The selected appointment does not belong to this patient in the active clinic.',
                        'errors' => [
                            'appointment_id' => ['The selected appointment is invalid for this patient.'],
                        ],
                    ], Response::HTTP_UNPROCESSABLE_ENTITY);
                }
            }
            $note->appointment_id = $appointmentId;
        }

        if (array_key_exists('subjective', $data)) {
            $note->subjective = trim((string) $data['subjective']);
        }
        if (array_key_exists('objective', $data)) {
            $note->objective = trim((string) $data['objective']);
        }
        if (array_key_exists('assessment', $data)) {
            $note->assessment = trim((string) $data['assessment']);
        }
        if (array_key_exists('plan', $data)) {
            $note->plan = trim((string) $data['plan']);
        }
        if (array_key_exists('recorded_at', $data) && $data['recorded_at'] !== null) {
            $note->recorded_at = Carbon::parse((string) $data['recorded_at']);
        }

        $note->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinical_note.updated',
            'auditable_type' => ClinicalNote::class,
            'auditable_id' => $note->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'appointment_id' => $note->appointment_id,
                'updated_fields' => array_keys($data),
            ],
            'ip_address' => $request->ip(),
        ]);

        $note->load(['author:id,name', 'appointment:id,scheduled_start,status,chair_label']);

        return response()->json([
            'message' => 'Clinical SOAP note updated.',
            'clinical_note' => $this->serializeNote($note),
        ]);
    }

    /**
     * DELETE /api/v1/patients/{patientId}/clinical-notes/{noteId}
     * Clinical roles only. Soft-deletes per RA 9484 10-year retention (NEVER hard-delete).
     */
    public function destroy(Request $request, string $patientId, string $noteId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('deleteAny', ClinicalNote::class)) {
            return response()->json([
                'message' => 'Only clinical staff may archive private clinical SOAP notes.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $note = ClinicalNote::query()
            ->where('patient_id', $patient->id)
            ->find($noteId);

        if ($note === null) {
            return response()->json(['message' => 'Clinical note not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('delete', $note)) {
            return response()->json([
                'message' => 'Only clinical staff may archive private clinical SOAP notes.',
            ], Response::HTTP_FORBIDDEN);
        }

        $note->delete(); // SoftDeletes tombstone — NEVER hard-delete (RA 9484)

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinical_note.archived',
            'auditable_type' => ClinicalNote::class,
            'auditable_id' => $note->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Clinical SOAP note archived (retained under RA 9484 10-year retention policy).',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeNote(ClinicalNote $note): array
    {
        return [
            'id' => $note->id,
            'clinic_id' => $note->clinic_id,
            'patient_id' => $note->patient_id,
            'author_user_id' => $note->author_user_id,
            'author_name' => $note->relationLoaded('author') ? $note->author?->name : null,
            'appointment_id' => $note->appointment_id,
            'appointment' => $note->relationLoaded('appointment') && $note->appointment !== null
                ? [
                    'id' => $note->appointment->id,
                    'scheduled_start' => $note->appointment->scheduled_start?->toIso8601String(),
                    'status' => $note->appointment->status,
                    'chair_label' => $note->appointment->chair_label,
                ]
                : null,
            'subjective' => $note->subjective,
            'objective' => $note->objective,
            'assessment' => $note->assessment,
            'plan' => $note->plan,
            'recorded_at' => $note->recorded_at?->toIso8601String(),
            'created_at' => $note->created_at?->toIso8601String(),
            'updated_at' => $note->updated_at?->toIso8601String(),
            'deleted_at' => $note->deleted_at?->toIso8601String(),
        ];
    }
}
