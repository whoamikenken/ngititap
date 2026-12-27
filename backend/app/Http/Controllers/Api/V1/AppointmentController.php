<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Events\AppointmentApproved;
use App\Events\AppointmentDeclined;
use App\Events\AppointmentStatusChanged;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreAppointmentRequest;
use App\Http\Requests\Api\V1\TransitionAppointmentStatusRequest;
use App\Http\Requests\Api\V1\UpdateAppointmentRequest;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\User;
use App\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class AppointmentController extends Controller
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
     * GET /api/v1/appointments
     * Staff-only daily schedule & walk-in queue list with dentist/date/status/visit_type filters.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view the clinic schedule and walk-in queue.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = Appointment::query()
            ->with([
                'patient' => static fn ($q) => $q->withTrashed(),
                'dentist',
            ]);

        // Optional date filter (YYYY-MM-DD): matches appointments overlapping that clinic-local day
        $dateParam = trim((string) $request->query('date', ''));
        if ($dateParam !== '') {
            if (! preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateParam)) {
                return response()->json([
                    'message' => 'Invalid date filter format. Expected YYYY-MM-DD.',
                    'errors' => ['date' => ['Date must be formatted as YYYY-MM-DD.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $tz = $clinic->resolvedTimezone();
            $dayStartLocal = Carbon::createFromFormat('!Y-m-d', $dateParam, $tz);
            if ($dayStartLocal === false || $dayStartLocal->format('Y-m-d') !== $dateParam) {
                return response()->json([
                    'message' => 'Invalid calendar date for date filter.',
                    'errors' => ['date' => ['Date must be a valid calendar date formatted as YYYY-MM-DD.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $dayStartUtc = $dayStartLocal->copy()->utc();
            $dayEndUtc = $dayStartLocal->copy()->addDay()->utc();

            $query->where('scheduled_start', '<', $dayEndUtc)
                ->where('scheduled_end', '>', $dayStartUtc);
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

        $statusParam = trim((string) $request->query('status', ''));
        if ($statusParam !== '') {
            $statuses = array_values(array_filter(array_map('trim', explode(',', $statusParam))));
            $invalid = array_diff($statuses, Appointment::STATUSES);
            if ($invalid !== []) {
                return response()->json([
                    'message' => 'Invalid status filter.',
                    'errors' => ['status' => ['Status must be one of: '.implode(', ', Appointment::STATUSES).'.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->whereIn('status', $statuses);
        }

        $visitType = trim((string) $request->query('visit_type', ''));
        if ($visitType !== '') {
            if (! in_array($visitType, Appointment::VISIT_TYPES, true)) {
                return response()->json([
                    'message' => 'Invalid visit_type filter.',
                    'errors' => ['visit_type' => ['Visit type must be appointment or walk_in.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('visit_type', $visitType);
        }

        $appointments = $query
            ->orderBy('scheduled_start')
            ->orderBy('created_at')
            ->limit(250)
            ->get();

        $providers = ClinicMembership::query()
            ->with('user')
            ->whereIn('role', self::PROVIDER_ROLES)
            ->where('is_active', true)
            ->get()
            ->filter(static fn (ClinicMembership $m): bool => $m->user !== null)
            ->map(static fn (ClinicMembership $m): array => [
                'id' => $m->user->id,
                'name' => $m->user->name,
                'role' => $m->role,
            ])
            ->sortBy('name')
            ->values()
            ->all();

        return response()->json([
            'data' => $appointments->map(fn (Appointment $a): array => $this->serializeAppointment($a))->values(),
            'meta' => [
                'total' => $appointments->count(),
                'walk_in_waiting_count' => $appointments->where('visit_type', Appointment::VISIT_TYPE_WALK_IN)
                    ->where('status', Appointment::STATUS_CHECKED_IN)
                    ->count(),
                'in_chair_count' => $appointments->where('status', Appointment::STATUS_IN_CHAIR)->count(),
                'completed_count' => $appointments->where('status', Appointment::STATUS_COMPLETED)->count(),
                'pending_approval_count' => $appointments->where('status', Appointment::STATUS_PENDING_APPROVAL)->count(),
                'providers' => $providers,
            ],
        ]);
    }

    /**
     * POST /api/v1/appointments
     * Staff-only creation of scheduled appointments and walk-in queue entries with conflict validation.
     */
    public function store(StoreAppointmentRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may create appointments or walk-in queue entries.',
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

        $start = Carbon::parse($data['scheduled_start']);
        $end = Carbon::parse($data['scheduled_end']);
        $chairLabel = $data['chair_label'] ?? null;

        $conflictErrors = $this->findConflictErrors($dentistUserId, $chairLabel, $start, $end);
        if ($conflictErrors !== []) {
            return response()->json([
                'message' => 'Scheduling conflict detected for the selected time slot.',
                'errors' => $conflictErrors,
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        try {
            $appointment = Appointment::query()->create([
                'clinic_id' => $clinic->id,
                'patient_id' => $patient->id,
                'dentist_user_id' => $dentistUserId,
                'chair_label' => $chairLabel,
                'scheduled_start' => $start,
                'scheduled_end' => $end,
                'status' => $data['status'],
                'visit_type' => $data['visit_type'],
                'notes' => $data['notes'] ?? null,
            ]);
        } catch (QueryException $e) {
            if ($this->isExclusionConflict($e)) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for the selected time slot.',
                    'errors' => [
                        'dentist_user_id' => ['The selected dentist already has an overlapping appointment during this time slot.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            throw $e;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.created',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'patient_id' => $appointment->patient_id,
                'dentist_user_id' => $appointment->dentist_user_id,
                'chair_label' => $appointment->chair_label,
                'visit_type' => $appointment->visit_type,
                'status' => $appointment->status,
                'scheduled_start' => $appointment->scheduled_start?->toIso8601String(),
                'scheduled_end' => $appointment->scheduled_end?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        $appointment->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => $appointment->visit_type === Appointment::VISIT_TYPE_WALK_IN
                ? 'Walk-in patient added to the clinic queue.'
                : 'Appointment scheduled successfully.',
            'appointment' => $this->serializeAppointment($appointment),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/appointments/{appointmentId}
     * Staff-only single appointment view (RLS returns 404 for other clinics' UUIDs).
     */
    public function show(Request $request, string $appointmentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view appointments.',
            ], Response::HTTP_FORBIDDEN);
        }

        $appointment = Appointment::query()
            ->with([
                'patient' => static fn ($q) => $q->withTrashed(),
                'dentist',
            ])
            ->find($appointmentId);

        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'appointment' => $this->serializeAppointment($appointment),
        ]);
    }

    /**
     * PATCH /api/v1/appointments/{appointmentId}
     * Staff-only update of appointment timing, dentist, chair, visit type, or notes.
     */
    public function update(UpdateAppointmentRequest $request, string $appointmentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may update appointments.',
            ], Response::HTTP_FORBIDDEN);
        }

        $appointment = Appointment::query()->find($appointmentId);
        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();

        if (array_key_exists('patient_id', $validated)) {
            $patient = Patient::query()->find($validated['patient_id']);
            if ($patient === null) {
                return response()->json([
                    'message' => 'Selected patient was not found in this clinic.',
                    'errors' => ['patient_id' => ['Selected patient was not found in this clinic.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $effectiveDentistId = array_key_exists('dentist_user_id', $validated)
            ? $validated['dentist_user_id']
            : $appointment->dentist_user_id;

        if ($effectiveDentistId !== null && ! $this->isActiveClinicProvider($effectiveDentistId)) {
            return response()->json([
                'message' => 'Selected dentist is not an active clinical provider in this clinic.',
                'errors' => ['dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $effectiveStart = array_key_exists('scheduled_start', $validated)
            ? Carbon::parse($validated['scheduled_start'])
            : $appointment->scheduled_start->copy();

        $effectiveEnd = array_key_exists('scheduled_end', $validated)
            ? Carbon::parse($validated['scheduled_end'])
            : $appointment->scheduled_end->copy();

        if ($effectiveEnd->lte($effectiveStart)) {
            return response()->json([
                'message' => 'The scheduled end time must be after the start time.',
                'errors' => ['scheduled_end' => ['The scheduled end time must be after the start time.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $effectiveChair = array_key_exists('chair_label', $validated)
            ? $validated['chair_label']
            : $appointment->chair_label;

        if (in_array($appointment->status, Appointment::ACTIVE_CONFLICT_STATUSES, true)) {
            $conflictErrors = $this->findConflictErrors(
                $effectiveDentistId,
                $effectiveChair,
                $effectiveStart,
                $effectiveEnd,
                $appointment->id,
            );
            if ($conflictErrors !== []) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for the selected time slot.',
                    'errors' => $conflictErrors,
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $appointment->fill($validated);
        $appointment->scheduled_start = $effectiveStart;
        $appointment->scheduled_end = $effectiveEnd;

        try {
            $appointment->save();
        } catch (QueryException $e) {
            if ($this->isExclusionConflict($e)) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for the selected time slot.',
                    'errors' => [
                        'dentist_user_id' => ['The selected dentist already has an overlapping appointment during this time slot.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            throw $e;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.updated',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
            ],
            'ip_address' => $request->ip(),
        ]);

        $appointment->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Appointment updated.',
            'appointment' => $this->serializeAppointment($appointment),
        ]);
    }

    /**
     * PATCH /api/v1/appointments/{appointmentId}/status
     * Staff-only workflow status transition (scheduled -> checked_in -> in_chair -> completed, etc.).
     */
    public function transitionStatus(
        TransitionAppointmentStatusRequest $request,
        string $appointmentId,
    ): JsonResponse {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may transition appointment statuses.',
            ], Response::HTTP_FORBIDDEN);
        }

        $appointment = Appointment::query()->find($appointmentId);
        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();
        $previousStatus = $appointment->status;
        $targetStatus = (string) $validated['status'];

        if (! Appointment::canTransition($previousStatus, $targetStatus)) {
            $allowed = Appointment::ALLOWED_TRANSITIONS[$previousStatus] ?? [];
            $allowedText = $allowed === [] ? 'none (terminal status)' : implode(', ', $allowed);

            return response()->json([
                'message' => "Cannot transition appointment from '{$previousStatus}' to '{$targetStatus}'.",
                'errors' => [
                    'status' => ["Invalid status transition from '{$previousStatus}' to '{$targetStatus}'. Allowed next statuses: {$allowedText}."],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $effectiveDentistId = array_key_exists('dentist_user_id', $validated)
            ? $validated['dentist_user_id']
            : $appointment->dentist_user_id;

        if ($effectiveDentistId !== null && ! $this->isActiveClinicProvider($effectiveDentistId)) {
            return response()->json([
                'message' => 'Selected dentist is not an active clinical provider in this clinic.',
                'errors' => ['dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $effectiveChair = array_key_exists('chair_label', $validated)
            ? $validated['chair_label']
            : $appointment->chair_label;

        if (in_array($targetStatus, Appointment::ACTIVE_CONFLICT_STATUSES, true)) {
            $conflictErrors = $this->findConflictErrors(
                $effectiveDentistId,
                $effectiveChair,
                $appointment->scheduled_start,
                $appointment->scheduled_end,
                $appointment->id,
            );
            if ($conflictErrors !== []) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for the selected dentist or chair.',
                    'errors' => $conflictErrors,
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $appointment->status = $targetStatus;
        if (array_key_exists('dentist_user_id', $validated)) {
            $appointment->dentist_user_id = $validated['dentist_user_id'];
        }
        if (array_key_exists('chair_label', $validated)) {
            $appointment->chair_label = $validated['chair_label'];
        }
        if (array_key_exists('notes', $validated)) {
            $appointment->notes = $validated['notes'];
        }
        try {
            $appointment->save();
        } catch (QueryException $e) {
            if ($this->isExclusionConflict($e)) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for the selected dentist or chair.',
                    'errors' => [
                        'dentist_user_id' => ['The selected dentist already has an overlapping appointment during this time slot.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            throw $e;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.status_changed',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'from_status' => $previousStatus,
                'to_status' => $targetStatus,
                'dentist_user_id' => $appointment->dentist_user_id,
                'chair_label' => $appointment->chair_label,
            ],
            'ip_address' => $request->ip(),
        ]);

        AppointmentStatusChanged::dispatch(
            $clinic->id,
            $appointment->id,
            $appointment->patient_id,
            $previousStatus,
            $targetStatus,
            $appointment->dentist_user_id,
        );

        $appointment->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => "Appointment transitioned to {$targetStatus}.",
            'appointment' => $this->serializeAppointment($appointment),
        ]);
    }

    /**
     * DELETE /api/v1/appointments/{appointmentId}
     * Staff-only soft-delete (NEVER hard-delete — RA 9484 clinical record retention).
     */
    public function destroy(Request $request, string $appointmentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may archive appointments.',
            ], Response::HTTP_FORBIDDEN);
        }

        $appointment = Appointment::query()->find($appointmentId);
        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        $previousStatus = $appointment->status;
        $appointment->delete(); // SoftDeletes tombstone

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.deleted',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'previous_status' => $previousStatus,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Appointment archived (soft-deleted under RA 9484 retention policy).',
        ]);
    }

    /**
     * POST /api/v1/appointments/{appointmentId}/approve
     * Staff-only approval of a pending_approval online booking request -> scheduled.
     */
    public function approve(Request $request, string $appointmentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may approve online booking requests.',
            ], Response::HTTP_FORBIDDEN);
        }

        $appointment = Appointment::query()->find($appointmentId);
        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($appointment->status !== Appointment::STATUS_PENDING_APPROVAL) {
            return response()->json([
                'message' => 'Only pending approval appointments can be approved.',
                'errors' => ['status' => ["Appointment status is '{$appointment->status}', expected 'pending_approval'."]],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $conflictErrors = $this->findConflictErrors(
            $appointment->dentist_user_id,
            $appointment->chair_label,
            $appointment->scheduled_start,
            $appointment->scheduled_end,
            $appointment->id,
        );
        if ($conflictErrors !== []) {
            return response()->json([
                'message' => 'Scheduling conflict detected for the selected time slot.',
                'errors' => $conflictErrors,
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $appointment->status = Appointment::STATUS_SCHEDULED;
        $appointment->decline_reason = null;

        try {
            $appointment->save();
        } catch (QueryException $e) {
            if ($this->isExclusionConflict($e)) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for the selected time slot.',
                    'errors' => [
                        'dentist_user_id' => ['The selected dentist already has an overlapping appointment during this time slot.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            throw $e;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.approved',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'patient_id' => $appointment->patient_id,
                'dentist_user_id' => $appointment->dentist_user_id,
                'scheduled_start' => $appointment->scheduled_start?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        AppointmentApproved::dispatch(
            $clinic->id,
            $appointment->id,
            $appointment->patient_id,
            $user->id,
        );

        $appointment->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Online booking request approved.',
            'appointment' => $this->serializeAppointment($appointment),
        ]);
    }

    /**
     * POST /api/v1/appointments/{appointmentId}/decline
     * Staff-only decline of a pending_approval online booking request -> cancelled with optional decline_reason.
     */
    public function decline(Request $request, string $appointmentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may decline online booking requests.',
            ], Response::HTTP_FORBIDDEN);
        }

        $validated = $request->validate([
            'decline_reason' => ['nullable', 'string', 'max:500'],
        ]);

        $appointment = Appointment::query()->find($appointmentId);
        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($appointment->status !== Appointment::STATUS_PENDING_APPROVAL) {
            return response()->json([
                'message' => 'Only pending approval appointments can be declined.',
                'errors' => ['status' => ["Appointment status is '{$appointment->status}', expected 'pending_approval'."]],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $reason = isset($validated['decline_reason']) && trim((string) $validated['decline_reason']) !== ''
            ? trim((string) $validated['decline_reason'])
            : null;

        $appointment->status = Appointment::STATUS_CANCELLED;
        $appointment->decline_reason = $reason;
        $appointment->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.declined',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'patient_id' => $appointment->patient_id,
                'decline_reason' => $reason,
            ],
            'ip_address' => $request->ip(),
        ]);

        AppointmentDeclined::dispatch(
            $clinic->id,
            $appointment->id,
            $appointment->patient_id,
            $reason,
        );

        $appointment->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'dentist',
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Online booking request declined.',
            'appointment' => $this->serializeAppointment($appointment),
        ]);
    }

    /**
     * Validate dentist and chair time overlap conflicts against active appointments in the clinic.
     * Half-open interval overlap: existing.start < new.end AND existing.end > new.start.
     *
     * @return array<string, list<string>>
     */
    private function findConflictErrors(
        ?string $dentistUserId,
        ?string $chairLabel,
        Carbon $start,
        Carbon $end,
        ?string $excludeAppointmentId = null,
    ): array {
        $errors = [];

        if ($dentistUserId !== null) {
            $dentistConflict = Appointment::query()
                ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
                ->where('dentist_user_id', $dentistUserId)
                ->where('scheduled_start', '<', $end)
                ->where('scheduled_end', '>', $start)
                ->when($excludeAppointmentId !== null, static fn ($q) => $q->where('id', '!=', $excludeAppointmentId))
                ->exists();

            if ($dentistConflict) {
                $errors['dentist_user_id'] = [
                    'The selected dentist already has an overlapping appointment during this time slot.',
                ];
            }
        }

        if ($chairLabel !== null && trim($chairLabel) !== '') {
            $normalizedChair = mb_strtolower(trim($chairLabel));

            $chairConflict = Appointment::query()
                ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
                ->whereNotNull('chair_label')
                ->whereRaw('LOWER(chair_label) = ?', [$normalizedChair])
                ->where('scheduled_start', '<', $end)
                ->where('scheduled_end', '>', $start)
                ->when($excludeAppointmentId !== null, static fn ($q) => $q->where('id', '!=', $excludeAppointmentId))
                ->exists();

            if ($chairConflict) {
                $errors['chair_label'] = [
                    "Chair '{$chairLabel}' is already booked during this time slot.",
                ];
            }
        }

        return $errors;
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

    private function isExclusionConflict(QueryException $e): bool
    {
        $sqlState = (string) ($e->errorInfo[0] ?? $e->getCode());

        return $sqlState === '23P01'
            || str_contains($e->getMessage(), 'appointments_no_overlapping_active_dentist_slot');
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeAppointment(Appointment $appointment): array
    {
        return [
            'id' => $appointment->id,
            'clinic_id' => $appointment->clinic_id,
            'patient_id' => $appointment->patient_id,
            'dentist_user_id' => $appointment->dentist_user_id,
            'chair_label' => $appointment->chair_label,
            'scheduled_start' => $appointment->scheduled_start?->toIso8601String(),
            'scheduled_end' => $appointment->scheduled_end?->toIso8601String(),
            'status' => $appointment->status,
            'visit_type' => $appointment->visit_type,
            'notes' => $appointment->notes,
            'decline_reason' => $appointment->decline_reason,
            'appointment_series_id' => $appointment->appointment_series_id,
            'recurrence_rule' => $appointment->recurrence_rule,
            'created_at' => $appointment->created_at?->toIso8601String(),
            'updated_at' => $appointment->updated_at?->toIso8601String(),
            'deleted_at' => $appointment->deleted_at?->toIso8601String(),
            'patient' => $appointment->relationLoaded('patient') && $appointment->patient !== null
                ? [
                    'id' => $appointment->patient->id,
                    'first_name' => $appointment->patient->first_name,
                    'last_name' => $appointment->patient->last_name,
                    'phone' => $appointment->patient->phone,
                    'life_threatening_allergies' => array_values($appointment->patient->life_threatening_allergies ?? []),
                ]
                : null,
            'dentist' => $appointment->relationLoaded('dentist') && $appointment->dentist !== null
                ? [
                    'id' => $appointment->dentist->id,
                    'name' => $appointment->dentist->name,
                ]
                : null,
        ];
    }
}
