<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\CreateInvoiceFromTreatmentPlanRequest;
use App\Http\Requests\Api\V1\StoreTreatmentItemRequest;
use App\Http\Requests\Api\V1\StoreTreatmentPlanRequest;
use App\Http\Requests\Api\V1\UpdateTreatmentItemRequest;
use App\Http\Requests\Api\V1\UpdateTreatmentPlanRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Services\Billing\CreateInvoiceFromTreatmentPlanAction;
use App\Services\PhilippineBillingCalculator;
use App\Support\ToothNotation;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

class TreatmentPlanController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly CreateInvoiceFromTreatmentPlanAction $createInvoiceAction,
        private readonly PhilippineBillingCalculator $billingCalculator,
    ) {}

    /**
     * GET /api/v1/patients/{patientId}/treatment-plans
     * Clinic staff (including receptionist for billing/scheduling coordination) may view plans.
     */
    public function index(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic staff may view patient treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $query = TreatmentPlan::query()
            ->with(['createdBy:id,name', 'items'])
            ->where('patient_id', $patient->id);

        $statusFilter = strtolower(trim((string) $request->query('status', '')));
        if ($statusFilter !== '' && in_array($statusFilter, TreatmentPlan::STATUSES, true)) {
            $query->where('status', $statusFilter);
        }

        $plans = $query
            ->orderByDesc('created_at')
            ->get();

        $serialized = $plans
            ->map(fn (TreatmentPlan $plan): array => $this->serializePlan($plan))
            ->values();

        $totalEstimatedCentavos = $serialized->sum(
            fn (array $plan): int => $plan['status'] === TreatmentPlan::STATUS_CANCELLED
                ? 0
                : (int) $plan['total_estimated_centavos']
        );

        return response()->json([
            'data' => $serialized,
            'meta' => [
                'patient_id' => $patient->id,
                'total_plans' => $serialized->count(),
                'total_estimated_centavos' => $totalEstimatedCentavos,
            ],
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/treatment-plans
     * Clinical roles only (owner, associate_dentist, hygienist).
     */
    public function store(StoreTreatmentPlanRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('create', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may create treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        $status = (string) ($data['status'] ?? TreatmentPlan::STATUS_DRAFT);
        $approvedAt = isset($data['approved_at'])
            ? Carbon::parse((string) $data['approved_at'])
            : ($status === TreatmentPlan::STATUS_APPROVED ? now() : null);

        $plan = TreatmentPlan::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'created_by_user_id' => $user->id,
            'title' => trim((string) $data['title']),
            'status' => $status,
            'notes' => isset($data['notes']) && trim((string) $data['notes']) !== ''
                ? trim((string) $data['notes'])
                : null,
            'approved_at' => $approvedAt,
        ]);

        $itemsPayload = $data['items'] ?? [];
        foreach ($itemsPayload as $index => $itemData) {
            TreatmentItem::query()->create([
                'clinic_id' => $clinic->id,
                'treatment_plan_id' => $plan->id,
                'phase_number' => (int) ($itemData['phase_number'] ?? 1),
                'tooth_fdi' => isset($itemData['tooth_fdi']) ? (int) $itemData['tooth_fdi'] : null,
                'procedure_code' => isset($itemData['procedure_code']) && trim((string) $itemData['procedure_code']) !== ''
                    ? trim((string) $itemData['procedure_code'])
                    : null,
                'description' => trim((string) $itemData['description']),
                'estimated_cost_centavos' => (int) ($itemData['estimated_cost_centavos'] ?? 0),
                'status' => (string) ($itemData['status'] ?? TreatmentItem::STATUS_PLANNED),
                'sort_order' => (int) ($itemData['sort_order'] ?? $index),
            ]);
        }

        $plan->load(['createdBy:id,name', 'items']);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_plan.created',
            'auditable_type' => TreatmentPlan::class,
            'auditable_id' => $plan->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'title' => $plan->title,
                'status' => $plan->status,
                'item_count' => $plan->items->count(),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Treatment plan created.',
            'treatment_plan' => $this->serializePlan($plan),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/patients/{patientId}/treatment-plans/{planId}
     */
    public function show(Request $request, string $patientId, string $planId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic staff may view patient treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->with(['createdBy:id,name', 'items'])
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('view', $plan)) {
            return response()->json([
                'message' => 'Only clinic staff may view patient treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        return response()->json([
            'treatment_plan' => $this->serializePlan($plan),
        ]);
    }

    /**
     * PATCH /api/v1/patients/{patientId}/treatment-plans/{planId}
     * Clinical roles only (owner, associate_dentist, hygienist).
     */
    public function update(UpdateTreatmentPlanRequest $request, string $patientId, string $planId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('updateAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may update treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->with('items')
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $plan)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may update treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();
        $previousStatus = $plan->status;

        if (array_key_exists('items', $data)) {
            $existingById = $plan->items->keyBy('id');
            foreach ($data['items'] as $index => $itemData) {
                $incomingId = $itemData['id'] ?? null;
                if ($incomingId !== null && ! $existingById->has($incomingId)) {
                    return response()->json([
                        'message' => 'One or more treatment item IDs do not belong to this treatment plan.',
                        'errors' => [
                            "items.{$index}.id" => ['The specified treatment item does not belong to this treatment plan.'],
                        ],
                    ], Response::HTTP_UNPROCESSABLE_ENTITY);
                }
            }
        }

        if (array_key_exists('title', $data)) {
            $plan->title = trim((string) $data['title']);
        }
        if (array_key_exists('status', $data)) {
            $plan->status = (string) $data['status'];
        }
        if (array_key_exists('notes', $data)) {
            $plan->notes = $data['notes'] !== null && trim((string) $data['notes']) !== ''
                ? trim((string) $data['notes'])
                : null;
        }
        if (array_key_exists('approved_at', $data)) {
            $plan->approved_at = $data['approved_at'] !== null
                ? Carbon::parse((string) $data['approved_at'])
                : null;
        } elseif ($plan->status === TreatmentPlan::STATUS_APPROVED && $plan->approved_at === null) {
            $plan->approved_at = now();
        }

        $plan->save();

        if (array_key_exists('items', $data)) {
            $existingById = $plan->items->keyBy('id');
            $retainedIds = [];

            foreach ($data['items'] as $index => $itemData) {
                $incomingId = $itemData['id'] ?? null;
                $attributes = [
                    'phase_number' => (int) ($itemData['phase_number'] ?? 1),
                    'tooth_fdi' => isset($itemData['tooth_fdi']) ? (int) $itemData['tooth_fdi'] : null,
                    'procedure_code' => isset($itemData['procedure_code']) && trim((string) $itemData['procedure_code']) !== ''
                        ? trim((string) $itemData['procedure_code'])
                        : null,
                    'description' => trim((string) $itemData['description']),
                    'estimated_cost_centavos' => (int) ($itemData['estimated_cost_centavos'] ?? 0),
                    'status' => (string) ($itemData['status'] ?? TreatmentItem::STATUS_PLANNED),
                    'sort_order' => (int) ($itemData['sort_order'] ?? $index),
                ];

                if ($incomingId !== null && $existingById->has($incomingId)) {
                    /** @var TreatmentItem $item */
                    $item = $existingById->get($incomingId);
                    $item->update($attributes);
                    $retainedIds[] = $item->id;
                } else {
                    $created = TreatmentItem::query()->create(array_merge($attributes, [
                        'clinic_id' => $clinic->id,
                        'treatment_plan_id' => $plan->id,
                    ]));
                    $retainedIds[] = $created->id;
                }
            }

            // RA 9484: soft-delete omitted items — NEVER hard-delete
            foreach ($existingById as $existingItem) {
                if (! in_array($existingItem->id, $retainedIds, true)) {
                    $existingItem->delete();
                }
            }
        }

        $plan->load(['createdBy:id,name', 'items']);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_plan.updated',
            'auditable_type' => TreatmentPlan::class,
            'auditable_id' => $plan->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'previous_status' => $previousStatus,
                'status' => $plan->status,
                'item_count' => $plan->items->count(),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Treatment plan updated.',
            'treatment_plan' => $this->serializePlan($plan),
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/treatment-plans/{planId}/approve
     * Clinical roles only. Transitions a draft/proposed plan to approved with approved_at timestamp.
     */
    public function approve(Request $request, string $patientId, string $planId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('updateAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may approve treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->with(['createdBy:id,name', 'items'])
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $plan)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may approve treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        if (in_array($plan->status, [TreatmentPlan::STATUS_CANCELLED, TreatmentPlan::STATUS_COMPLETED], true)) {
            return response()->json([
                'message' => "Cannot approve a treatment plan that is already {$plan->status}.",
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $previousStatus = $plan->status;
        $plan->status = TreatmentPlan::STATUS_APPROVED;
        $plan->approved_at = $plan->approved_at ?? now();
        $plan->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_plan.approved',
            'auditable_type' => TreatmentPlan::class,
            'auditable_id' => $plan->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'previous_status' => $previousStatus,
                'approved_at' => $plan->approved_at?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Treatment plan approved.',
            'treatment_plan' => $this->serializePlan($plan),
        ]);
    }

    /**
     * DELETE /api/v1/patients/{patientId}/treatment-plans/{planId}
     * Clinical roles only. Soft-deletes the plan and its items per RA 9484 (NEVER hard-delete).
     */
    public function destroy(Request $request, string $patientId, string $planId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('deleteAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may archive treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('delete', $plan)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may archive treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        // RA 9484 10-year retention: soft-delete items and plan tombstones only
        $plan->items()->delete();
        $plan->delete();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_plan.archived',
            'auditable_type' => TreatmentPlan::class,
            'auditable_id' => $plan->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'title' => $plan->title,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Treatment plan archived (retained under RA 9484 10-year retention policy).',
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/treatment-plans/{planId}/items
     * Clinical roles only. Adds a phased procedure item to an existing treatment plan.
     */
    public function storeItem(StoreTreatmentItemRequest $request, string $patientId, string $planId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('updateAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may add treatment items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $plan)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may add treatment items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();
        $nextOrder = (int) $plan->items()->count();

        $item = TreatmentItem::query()->create([
            'clinic_id' => $clinic->id,
            'treatment_plan_id' => $plan->id,
            'phase_number' => (int) ($data['phase_number'] ?? 1),
            'tooth_fdi' => isset($data['tooth_fdi']) ? (int) $data['tooth_fdi'] : null,
            'procedure_code' => isset($data['procedure_code']) && trim((string) $data['procedure_code']) !== ''
                ? trim((string) $data['procedure_code'])
                : null,
            'description' => trim((string) $data['description']),
            'estimated_cost_centavos' => (int) ($data['estimated_cost_centavos'] ?? 0),
            'status' => (string) ($data['status'] ?? TreatmentItem::STATUS_PLANNED),
            'sort_order' => (int) ($data['sort_order'] ?? $nextOrder),
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_item.created',
            'auditable_type' => TreatmentItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'treatment_plan_id' => $plan->id,
                'phase_number' => $item->phase_number,
                'tooth_fdi' => $item->tooth_fdi,
                'estimated_cost_centavos' => $item->estimated_cost_centavos,
            ],
            'ip_address' => $request->ip(),
        ]);

        $plan->load(['createdBy:id,name', 'items']);

        return response()->json([
            'message' => 'Treatment item added.',
            'item' => $this->serializeItem($item),
            'treatment_plan' => $this->serializePlan($plan),
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/patients/{patientId}/treatment-plans/{planId}/items/{itemId}
     * Clinical roles only. Updates a phased procedure item (e.g. phase, estimate, completion status).
     */
    public function updateItem(
        UpdateTreatmentItemRequest $request,
        string $patientId,
        string $planId,
        string $itemId,
    ): JsonResponse {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('updateAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may update treatment items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $plan)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may update treatment items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $item = TreatmentItem::query()
            ->where('treatment_plan_id', $plan->id)
            ->find($itemId);

        if ($item === null) {
            return response()->json(['message' => 'Treatment item not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        if (array_key_exists('phase_number', $data)) {
            $item->phase_number = (int) $data['phase_number'];
        }
        if (array_key_exists('tooth_fdi', $data)) {
            $item->tooth_fdi = $data['tooth_fdi'] !== null ? (int) $data['tooth_fdi'] : null;
        }
        if (array_key_exists('procedure_code', $data)) {
            $item->procedure_code = $data['procedure_code'] !== null && trim((string) $data['procedure_code']) !== ''
                ? trim((string) $data['procedure_code'])
                : null;
        }
        if (array_key_exists('description', $data)) {
            $item->description = trim((string) $data['description']);
        }
        if (array_key_exists('estimated_cost_centavos', $data)) {
            $item->estimated_cost_centavos = (int) $data['estimated_cost_centavos'];
        }
        if (array_key_exists('status', $data)) {
            $item->status = (string) $data['status'];
        }
        if (array_key_exists('sort_order', $data)) {
            $item->sort_order = (int) $data['sort_order'];
        }
        $item->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_item.updated',
            'auditable_type' => TreatmentItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'treatment_plan_id' => $plan->id,
                'status' => $item->status,
                'estimated_cost_centavos' => $item->estimated_cost_centavos,
            ],
            'ip_address' => $request->ip(),
        ]);

        $plan->load(['createdBy:id,name', 'items']);

        return response()->json([
            'message' => 'Treatment item updated.',
            'item' => $this->serializeItem($item),
            'treatment_plan' => $this->serializePlan($plan),
        ]);
    }

    /**
     * DELETE /api/v1/patients/{patientId}/treatment-plans/{planId}/items/{itemId}
     * Clinical roles only. Soft-deletes the treatment item per RA 9484.
     */
    public function destroyItem(
        Request $request,
        string $patientId,
        string $planId,
        string $itemId,
    ): JsonResponse {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('updateAny', TreatmentPlan::class)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may archive treatment items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $plan)) {
            return response()->json([
                'message' => 'Only clinic owners, associate dentists, and hygienists may archive treatment items.',
            ], Response::HTTP_FORBIDDEN);
        }

        $item = TreatmentItem::query()
            ->where('treatment_plan_id', $plan->id)
            ->find($itemId);

        if ($item === null) {
            return response()->json(['message' => 'Treatment item not found.'], Response::HTTP_NOT_FOUND);
        }

        $item->delete(); // SoftDeletes tombstone — NEVER hard-delete (RA 9484)

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'treatment_item.archived',
            'auditable_type' => TreatmentItem::class,
            'auditable_id' => $item->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'treatment_plan_id' => $plan->id,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        $plan->load(['createdBy:id,name', 'items']);

        return response()->json([
            'message' => 'Treatment item archived (retained under RA 9484 10-year retention policy).',
            'treatment_plan' => $this->serializePlan($plan),
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/treatment-plans/{planId}/create-invoice
     * Staff-only bridge converting unbilled completed (or explicitly selected) treatment items into an invoice.
     */
    public function createInvoice(
        CreateInvoiceFromTreatmentPlanRequest $request,
        string $patientId,
        string $planId,
    ): JsonResponse {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $isStaff = ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->where('is_active', true)
            ->exists();

        if (! $isStaff) {
            return response()->json([
                'message' => 'Only clinic staff may create invoices from treatment plans.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $plan = TreatmentPlan::query()
            ->where('patient_id', $patient->id)
            ->find($planId);

        if ($plan === null) {
            return response()->json(['message' => 'Treatment plan not found.'], Response::HTTP_NOT_FOUND);
        }

        $result = $this->createInvoiceAction->execute(
            clinic: $clinic,
            actor: $user,
            plan: $plan,
            payload: $request->validated(),
            ipAddress: $request->ip(),
        );

        /** @var Invoice $invoice */
        $invoice = $result['invoice'];
        $breakdown = $this->billingCalculator->calculate(
            subtotalCentavos: $invoice->subtotal_centavos,
            taxStatus: $invoice->tax_status_snapshot,
            isSeniorOrPwd: $invoice->is_senior_or_pwd,
        );

        return response()->json([
            'message' => 'Invoice created from treatment plan items.',
            'billed_item_ids' => $result['billed_item_ids'],
            'invoice' => [
                'id' => $invoice->id,
                'clinic_id' => $invoice->clinic_id,
                'patient_id' => $invoice->patient_id,
                'treatment_plan_id' => $invoice->treatment_plan_id,
                'dentist_user_id' => $invoice->dentist_user_id,
                'dentist_name' => $invoice->dentist?->name,
                'appointment_id' => $invoice->appointment_id,
                'invoice_number' => $invoice->invoice_number,
                'tax_status_snapshot' => $invoice->tax_status_snapshot,
                'is_senior_or_pwd' => $invoice->is_senior_or_pwd,
                'senior_pwd_id_number' => $invoice->senior_pwd_id_number,
                'subtotal_centavos' => $invoice->subtotal_centavos,
                'vatable_sales_centavos' => $breakdown->vatableSalesCentavos,
                'vat_exempt_sales_centavos' => $breakdown->vatExemptSalesCentavos,
                'less_vat_centavos' => $breakdown->lessVatCentavos,
                'vat_centavos' => $invoice->vat_centavos,
                'discount_centavos' => $invoice->discount_centavos,
                'total_centavos' => $invoice->total_centavos,
                'amount_paid_centavos' => 0,
                'balance_due_centavos' => $invoice->total_centavos,
                'status' => $invoice->status,
                'issued_at' => $invoice->issued_at?->toIso8601String(),
                'items' => $invoice->items->map(static fn (InvoiceItem $item): array => [
                    'id' => $item->id,
                    'treatment_item_id' => $item->treatment_item_id,
                    'procedure_id' => $item->procedure_id,
                    'dentist_user_id' => $item->dentist_user_id,
                    'dentist_name' => $item->dentist?->name,
                    'description' => $item->description,
                    'quantity' => $item->quantity,
                    'unit_price_centavos' => $item->unit_price_centavos,
                    'line_total_centavos' => $item->line_total_centavos,
                ])->values()->all(),
            ],
            'treatment_plan' => $this->serializePlan($result['treatment_plan']),
        ], Response::HTTP_CREATED);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializePlan(TreatmentPlan $plan): array
    {
        $items = $plan->relationLoaded('items') ? $plan->items : collect();

        $totalEstimatedCentavos = 0;
        /** @var array<int, array{phase_number: int, item_count: int, estimated_cost_centavos: int}> $phaseTotals */
        $phaseTotals = [];

        foreach ($items as $item) {
            $phase = (int) $item->phase_number;
            if (! array_key_exists($phase, $phaseTotals)) {
                $phaseTotals[$phase] = [
                    'phase_number' => $phase,
                    'item_count' => 0,
                    'estimated_cost_centavos' => 0,
                ];
            }

            $phaseTotals[$phase]['item_count']++;

            if ($item->status !== TreatmentItem::STATUS_CANCELLED) {
                $cost = (int) $item->estimated_cost_centavos;
                $phaseTotals[$phase]['estimated_cost_centavos'] += $cost;
                $totalEstimatedCentavos += $cost;
            }
        }

        ksort($phaseTotals);

        return [
            'id' => $plan->id,
            'clinic_id' => $plan->clinic_id,
            'patient_id' => $plan->patient_id,
            'created_by_user_id' => $plan->created_by_user_id,
            'created_by_name' => $plan->relationLoaded('createdBy') ? $plan->createdBy?->name : null,
            'title' => $plan->title,
            'status' => $plan->status,
            'notes' => $plan->notes,
            'approved_at' => $plan->approved_at?->toIso8601String(),
            'total_estimated_centavos' => $totalEstimatedCentavos,
            'phase_summaries' => array_values($phaseTotals),
            'items' => $items->map(fn (TreatmentItem $item): array => $this->serializeItem($item))->values(),
            'created_at' => $plan->created_at?->toIso8601String(),
            'updated_at' => $plan->updated_at?->toIso8601String(),
            'deleted_at' => $plan->deleted_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeItem(TreatmentItem $item): array
    {
        return [
            'id' => $item->id,
            'clinic_id' => $item->clinic_id,
            'treatment_plan_id' => $item->treatment_plan_id,
            'phase_number' => $item->phase_number,
            'tooth_fdi' => $item->tooth_fdi,
            'notation' => $item->tooth_fdi !== null ? ToothNotation::labels($item->tooth_fdi) : null,
            'procedure_code' => $item->procedure_code,
            'description' => $item->description,
            'estimated_cost_centavos' => $item->estimated_cost_centavos,
            'status' => $item->status,
            'sort_order' => $item->sort_order,
            'billed_at' => $item->billed_at?->toIso8601String(),
            'created_at' => $item->created_at?->toIso8601String(),
            'updated_at' => $item->updated_at?->toIso8601String(),
            'deleted_at' => $item->deleted_at?->toIso8601String(),
        ];
    }
}
