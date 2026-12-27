<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicBlockedTime;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\Reminder;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

class RecurringAppointmentService
{
    public const FREQUENCY_WEEKLY = 'weekly';

    public const FREQUENCY_MONTHLY = 'monthly';

    /**
     * @var list<string>
     */
    public const FREQUENCIES = [
        self::FREQUENCY_WEEKLY,
        self::FREQUENCY_MONTHLY,
    ];

    /**
     * Atomically validate conflicts across all occurrences and create a recurring appointment series.
     *
     * @param  array<string, mixed>  $data
     * @return array{
     *     appointment_series_id: string,
     *     recurrence_rule: array{frequency: string, interval: int, count: int},
     *     appointments: Collection<int, Appointment>,
     *     reminders_created: int
     * }
     *
     * @throws ValidationException
     */
    public function createSeries(
        Clinic $clinic,
        User $actor,
        array $data,
        ?string $ipAddress = null,
    ): array {
        $patient = Patient::query()->find($data['patient_id']);
        if ($patient === null) {
            throw ValidationException::withMessages([
                'patient_id' => ['Selected patient was not found in this clinic.'],
            ]);
        }

        $dentistUserId = isset($data['dentist_user_id']) && is_string($data['dentist_user_id']) && $data['dentist_user_id'] !== ''
            ? $data['dentist_user_id']
            : null;

        if ($dentistUserId !== null) {
            $isProvider = ClinicMembership::query()
                ->where('user_id', $dentistUserId)
                ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
                ->where('is_active', true)
                ->exists();

            if (! $isProvider) {
                throw ValidationException::withMessages([
                    'dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.'],
                ]);
            }
        }

        $tz = $clinic->resolvedTimezone();
        $baseStartUtc = Carbon::parse((string) $data['scheduled_start'])->utc();
        $baseEndUtc = Carbon::parse((string) $data['scheduled_end'])->utc();
        if ($baseEndUtc->lte($baseStartUtc)) {
            throw ValidationException::withMessages([
                'scheduled_end' => ['The scheduled end time must be after the start time.'],
            ]);
        }

        $durationSeconds = (int) $baseStartUtc->diffInSeconds($baseEndUtc);
        $baseStartLocal = $baseStartUtc->copy()->timezone($tz);

        $frequency = (string) $data['frequency'];
        $interval = (int) $data['interval'];
        $count = (int) $data['count'];
        $chairLabel = isset($data['chair_label']) && is_string($data['chair_label']) && trim($data['chair_label']) !== ''
            ? trim($data['chair_label'])
            : null;
        $notes = isset($data['notes']) && is_string($data['notes']) && trim($data['notes']) !== ''
            ? trim($data['notes'])
            : null;
        $createBracesReminders = array_key_exists('create_braces_reminders', $data)
            ? (bool) $data['create_braces_reminders']
            : true;

        /** @var list<array{index: int, start: Carbon, end: Carbon, local_date: string}> $occurrences */
        $occurrences = [];
        for ($i = 0; $i < $count; $i++) {
            $occStartLocal = match ($frequency) {
                self::FREQUENCY_WEEKLY => $baseStartLocal->copy()->addWeeks($i * $interval),
                self::FREQUENCY_MONTHLY => $baseStartLocal->copy()->addMonthsNoOverflow($i * $interval),
                default => throw ValidationException::withMessages([
                    'frequency' => ['Unsupported recurrence frequency.'],
                ]),
            };

            $occStartUtc = $occStartLocal->copy()->utc();
            $occEndUtc = $occStartUtc->copy()->addSeconds($durationSeconds);

            $occurrences[] = [
                'index' => $i,
                'start' => $occStartUtc,
                'end' => $occEndUtc,
                'local_date' => $occStartLocal->format('Y-m-d H:i'),
            ];
        }

        // Pre-flight atomic conflict validation across ALL occurrences
        /** @var array<string, list<string>> $conflictErrors */
        $conflictErrors = [];
        foreach ($occurrences as $occ) {
            $idx = $occ['index'];
            $start = $occ['start'];
            $end = $occ['end'];
            $label = $occ['local_date'];

            if ($dentistUserId !== null) {
                $dentistConflict = Appointment::query()
                    ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
                    ->where('dentist_user_id', $dentistUserId)
                    ->where('scheduled_start', '<', $end)
                    ->where('scheduled_end', '>', $start)
                    ->exists();

                if ($dentistConflict) {
                    $conflictErrors["occurrences.{$idx}"][] = "Occurrence #{$idx} ({$label} {$tz}) conflicts with an existing dentist appointment.";
                }
            }

            if ($chairLabel !== null) {
                $normalizedChair = mb_strtolower($chairLabel);
                $chairConflict = Appointment::query()
                    ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
                    ->whereNotNull('chair_label')
                    ->whereRaw('LOWER(chair_label) = ?', [$normalizedChair])
                    ->where('scheduled_start', '<', $end)
                    ->where('scheduled_end', '>', $start)
                    ->exists();

                if ($chairConflict) {
                    $conflictErrors["occurrences.{$idx}"][] = "Occurrence #{$idx} ({$label} {$tz}) conflicts with chair '{$chairLabel}'.";
                }
            }

            $blockedConflict = ClinicBlockedTime::query()
                ->where('starts_at', '<', $end)
                ->where('ends_at', '>', $start)
                ->where(function ($q) use ($dentistUserId): void {
                    $q->whereNull('dentist_user_id');
                    if ($dentistUserId !== null) {
                        $q->orWhere('dentist_user_id', $dentistUserId);
                    }
                })
                ->exists();

            if ($blockedConflict) {
                $conflictErrors["occurrences.{$idx}"][] = "Occurrence #{$idx} ({$label} {$tz}) falls within a clinic blocked time.";
            }
        }

