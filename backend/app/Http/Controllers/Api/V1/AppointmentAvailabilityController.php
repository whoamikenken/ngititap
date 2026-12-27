<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreAppointmentSeriesRequest;
use App\Models\Appointment;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Services\AvailabilitySlotService;
use App\Services\RecurringAppointmentService;
use App\Tenancy\TenantContext;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class AppointmentAvailabilityController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly AvailabilitySlotService $availabilitySlotService,
        private readonly RecurringAppointmentService $recurringAppointmentService,
    ) {}

    /**
     * GET /api/v1/appointments/available-slots
     * Accessible to all active authenticated clinic members (staff & patients).
     * Returns only free slot timestamps — ZERO PHI.
     */
    public function availableSlots(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $isMember = ClinicMembership::query()
            ->where('user_id', $user->id)
            ->where('is_active', true)
            ->exists();

        if (! $isMember) {
            return response()->json([
                'message' => 'Only active clinic members may query available appointment slots.',
            ], Response::HTTP_FORBIDDEN);
        }

        $dateParam = trim((string) $request->query('date', ''));
        if ($dateParam === '' || ! preg_match('/^\d{4}-\d{2}-\d{2}$/', $dateParam)) {
            return response()->json([
                'message' => 'A valid date parameter (YYYY-MM-DD) is required.',
                'errors' => ['date' => ['Date must be formatted as YYYY-MM-DD.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $parsedDate = Carbon::createFromFormat('!Y-m-d', $dateParam, $clinic->resolvedTimezone());
        if ($parsedDate === false || $parsedDate->format('Y-m-d') !== $dateParam) {
            return response()->json([
                'message' => 'Invalid calendar date.',
                'errors' => ['date' => ['Date must be a valid calendar date formatted as YYYY-MM-DD.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $dentistId = trim((string) $request->query('dentist_user_id', ''));
        if ($dentistId !== '') {
            if (! Str::isUuid($dentistId)) {
                return response()->json([
                    'message' => 'Invalid dentist_user_id parameter.',
                    'errors' => ['dentist_user_id' => ['Must be a valid UUID.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        } else {
            $dentistId = null;
        }

        $durationMinutes = (int) $request->query('duration_minutes', (string) AvailabilitySlotService::DEFAULT_DURATION_MINUTES);
        if ($durationMinutes < 15 || $durationMinutes > 240) {
            return response()->json([
                'message' => 'Duration must be between 15 and 240 minutes.',
                'errors' => ['duration_minutes' => ['Duration must be between 15 and 240 minutes.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $stepMinutes = (int) $request->query('step_minutes', (string) AvailabilitySlotService::DEFAULT_STEP_MINUTES);
        if ($stepMinutes < 15 || $stepMinutes > 60) {
            return response()->json([
                'message' => 'Step interval must be between 15 and 60 minutes.',
                'errors' => ['step_minutes' => ['Step interval must be between 15 and 60 minutes.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $result = $this->availabilitySlotService->computeSlots(
            clinic: $clinic,
            date: $dateParam,
            dentistUserId: $dentistId,
            durationMinutes: $durationMinutes,
            stepMinutes: $stepMinutes,
        );

        return response()->json($result);
    }

    /**
     * POST /api/v1/appointments/series
     * Staff-only creation of a recurring orthodontic / multi-visit appointment series.
     */
    public function storeSeries(StoreAppointmentSeriesRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->isActiveStaff($user)) {
            return response()->json([
                'message' => 'Only clinic staff may create recurring appointment series.',
            ], Response::HTTP_FORBIDDEN);
        }

        try {
            $result = $this->recurringAppointmentService->createSeries(
                clinic: $clinic,
                actor: $user,
                data: $request->validated(),
                ipAddress: $request->ip(),
            );
        } catch (QueryException $e) {
            if ($this->isExclusionConflict($e)) {
                return response()->json([
                    'message' => 'Scheduling conflict detected for one or more occurrences in the series.',
                    'errors' => [
                        'dentist_user_id' => ['The selected dentist already has an overlapping active appointment in this series.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            throw $e;
        }

        $appointments = $result['appointments'];
        $appointments->each(static function (Appointment $appt): void {
            $appt->load([
                'patient' => static fn ($q) => $q->withTrashed(),
                'dentist:id,name',
            ]);
        });

        return response()->json([
            'message' => sprintf(
                'Recurring appointment series created (%d occurrences).',
                $appointments->count(),
            ),
            'appointment_series_id' => $result['appointment_series_id'],
            'recurrence_rule' => $result['recurrence_rule'],
            'reminders_created' => $result['reminders_created'],
            'data' => $appointments->map(fn (Appointment $a): array => $this->serializeAppointment($a))->values(),
        ], Response::HTTP_CREATED);
    }

    /**
     * DELETE /api/v1/appointments/series/{seriesId}?scope=future|all
     * Staff-only cancellation of future (or all non-terminal) occurrences in a series.
     */
    public function cancelSeries(Request $request, string $seriesId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->isActiveStaff($user)) {
            return response()->json([
                'message' => 'Only clinic staff may cancel recurring appointment series.',
            ], Response::HTTP_FORBIDDEN);
        }

        $scope = strtolower(trim((string) $request->query('scope', 'future')));
        if (! in_array($scope, ['future', 'all'], true)) {
            return response()->json([
                'message' => 'Invalid scope parameter. Expected future or all.',
                'errors' => ['scope' => ['Scope must be future or all.']],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $result = $this->recurringAppointmentService->cancelSeries(
            clinic: $clinic,
            actor: $user,
            seriesId: $seriesId,
            scope: $scope,
            ipAddress: $request->ip(),
        );

        if ($result === null) {
            return response()->json([
                'message' => 'Appointment series not found.',
            ], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'message' => sprintf('Cancelled %d appointment(s) in the recurring series.', $result['cancelled_count']),
            ...$result,
        ]);
    }

    private function isActiveStaff(User $user): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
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
