<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreOdontogramEntryRequest;
use App\Models\AuditLog;
use App\Models\OdontogramEntry;
use App\Models\Patient;
use App\Support\ToothNotation;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

class OdontogramController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/patients/{patientId}/odontogram
     * Staff-only read of a patient's 5-surface FDI odontogram entries with notation mapping.
     */
    public function index(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', OdontogramEntry::class)) {
            return response()->json([
                'message' => 'Only clinic staff may view patient odontogram charts.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $defaultNotation = in_array($clinic->default_tooth_notation, ToothNotation::NOTATIONS, true)
            ? $clinic->default_tooth_notation
            : ToothNotation::NOTATION_FDI;

        $requestedNotation = strtolower(trim((string) $request->query('notation', $defaultNotation)));
        $displayNotation = in_array($requestedNotation, ToothNotation::NOTATIONS, true)
            ? $requestedNotation
            : $defaultNotation;

        $entries = OdontogramEntry::query()
            ->with('recordedBy:id,name')
            ->where('patient_id', $patient->id)
            ->orderByDesc('recorded_at')
            ->orderByDesc('created_at')
            ->get();

        return response()->json([
            'data' => $entries
                ->map(fn (OdontogramEntry $entry): array => $this->serializeEntry($entry, $displayNotation))
                ->values(),
            'meta' => [
                'patient_id' => $patient->id,
                'default_tooth_notation' => $defaultNotation,
                'display_notation' => $displayNotation,
                'total_entries' => $entries->count(),
            ],
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/odontogram
     * Clinical staff only (owner, associate_dentist, hygienist). Receptionist and patient receive 403.
     */
    public function store(StoreOdontogramEntryRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('create', OdontogramEntry::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may record odontogram findings.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();

        $entry = OdontogramEntry::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'recorded_by_user_id' => $user->id,
            'tooth_fdi' => (int) $data['tooth_fdi'],
            'surface' => $data['surface'],
            'condition_code' => $data['condition_code'],
            'notes' => isset($data['notes']) && trim((string) $data['notes']) !== ''
                ? trim((string) $data['notes'])
                : null,
            'recorded_at' => isset($data['recorded_at'])
                ? Carbon::parse((string) $data['recorded_at'])
                : now(),
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'odontogram.entry_recorded',
            'auditable_type' => OdontogramEntry::class,
            'auditable_id' => $entry->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'tooth_fdi' => $entry->tooth_fdi,
                'surface' => $entry->surface,
                'condition_code' => $entry->condition_code,
            ],
            'ip_address' => $request->ip(),
        ]);

        $defaultNotation = in_array($clinic->default_tooth_notation, ToothNotation::NOTATIONS, true)
            ? $clinic->default_tooth_notation
            : ToothNotation::NOTATION_FDI;

        return response()->json([
            'message' => 'Odontogram entry recorded.',
            'entry' => $this->serializeEntry($entry->load('recordedBy:id,name'), $defaultNotation),
        ], Response::HTTP_CREATED);
    }

    /**
     * DELETE /api/v1/patients/{patientId}/odontogram/{entryId}
     * Clinical staff only (owner, associate_dentist, hygienist). Performs RA 9484 soft-delete tombstone.
     */
    public function destroy(Request $request, string $patientId, string $entryId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('deleteAny', OdontogramEntry::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may archive odontogram findings.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $entry = OdontogramEntry::query()
            ->where('patient_id', $patient->id)
            ->find($entryId);

        if ($entry === null) {
            return response()->json(['message' => 'Odontogram entry not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('delete', $entry)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may archive odontogram findings.',
            ], Response::HTTP_FORBIDDEN);
        }

        $entry->delete(); // SoftDeletes tombstone — NEVER hard-delete (RA 9484)

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'odontogram.entry_archived',
            'auditable_type' => OdontogramEntry::class,
            'auditable_id' => $entry->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'tooth_fdi' => $entry->tooth_fdi,
                'surface' => $entry->surface,
                'condition_code' => $entry->condition_code,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Odontogram entry archived (retained under RA 9484 10-year retention policy).',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeEntry(OdontogramEntry $entry, string $displayNotation): array
    {
        return [
            'id' => $entry->id,
            'clinic_id' => $entry->clinic_id,
            'patient_id' => $entry->patient_id,
            'recorded_by_user_id' => $entry->recorded_by_user_id,
            'recorded_by_name' => $entry->relationLoaded('recordedBy') ? $entry->recordedBy?->name : null,
            'tooth_fdi' => $entry->tooth_fdi,
            'display_tooth' => ToothNotation::format($entry->tooth_fdi, $displayNotation),
            'notation' => ToothNotation::labels($entry->tooth_fdi),
            'surface' => $entry->surface,
            'condition_code' => $entry->condition_code,
            'notes' => $entry->notes,
            'recorded_at' => $entry->recorded_at?->toIso8601String(),
            'created_at' => $entry->created_at?->toIso8601String(),
            'updated_at' => $entry->updated_at?->toIso8601String(),
            'deleted_at' => $entry->deleted_at?->toIso8601String(),
        ];
    }
}