        if ($conflictErrors !== []) {
            throw ValidationException::withMessages($conflictErrors);
        }

        $seriesId = (string) Str::uuid();
        $recurrenceRule = [
            'frequency' => $frequency,
            'interval' => $interval,
            'count' => $count,
        ];

        $created = collect();
        $remindersCreated = 0;

        foreach ($occurrences as $occ) {
            $appointment = Appointment::query()->create([
                'clinic_id' => $clinic->id,
                'patient_id' => $patient->id,
                'dentist_user_id' => $dentistUserId,
                'chair_label' => $chairLabel,
                'scheduled_start' => $occ['start'],
                'scheduled_end' => $occ['end'],
                'status' => Appointment::STATUS_SCHEDULED,
                'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                'notes' => $notes,
                'appointment_series_id' => $seriesId,
                'recurrence_rule' => $recurrenceRule,
            ]);

            $created->push($appointment);

            if ($createBracesReminders && $occ['start']->gt(now()->addHours(24))) {
                Reminder::query()->create([
                    'clinic_id' => $clinic->id,
                    'patient_id' => $patient->id,
                    'appointment_id' => $appointment->id,
                    'type' => Reminder::TYPE_BRACES_ADJUSTMENT,
                    'channel' => $clinic->defaultReminderChannel(),
                    'scheduled_for' => $occ['start']->copy()->subHours(24),
                    'status' => Reminder::STATUS_PENDING,
                    'message' => Reminder::buildDefaultMessage(
                        Reminder::TYPE_BRACES_ADJUSTMENT,
                        $clinic,
                        $patient,
                        $appointment,
                    ),
                ]);
                $remindersCreated++;
            }
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'appointment_series.created',
            'auditable_type' => Appointment::class,
            'auditable_id' => $seriesId,
            'metadata_json' => [
                'appointment_series_id' => $seriesId,
                'patient_id' => $patient->id,
                'dentist_user_id' => $dentistUserId,
                'recurrence_rule' => $recurrenceRule,
                'occurrences_created' => $created->count(),
                'reminders_created' => $remindersCreated,
            ],
            'ip_address' => $ipAddress,
        ]);

        $clinic->forgetOverviewCache();

        return [
            'appointment_series_id' => $seriesId,
            'recurrence_rule' => $recurrenceRule,
            'appointments' => $created,
            'reminders_created' => $remindersCreated,
        ];
    }

    /**
     * Cancel future (or all non-terminal) occurrences of a recurring appointment series.
     *
     * @return ?array{
     *     appointment_series_id: string,
     *     scope: string,
     *     cancelled_count: int,
     *     cancelled_appointment_ids: list<string>,
     *     cancelled_reminders_count: int
     * }
     */
    public function cancelSeries(
        Clinic $clinic,
        User $actor,
        string $seriesId,
        string $scope = 'future',
        ?string $ipAddress = null,
    ): ?array {
        $seriesExists = Appointment::query()
            ->where('appointment_series_id', $seriesId)
            ->exists();

        if (! $seriesExists) {
            return null;
        }

        $query = Appointment::query()
            ->where('appointment_series_id', $seriesId);

        if ($scope === 'all') {
            $query->whereIn('status', [
                Appointment::STATUS_PENDING_APPROVAL,
                Appointment::STATUS_SCHEDULED,
                Appointment::STATUS_CHECKED_IN,
                Appointment::STATUS_IN_CHAIR,
            ]);
        } else {
            $query->where('scheduled_start', '>=', now())
                ->whereIn('status', [
                    Appointment::STATUS_PENDING_APPROVAL,
                    Appointment::STATUS_SCHEDULED,
                ]);
        }

        $targets = $query->get();
        $cancelledIds = $targets->pluck('id')->map(static fn ($id): string => (string) $id)->values()->all();

        if ($cancelledIds !== []) {
            Appointment::query()
                ->whereIn('id', $cancelledIds)
                ->update(['status' => Appointment::STATUS_CANCELLED]);

            $cancelledRemindersCount = Reminder::query()
                ->whereIn('appointment_id', $cancelledIds)
                ->whereIn('type', [Reminder::TYPE_APPOINTMENT_24H, Reminder::TYPE_BRACES_ADJUSTMENT])
                ->where('status', Reminder::STATUS_PENDING)
                ->update(['status' => Reminder::STATUS_CANCELLED]);
        } else {
            $cancelledRemindersCount = 0;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'appointment_series.cancelled',
            'auditable_type' => Appointment::class,
            'auditable_id' => $seriesId,
            'metadata_json' => [
                'appointment_series_id' => $seriesId,
                'scope' => $scope,
                'cancelled_count' => count($cancelledIds),
                'cancelled_appointment_ids' => $cancelledIds,
                'cancelled_reminders_count' => $cancelledRemindersCount,
            ],
            'ip_address' => $ipAddress,
        ]);

        $clinic->forgetOverviewCache();

        return [
            'appointment_series_id' => $seriesId,
            'scope' => $scope,
            'cancelled_count' => count($cancelledIds),
            'cancelled_appointment_ids' => $cancelledIds,
            'cancelled_reminders_count' => $cancelledRemindersCount,
        ];
    }
}
