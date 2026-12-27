<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreLabCaseRequest;
use App\Http\Requests\Api\V1\TransitionLabCaseStatusRequest;
use App\Http\Requests\Api\V1\UpdateLabCaseRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\LabCase;
use App\Models\Patient;
use App\Models\User;
use App\Support\PaginationHelper;
use App\Support\ToothNotation;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class LabCaseController extends Controller
{
    private const STAFF_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    private const PROVIDER_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/lab-cases
     * Staff-only dental lab case tracker with status, patient, dentist, and search filters.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view dental lab cases.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = LabCase::query()->with([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $statusParam = trim((string) $request->query('status', ''));
        if ($statusParam !== '') {
            $statuses = array_values(array_filter(array_map(
                static fn (string $s): string => strtolower(trim($s)),
                explode(',', $statusParam)
            )));
            $invalid = array_diff($statuses, LabCase::STATUSES);
            if ($invalid !== []) {
                return response()->json([
                    'message' => 'Invalid status filter.',
                    'errors' => [
                        'status' => ['Status must be one of: '.implode(', ', LabCase::STATUSES).'.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->whereIn('status', $statuses);
        }

        $patientId = trim((string) $request->query('patient_id', ''));
        if ($patientId !== '') {
            if (! Str::isUuid($patientId)) {
                return response()->json([
                    'message' => 'Invalid patient_id filter.',
                    'errors' => ['patient_id' => ['Must be a valid UUID.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('patient_id', $patientId);
        }

        $dentistId = trim((string) $request->query('dentist_user_id', ''));
        if ($dentistId !== '') {
            if (! Str::isUuid($dentistId)) {
                return response()->json([
                    'message' => 'Invalid dentist_user_id filter.',
                    'errors' => ['dentist_user_id' => ['Must be a valid UUID.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('dentist_user_id', $dentistId);
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(function ($q) use ($like): void {
                $q->where('lab_name', 'ilike', $like)
                    ->orWhere('case_type', 'ilike', $like)
                    ->orWhere('shade', 'ilike', $like)
                    ->orWhere('notes', 'ilike', $like)
                    ->orWhereHas('patient', function ($pq) use ($like): void {
                        $pq->withTrashed()->where(function ($inner) use ($like): void {
                            $inner->where('first_name', 'ilike', $like)
                                ->orWhere('last_name', 'ilike', $like)
                                ->orWhere('phone', 'ilike', $like);
                        });
                    });
            });
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderByRaw('due_at ASC NULLS LAST')
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $cases = collect($paginator->items());

        $activeCount = LabCase::query()
            ->whereIn('status', LabCase::ACTIVE_STATUSES)
            ->count();

        $overdueCount = LabCase::query()
            ->whereIn('status', LabCase::PENDING_LAB_RETURN_STATUSES)
            ->whereNotNull('due_at')
            ->where('due_at', '<', now())
            ->count();

        return response()->json([
            'data' => $cases->map(fn (LabCase $labCase): array => $this->serializeLabCase($labCase))->values(),
            'meta' => [
                'total' => $cases->count(),
                'active_count' => $activeCount,
                'overdue_count' => $overdueCount,
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * GET /api/v1/lab-cases/{caseId}
     * Staff-only single lab case view (PostgreSQL RLS returns 404 for other clinics' UUIDs).
     */
    public function show(Request $request, string $caseId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view dental lab cases.',
            ], Response::HTTP_FORBIDDEN);
        }

        $labCase = LabCase::query()
            ->with([
                'patient' => static fn ($q) => $q->withTrashed(),
                'dentist',
            ])
            ->find($caseId);

        if ($labCase === null) {
            return response()->json(['message' => 'Lab case not found.'], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'lab_case' => $this->serializeLabCase($labCase),
        ]);
    }

    /**
     * POST /api/v1/lab-cases
     * Staff-only creation of a dental lab case (validates patient belongs to active clinic via RLS).
     */
    public function store(StoreLabCaseRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may create dental lab cases.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $patient = Patient::query()->find($data['patient_id']);
        if ($patient === null) {
            return response()->json([
                'message' => 'Selected patient was not found in this clinic.',
                'errors' => ['patient_id' => ['Selected patient was not found in this clinic.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $dentistUserId = $data['dentist_user_id'] ?? null;
        if ($dentistUserId !== null && ! $this->isActiveClinicProvider($dentistUserId)) {
            return response()->json([
                'message' => 'Selected dentist is not an active clinical provider in this clinic.',
                'errors' => ['dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $labCase = LabCase::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $dentistUserId,
            'lab_name' => $data['lab_name'],
            'case_type' => $data['case_type'],
            'tooth_fdi' => isset($data['tooth_fdi']) ? (int) $data['tooth_fdi'] : null,
            'shade' => $data['shade'] ?? null,
            'status' => $data['status'],
            'sent_at' => isset($data['sent_at']) ? Carbon::parse((string) $data['sent_at']) : null,
            'due_at' => isset($data['due_at']) ? Carbon::parse((string) $data['due_at']) : null,
            'lab_fee_centavos' => (int) $data['lab_fee_centavos'],
            'notes' => $data['notes'] ?? null,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'lab_case.created',
            'auditable_type' => LabCase::class,
            'auditable_id' => $labCase->id,
            'metadata_json' => [
                'patient_id' => $labCase->patient_id,
                'dentist_user_id' => $labCase->dentist_user_id,
                'lab_name' => $labCase->lab_name,
                'case_type' => $labCase->case_type,
                'tooth_fdi' => $labCase->tooth_fdi,
                'shade' => $labCase->shade,
                'status' => $labCase->status,
                'due_at' => $labCase->due_at?->toIso8601String(),
                'lab_fee_centavos' => $labCase->lab_fee_centavos,
            ],
            'ip_address' => $request->ip(),
        ]);

        $labCase->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Lab case created successfully.',
            'lab_case' => $this->serializeLabCase($labCase),
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/lab-cases/{caseId}
     * Staff-only update of dental lab case details, due date, or lab fee.
     */
    public function update(UpdateLabCaseRequest $request, string $caseId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may update dental lab cases.',
            ], Response::HTTP_FORBIDDEN);
        }

        $labCase = LabCase::query()->find($caseId);
        if ($labCase === null) {
            return response()->json(['message' => 'Lab case not found.'], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();

        $effectiveDentistId = array_key_exists('dentist_user_id', $validated)
            ? $validated['dentist_user_id']
            : $labCase->dentist_user_id;

        if ($effectiveDentistId !== null && ! $this->isActiveClinicProvider($effectiveDentistId)) {
            return response()->json([
                'message' => 'Selected dentist is not an active clinical provider in this clinic.',
                'errors' => ['dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $effectiveSentAt = array_key_exists('sent_at', $validated)
            ? ($validated['sent_at'] !== null ? Carbon::parse((string) $validated['sent_at']) : null)
            : $labCase->sent_at?->copy();

        $effectiveDueAt = array_key_exists('due_at', $validated)
            ? ($validated['due_at'] !== null ? Carbon::parse((string) $validated['due_at']) : null)
            : $labCase->due_at?->copy();

        if ($effectiveSentAt !== null && $effectiveDueAt !== null && $effectiveDueAt->lt($effectiveSentAt)) {
            return response()->json([
                'message' => 'The due date must be on or after the sent date.',
                'errors' => ['due_at' => ['The due date must be on or after the sent date.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $labCase->fill($validated);
        $labCase->sent_at = $effectiveSentAt;
        $labCase->due_at = $effectiveDueAt;
        $labCase->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'lab_case.updated',
            'auditable_type' => LabCase::class,
            'auditable_id' => $labCase->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
            ],
            'ip_address' => $request->ip(),
        ]);

        $labCase->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Lab case updated.',
            'lab_case' => $this->serializeLabCase($labCase),
        ]);
    }

    /**
     * PATCH /api/v1/lab-cases/{caseId}/status
     * Staff-only lifecycle status transition with automatic received_at / delivered_at timestamps.
     */
    public function transitionStatus(TransitionLabCaseStatusRequest $request, string $caseId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may update dental lab case statuses.',
            ], Response::HTTP_FORBIDDEN);
        }

        $labCase = LabCase::query()->find($caseId);
        if ($labCase === null) {
            return response()->json(['message' => 'Lab case not found.'], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();
        $previousStatus = $labCase->status;
        $targetStatus = (string) $validated['status'];

        if (! LabCase::canTransition($previousStatus, $targetStatus)) {
            $allowed = LabCase::ALLOWED_TRANSITIONS[$previousStatus] ?? [];
            $allowedText = $allowed === [] ? 'none (terminal status)' : implode(', ', $allowed);

            return response()->json([
                'message' => "Cannot transition lab case from '{$previousStatus}' to '{$targetStatus}'.",
                'errors' => [
                    'status' => ["Invalid status transition from '{$previousStatus}' to '{$targetStatus}'. Allowed next statuses: {$allowedText}."],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $labCase->status = $targetStatus;

        if ($targetStatus === LabCase::STATUS_RECEIVED && $labCase->received_at === null) {
            $labCase->received_at = now();
        }

        if ($targetStatus === LabCase::STATUS_DELIVERED && $labCase->delivered_at === null) {
            $labCase->delivered_at = now();
        }

        if (array_key_exists('notes', $validated)) {
            $labCase->notes = $validated['notes'];
        }

        $labCase->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'lab_case.status_changed',
            'auditable_type' => LabCase::class,
            'auditable_id' => $labCase->id,
            'metadata_json' => [
                'from_status' => $previousStatus,
                'to_status' => $targetStatus,
                'received_at' => $labCase->received_at?->toIso8601String(),
                'delivered_at' => $labCase->delivered_at?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        $labCase->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => "Lab case transitioned to {$targetStatus}.",
            'lab_case' => $this->serializeLabCase($labCase),
        ]);
    }

    /**
     * DELETE /api/v1/lab-cases/{caseId}
     * Staff-only soft-delete (NEVER hard-delete — RA 9484 clinical record retention).
     */
    public function destroy(Request $request, string $caseId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may archive dental lab cases.',
            ], Response::HTTP_FORBIDDEN);
        }

        $labCase = LabCase::query()->find($caseId);
        if ($labCase === null) {
            return response()->json(['message' => 'Lab case not found.'], Response::HTTP_NOT_FOUND);
        }

        $previousStatus = $labCase->status;
        $labCase->delete(); // SoftDeletes tombstone — RA 9484 retention

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'lab_case.archived',
            'auditable_type' => LabCase::class,
            'auditable_id' => $labCase->id,
            'metadata_json' => [
                'previous_status' => $previousStatus,
                'lab_name' => $labCase->lab_name,
                'case_type' => $labCase->case_type,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Lab case archived (soft-deleted under RA 9484 retention policy).',
        ]);
    }

    /**
     * @param  list<string>  $roles
     */
    private function hasRole(User $user, array $roles): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', $roles)
            ->where('is_active', true)
            ->exists();
    }

    private function isActiveClinicProvider(string $userId): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $userId)
            ->whereIn('role', self::PROVIDER_ROLES)
            ->where('is_active', true)
            ->exists();
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeLabCase(LabCase $labCase): array
    {
        return [
            'id' => $labCase->id,
            'clinic_id' => $labCase->clinic_id,
            'patient_id' => $labCase->patient_id,
            'dentist_user_id' => $labCase->dentist_user_id,
            'lab_name' => $labCase->lab_name,
            'case_type' => $labCase->case_type,
            'tooth_fdi' => $labCase->tooth_fdi,
            'notation' => $labCase->tooth_fdi !== null ? ToothNotation::labels($labCase->tooth_fdi) : null,
            'shade' => $labCase->shade,
            'status' => $labCase->status,
            'is_overdue' => $labCase->isOverdue(),
            'sent_at' => $labCase->sent_at?->toIso8601String(),
            'due_at' => $labCase->due_at?->toIso8601String(),
            'received_at' => $labCase->received_at?->toIso8601String(),
            'delivered_at' => $labCase->delivered_at?->toIso8601String(),
            'lab_fee_centavos' => $labCase->lab_fee_centavos,
            'notes' => $labCase->notes,
            'created_at' => $labCase->created_at?->toIso8601String(),
            'updated_at' => $labCase->updated_at?->toIso8601String(),
            'deleted_at' => $labCase->deleted_at?->toIso8601String(),
            'patient' => $labCase->relationLoaded('patient') && $labCase->patient !== null
                ? [
                    'id' => $labCase->patient->id,
                    'first_name' => $labCase->patient->first_name,
                    'last_name' => $labCase->patient->last_name,
                    'phone' => $labCase->patient->phone,
                ]
                : null,
            'dentist' => $labCase->relationLoaded('dentist') && $labCase->dentist !== null
                ? [
                    'id' => $labCase->dentist->id,
                    'name' => $labCase->dentist->name,
                ]
                : null,
        ];
    }
}
