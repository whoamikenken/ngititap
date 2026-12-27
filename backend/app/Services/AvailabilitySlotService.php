<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\ClinicBlockedTime;
use App\Models\ClinicMembership;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;

class AvailabilitySlotService
{
    public const DEFAULT_DURATION_MINUTES = 45;

    public const DEFAULT_STEP_MINUTES = 30;

    /**
     * Compute open bookable intervals for a clinic/date in clinic timezone.
     * Intersects practitioner `availability_json` minus `clinic_blocked_times` minus active `appointments`.
     *
     * SECURITY: Returns timestamps and practitioner IDs ONLY — zero PHI.
     *
     * @return array{
     *     date: string,
     *     timezone: string,
     *     duration_minutes: int,
     *     step_minutes: int,
     *     dentist_user_id: ?string,
     *     has_configured_schedule: bool,
     *     slots: list<array{
     *         start: string,
     *         end: string,
     *         local_start: string,
     *         local_end: string,
     *         label: string,
     *         dentist_user_ids: list<string>
     *     }>
     * }
     */
    public function computeSlots(
        Clinic $clinic,
        string $date,
        ?string $dentistUserId = null,
        int $durationMinutes = self::DEFAULT_DURATION_MINUTES,
        int $stepMinutes = self::DEFAULT_STEP_MINUTES,
    ): array {
        $tz = $clinic->resolvedTimezone();
        $dayStartLocal = Carbon::createFromFormat('!Y-m-d', $date, $tz);
        if ($dayStartLocal === false) {
            throw new \InvalidArgumentException("Invalid date format: {$date}");
        }

        $dayEndLocal = $dayStartLocal->copy()->addDay();
        $dayStartUtc = $dayStartLocal->copy()->utc();
        $dayEndUtc = $dayEndLocal->copy()->utc();
        $dayKey = $dayStartLocal->format('D'); // Mon, Tue, Wed, Thu, Fri, Sat, Sun

        $practitionersQuery = ClinicMembership::query()
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->where('is_active', true);

        if ($dentistUserId !== null) {
            $practitionersQuery->where('user_id', $dentistUserId);
        }

        $practitioners = $practitionersQuery->get();

        $blockedTimes = ClinicBlockedTime::query()
            ->where('starts_at', '<', $dayEndUtc)
            ->where('ends_at', '>', $dayStartUtc)
            ->get();

        $activeAppointments = Appointment::query()
            ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
            ->whereNotNull('dentist_user_id')
            ->where('scheduled_start', '<', $dayEndUtc)
            ->where('scheduled_end', '>', $dayStartUtc)
            ->when($dentistUserId !== null, static fn ($q) => $q->where('dentist_user_id', $dentistUserId))
            ->get(['dentist_user_id', 'scheduled_start', 'scheduled_end']);

        $hasConfiguredSchedule = false;

        /** @var array<string, array{start: string, end: string, local_start: string, local_end: string, label: string, dentist_user_ids: list<string>}> $slotMap */
        $slotMap = [];

        foreach ($practitioners as $membership) {
            $availability = $membership->availability_json;
            if (! is_array($availability) || $availability === []) {
                continue;
            }

            $validWindows = array_values(array_filter(
                $availability,
                static fn (mixed $entry): bool => is_array($entry)
                    && isset($entry['day'], $entry['start'], $entry['end'])
                    && is_string($entry['day'])
                    && is_string($entry['start'])
                    && is_string($entry['end'])
                    && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $entry['start']) === 1
                    && preg_match('/^([01]\d|2[0-3]):[0-5]\d$/', $entry['end']) === 1
                    && $entry['end'] > $entry['start'],
            ));

            if ($validWindows === []) {
                continue;
            }

            $hasConfiguredSchedule = true;
            $providerUserId = (string) $membership->user_id;

            $providerDayWindows = array_values(array_filter(
                $validWindows,
                static fn (array $entry): bool => strcasecmp($entry['day'], $dayKey) === 0,
            ));

            if ($providerDayWindows === []) {
                continue;
            }

            $providerBlocks = $blockedTimes->filter(
                static fn (ClinicBlockedTime $block): bool => $block->dentist_user_id === null
                    || $block->dentist_user_id === $providerUserId,
            );

            $providerAppointments = $activeAppointments->filter(
                static fn (Appointment $appt): bool => $appt->dentist_user_id === $providerUserId,
            );

            foreach ($providerDayWindows as $window) {
                $windowStartLocal = Carbon::createFromFormat('Y-m-d H:i', "{$date} {$window['start']}", $tz);
                $windowEndLocal = Carbon::createFromFormat('Y-m-d H:i', "{$date} {$window['end']}", $tz);
                if ($windowStartLocal === false || $windowEndLocal === false) {
                    continue;
                }

                $cursor = $windowStartLocal->copy();
                while ($cursor->copy()->addMinutes($durationMinutes)->lte($windowEndLocal)) {
                    $slotStartLocal = $cursor->copy();
                    $slotEndLocal = $cursor->copy()->addMinutes($durationMinutes);
                    $slotStartUtc = $slotStartLocal->copy()->utc();
                    $slotEndUtc = $slotEndLocal->copy()->utc();

                    if (
                        ! $this->overlapsBlockedTime($providerBlocks, $slotStartUtc, $slotEndUtc)
                        && ! $this->overlapsAppointment($providerAppointments, $slotStartUtc, $slotEndUtc)
                    ) {
                        $slotKey = $slotStartUtc->toIso8601String();
                        if (! array_key_exists($slotKey, $slotMap)) {
                            $slotMap[$slotKey] = [
                                'start' => $slotStartUtc->toIso8601String(),
                                'end' => $slotEndUtc->toIso8601String(),
                                'local_start' => $slotStartLocal->format('H:i'),
                                'local_end' => $slotEndLocal->format('H:i'),
                                'label' => $slotStartLocal->format('h:i A'),
                                'dentist_user_ids' => [],
                            ];
                        }

                        if (! in_array($providerUserId, $slotMap[$slotKey]['dentist_user_ids'], true)) {
                            $slotMap[$slotKey]['dentist_user_ids'][] = $providerUserId;
                        }
                    }

                    $cursor->addMinutes($stepMinutes);
                }
            }
        }

        ksort($slotMap);

        return [
            'date' => $date,
            'timezone' => $tz,
            'duration_minutes' => $durationMinutes,
            'step_minutes' => $stepMinutes,
            'dentist_user_id' => $dentistUserId,
            'has_configured_schedule' => $hasConfiguredSchedule,
            'slots' => array_values($slotMap),
        ];
    }

    /**
     * @param  Collection<int, ClinicBlockedTime>  $blocks
     */
    private function overlapsBlockedTime($blocks, Carbon $slotStartUtc, Carbon $slotEndUtc): bool
    {
        foreach ($blocks as $block) {
            if ($block->starts_at !== null && $block->ends_at !== null
                && $block->starts_at->lt($slotEndUtc)
                && $block->ends_at->gt($slotStartUtc)
            ) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  Collection<int, Appointment>  $appointments
     */
    private function overlapsAppointment($appointments, Carbon $slotStartUtc, Carbon $slotEndUtc): bool
    {
        foreach ($appointments as $appt) {
            if ($appt->scheduled_start !== null && $appt->scheduled_end !== null
                && $appt->scheduled_start->lt($slotEndUtc)
                && $appt->scheduled_end->gt($slotStartUtc)
            ) {
                return true;
            }
        }

        return false;
    }
}
