<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreReminderRequest;
use App\Jobs\SendPatientReminderJob;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\Reminder;
use App\Models\User;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class ReminderController extends Controller
{
    private const STAFF_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/reminders
     * Staff-only reminder queue & recall tracker with type, status, channel, patient, and search filters.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view patient reminders.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = Reminder::query()->with([
            'patient' => static fn ($q) => $q->withTrashed(),
            'appointment' => static fn ($q) => $q->withTrashed(),
        ]);

        $type = trim((string) $request->query('type', ''));
        if ($type !== '') {
            if (! in_array($type, Reminder::TYPES, true)) {
                return response()->json([
                    'message' => 'Invalid type filter.',
                    'errors' => ['type' => ['Type must be one of: '.implode(', ', Reminder::TYPES).'.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('type', $type);
        }

        $status = trim((string) $request->query('status', ''));
        if ($status !== '') {
            if (! in_array($status, Reminder::STATUSES, true)) {
                return response()->json([
                    'message' => 'Invalid status filter.',
                    'errors' => ['status' => ['Status must be one of: '.implode(', ', Reminder::STATUSES).'.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('status', $status);
        }

        $channel = trim((string) $request->query('channel', ''));
        if ($channel !== '') {
            if (! in_array($channel, Reminder::CHANNELS, true)) {
                return response()->json([
                    'message' => 'Invalid channel filter.',
                    'errors' => ['channel' => ['Channel must be email or sms.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            $query->where('channel', $channel);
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

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(function ($q) use ($like): void {
                $q->where('message', 'ilike', $like)
                    ->orWhereHas('patient', function ($pq) use ($like): void {
                        $pq->withTrashed()->where(function ($inner) use ($like): void {
                            $inner->where('first_name', 'ilike', $like)
                                ->orWhere('last_name', 'ilike', $like)
                                ->orWhere('phone', 'ilike', $like)
                                ->orWhere('email', 'ilike', $like);
                        });
                    });
            });
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderByDesc('scheduled_for')
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $reminders = collect($paginator->items());

        $statusCounts = Reminder::query()
            ->selectRaw('status, COUNT(*) AS aggregate_count')
            ->groupBy('status')
            ->pluck('aggregate_count', 'status');

        $duePendingCount = Reminder::query()
            ->where('status', Reminder::STATUS_PENDING)
            ->where('scheduled_for', '<=', now())
            ->count();

        return response()->json([
            'data' => $reminders->map(fn (Reminder $reminder): array => $this->serializeReminder($reminder))->values(),
            'meta' => [
                'total' => $reminders->count(),
                'pending_count' => (int) ($statusCounts[Reminder::STATUS_PENDING] ?? 0),
                'queued_count' => (int) ($statusCounts[Reminder::STATUS_QUEUED] ?? 0),
                'sent_count' => (int) ($statusCounts[Reminder::STATUS_SENT] ?? 0),
                'failed_count' => (int) ($statusCounts[Reminder::STATUS_FAILED] ?? 0),
                'cancelled_count' => (int) ($statusCounts[Reminder::STATUS_CANCELLED] ?? 0),
                'due_pending_count' => $duePendingCount,
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * POST /api/v1/reminders
     * Staff-only creation of a scheduled reminder (24h appointment, 6-month recall, or braces adjustment).
     */
    public function store(StoreReminderRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may schedule patient reminders.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $patient = Patient::query()->find($data['patient_id']);
        if ($patient === null) {
            return response()->json([
                'message' => 'Patient not found in this clinic.',
            ], Response::HTTP_NOT_FOUND);
        }

        $appointment = null;
        if (! empty($data['appointment_id'])) {
            $appointment = Appointment::query()->find($data['appointment_id']);
            if ($appointment === null) {
                return response()->json([
                    'message' => 'Appointment not found in this clinic.',
                ], Response::HTTP_NOT_FOUND);
            }

            if ($appointment->patient_id !== $patient->id) {
                return response()->json([
                    'message' => 'The selected appointment does not belong to the chosen patient.',
                    'errors' => [
                        'appointment_id' => ['The selected appointment must belong to the chosen patient.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $message = $data['message'] ?? Reminder::buildDefaultMessage(
            type: (string) $data['type'],
            clinic: $clinic,
            patient: $patient,
            appointment: $appointment,
        );

        $reminder = Reminder::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'appointment_id' => $appointment?->id,
            'type' => $data['type'],
            'channel' => $data['channel'],
            'scheduled_for' => Carbon::parse((string) $data['scheduled_for']),
            'status' => Reminder::STATUS_PENDING,
            'message' => $message,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'reminder.created',
            'auditable_type' => Reminder::class,
            'auditable_id' => $reminder->id,
            'metadata_json' => [
                'patient_id' => $reminder->patient_id,
                'appointment_id' => $reminder->appointment_id,
                'type' => $reminder->type,
                'channel' => $reminder->channel,
                'scheduled_for' => $reminder->scheduled_for?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        $reminder->load([
            'patient' => static fn ($q) => $q->withTrashed(),
            'appointment' => static fn ($q) => $q->withTrashed(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Reminder scheduled successfully.',
            'reminder' => $this->serializeReminder($reminder),
        ], Response::HTTP_CREATED);
    }

    /**
     * POST /api/v1/reminders/{reminderId}/send-now
     * Marks a pending or failed reminder as queued and dispatches SendPatientReminderJob after commit.
     */
    public function sendNow(Request $request, string $reminderId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may dispatch patient reminders.',
            ], Response::HTTP_FORBIDDEN);
        }

        $reminder = Reminder::query()
            ->with([
                'patient' => static fn ($q) => $q->withTrashed(),
                'appointment' => static fn ($q) => $q->withTrashed(),
            ])
            ->lockForUpdate()
            ->find($reminderId);

        if ($reminder === null) {
            return response()->json(['message' => 'Reminder not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($reminder->status === Reminder::STATUS_CANCELLED) {
            return response()->json([
                'message' => 'Cannot send a cancelled reminder.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if ($reminder->status === Reminder::STATUS_SENT) {
            return response()->json([
                'message' => 'Reminder has already been sent.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if ($reminder->status === Reminder::STATUS_QUEUED) {
            return response()->json([
                'message' => 'Reminder is already queued for delivery.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $previousStatus = $reminder->status;
        $reminder->status = Reminder::STATUS_QUEUED;
        $reminder->failure_reason = null;
        $reminder->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'reminder.queued',
            'auditable_type' => Reminder::class,
            'auditable_id' => $reminder->id,
            'metadata_json' => [
                'trigger' => 'send_now',
                'previous_status' => $previousStatus,
                'patient_id' => $reminder->patient_id,
                'type' => $reminder->type,
                'channel' => $reminder->channel,
            ],
            'ip_address' => $request->ip(),
        ]);

        // SendPatientReminderJob implements ShouldQueueAfterCommit so workers only pick it up after commit.
        SendPatientReminderJob::dispatch($clinic->id, $reminder->id, $user->id);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Reminder queued for immediate delivery.',
            'reminder' => $this->serializeReminder($reminder),
        ], Response::HTTP_ACCEPTED);
    }

    /**
     * POST /api/v1/reminders/{reminderId}/cancel
     * Cancels a pending, queued, or failed reminder so it will not be delivered.
     */
    public function cancel(Request $request, string $reminderId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may cancel patient reminders.',
            ], Response::HTTP_FORBIDDEN);
        }

        $reminder = Reminder::query()
            ->with([
                'patient' => static fn ($q) => $q->withTrashed(),
                'appointment' => static fn ($q) => $q->withTrashed(),
            ])
            ->lockForUpdate()
            ->find($reminderId);

        if ($reminder === null) {
            return response()->json(['message' => 'Reminder not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($reminder->status === Reminder::STATUS_SENT) {
            return response()->json([
                'message' => 'Cannot cancel a reminder that has already been sent.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if ($reminder->status === Reminder::STATUS_CANCELLED) {
            return response()->json([
                'message' => 'Reminder is already cancelled.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $previousStatus = $reminder->status;
        $reminder->status = Reminder::STATUS_CANCELLED;
        $reminder->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'reminder.cancelled',
            'auditable_type' => Reminder::class,
            'auditable_id' => $reminder->id,
            'metadata_json' => [
                'previous_status' => $previousStatus,
                'patient_id' => $reminder->patient_id,
                'type' => $reminder->type,
                'channel' => $reminder->channel,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Reminder cancelled.',
            'reminder' => $this->serializeReminder($reminder),
        ]);
    }

    /**
     * POST /api/v1/reminders/dispatch-pending
     * Bulk-queues pending reminders (due now by default, or all pending when include_future=true) and dispatches jobs.
     */
    public function dispatchPending(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may bulk-dispatch patient reminders.',
            ], Response::HTTP_FORBIDDEN);
        }

        $validated = $request->validate([
            'channel' => ['sometimes', 'nullable', 'string', 'in:sms,email'],
            'include_future' => ['sometimes', 'boolean'],
        ]);

        $query = Reminder::query()
            ->where('status', Reminder::STATUS_PENDING)
            ->lockForUpdate();

        if (! empty($validated['channel'])) {
            $query->where('channel', $validated['channel']);
        }

        if (! ($validated['include_future'] ?? false)) {
            $query->where('scheduled_for', '<=', now());
        }

        $reminders = $query->orderBy('scheduled_for')->limit(100)->get();
        $dispatchedIds = [];

        foreach ($reminders as $reminder) {
            $reminder->status = Reminder::STATUS_QUEUED;
            $reminder->failure_reason = null;
            $reminder->save();
            $dispatchedIds[] = $reminder->id;

            SendPatientReminderJob::dispatch($clinic->id, $reminder->id, $user->id);
        }

        if ($dispatchedIds !== []) {
            AuditLog::query()->create([
                'clinic_id' => $clinic->id,
                'actor_user_id' => $user->id,
                'action' => 'reminder.bulk_dispatched',
                'auditable_type' => Reminder::class,
                'auditable_id' => $dispatchedIds[0],
                'metadata_json' => [
                    'dispatched_count' => count($dispatchedIds),
                    'channel_filter' => $validated['channel'] ?? null,
                    'include_future' => (bool) ($validated['include_future'] ?? false),
                    'reminder_ids' => $dispatchedIds,
                ],
                'ip_address' => $request->ip(),
            ]);
        }

        if ($dispatchedIds !== []) {
            $clinic->forgetOverviewCache();
        }

        return response()->json([
            'message' => count($dispatchedIds) > 0
                ? sprintf('%d pending reminder(s) queued for delivery.', count($dispatchedIds))
                : 'No pending reminders due for dispatch.',
            'dispatched_count' => count($dispatchedIds),
            'reminder_ids' => $dispatchedIds,
        ], Response::HTTP_ACCEPTED);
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

    /**
     * @return array<string, mixed>
     */
    private function serializeReminder(Reminder $reminder): array
    {
        return [
            'id' => $reminder->id,
            'clinic_id' => $reminder->clinic_id,
            'patient_id' => $reminder->patient_id,
            'appointment_id' => $reminder->appointment_id,
            'type' => $reminder->type,
            'channel' => $reminder->channel,
            'scheduled_for' => $reminder->scheduled_for?->toIso8601String(),
            'sent_at' => $reminder->sent_at?->toIso8601String(),
            'status' => $reminder->status,
            'message' => $reminder->message,
            'failure_reason' => $reminder->failure_reason,
            'created_at' => $reminder->created_at?->toIso8601String(),
            'updated_at' => $reminder->updated_at?->toIso8601String(),
            'patient' => $reminder->relationLoaded('patient') && $reminder->patient !== null
                ? [
                    'id' => $reminder->patient->id,
                    'first_name' => $reminder->patient->first_name,
                    'last_name' => $reminder->patient->last_name,
                    'phone' => $reminder->patient->phone,
                    'email' => $reminder->patient->email,
                ]
                : null,
            'appointment' => $reminder->relationLoaded('appointment') && $reminder->appointment !== null
                ? [
                    'id' => $reminder->appointment->id,
                    'scheduled_start' => $reminder->appointment->scheduled_start?->toIso8601String(),
                    'scheduled_end' => $reminder->appointment->scheduled_end?->toIso8601String(),
                    'chair_label' => $reminder->appointment->chair_label,
                    'status' => $reminder->appointment->status,
                ]
                : null,
        ];
    }
}
