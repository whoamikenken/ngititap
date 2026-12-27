<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreCarePacketRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\InAppNotification;
use App\Models\Patient;
use App\Models\PatientCarePacket;
use App\Models\User;
use App\Support\ToothNotation;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Clinician Post-Procedure Care & Rx Packets (/api/v1/patients/{patientId}/care-packets).
 *
 * RBAC: Clinical staff only (`owner`, `associate_dentist`, `hygienist`).
 * RA 9484: Soft-delete only — NEVER hard-delete clinical records.
 */
class CarePacketController extends Controller
{
    private const CLINICAL_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/patients/{patientId}/care-packets
     */
    public function index(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasClinicalRole($user)) {
            return response()->json([
                'message' => 'Only clinical staff may view patient care packets.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $packets = PatientCarePacket::query()
            ->with('dentist:id,name')
            ->where('patient_id', $patient->id)
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => $packets->map(fn (PatientCarePacket $packet): array => self::serializePacket($packet))->values(),
            'meta' => [
                'patient_id' => $patient->id,
                'total' => $packets->count(),
            ],
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/care-packets
     */
    public function store(StoreCarePacketRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasClinicalRole($user)) {
            return response()->json([
                'message' => 'Only clinical staff may issue post-procedure care packets.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        $dentistUserId = isset($data['dentist_user_id']) && is_string($data['dentist_user_id'])
            ? $data['dentist_user_id']
            : $user->id;

        if ($dentistUserId !== $user->id) {
            $validDentist = ClinicMembership::query()
                ->where('user_id', $dentistUserId)
                ->whereIn('role', self::CLINICAL_ROLES)
                ->where('is_active', true)
                ->exists();

            if (! $validDentist) {
                return response()->json([
                    'message' => 'Selected prescribing dentist is not an active clinical provider in this clinic.',
                    'errors' => [
                        'dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $medications = array_values(array_map(
            static fn (array $med): array => [
                'name' => trim((string) $med['name']),
                'dosage' => trim((string) $med['dosage']),
                'frequency' => trim((string) $med['frequency']),
                'duration' => trim((string) $med['duration']),
                'notes' => isset($med['notes']) && trim((string) $med['notes']) !== ''
                    ? trim((string) $med['notes'])
                    : null,
            ],
            $data['medications_json'] ?? [],
        ));

        $careInstructions = array_values(array_map(
            static fn (array $item): array => [
                'title' => trim((string) $item['title']),
                'detail' => trim((string) $item['detail']),
                'is_warning' => (bool) ($item['is_warning'] ?? false),
            ],
            $data['care_instructions_json'] ?? [],
        ));

        $packet = PatientCarePacket::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $dentistUserId,
            'procedure_title' => trim((string) $data['procedure_title']),
            'tooth_fdi' => isset($data['tooth_fdi']) ? (int) $data['tooth_fdi'] : null,
            'medications_json' => $medications,
            'care_instructions_json' => $careInstructions,
            'notes' => isset($data['notes']) && trim((string) $data['notes']) !== ''
                ? trim((string) $data['notes'])
                : null,
        ]);

        $notificationId = null;
        if ($patient->user_id !== null) {
            $notification = InAppNotification::query()->create([
                'clinic_id' => $clinic->id,
                'user_id' => $patient->user_id,
                'title' => 'New Post-Procedure Care & Rx',
                'body' => "Your care instructions and prescriptions for {$packet->procedure_title} are ready to review.",
                'category' => InAppNotification::CATEGORY_CARE_RX,
            ]);
            $notificationId = $notification->id;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'care_packet.created',
            'auditable_type' => PatientCarePacket::class,
            'auditable_id' => $packet->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'procedure_title' => $packet->procedure_title,
                'tooth_fdi' => $packet->tooth_fdi,
                'medications_count' => count($medications),
                'instructions_count' => count($careInstructions),
                'notification_id' => $notificationId,
            ],
            'ip_address' => $request->ip(),
        ]);

        $packet->load('dentist:id,name');

        return response()->json([
            'message' => 'Post-procedure care packet created.',
            'care_packet' => self::serializePacket($packet),
        ], Response::HTTP_CREATED);
    }

    /**
     * DELETE /api/v1/patients/{patientId}/care-packets/{packetId}
     */
    public function destroy(Request $request, string $patientId, string $packetId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasClinicalRole($user)) {
            return response()->json([
                'message' => 'Only clinical staff may archive care packets.',
            ], Response::HTTP_FORBIDDEN);
        }

        $packet = PatientCarePacket::query()
            ->where('patient_id', $patientId)
            ->find($packetId);

        if ($packet === null) {
            return response()->json(['message' => 'Care packet not found.'], Response::HTTP_NOT_FOUND);
        }

        $packet->delete(); // SoftDeletes (RA 9484)

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'care_packet.deleted',
            'auditable_type' => PatientCarePacket::class,
            'auditable_id' => $packet->id,
            'metadata_json' => [
                'patient_id' => $packet->patient_id,
                'procedure_title' => $packet->procedure_title,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Care packet archived.',
        ]);
    }

    private function hasClinicalRole(User $user): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', self::CLINICAL_ROLES)
            ->where('is_active', true)
            ->exists();
    }

    /**
     * @return array<string, mixed>
     */
    public static function serializePacket(PatientCarePacket $packet): array
    {
        return [
            'id' => $packet->id,
            'clinic_id' => $packet->clinic_id,
            'patient_id' => $packet->patient_id,
            'dentist_user_id' => $packet->dentist_user_id,
            'dentist_name' => $packet->relationLoaded('dentist') ? $packet->dentist?->name : null,
            'procedure_title' => $packet->procedure_title,
            'tooth_fdi' => $packet->tooth_fdi,
            'tooth_notation' => $packet->tooth_fdi !== null ? ToothNotation::labels($packet->tooth_fdi) : null,
            'medications' => array_values($packet->medications_json ?? []),
            'care_instructions' => array_values($packet->care_instructions_json ?? []),
            'acknowledged_at' => $packet->acknowledged_at?->toIso8601String(),
            'notes' => $packet->notes,
            'created_at' => $packet->created_at?->toIso8601String(),
            'updated_at' => $packet->updated_at?->toIso8601String(),
        ];
    }
}
