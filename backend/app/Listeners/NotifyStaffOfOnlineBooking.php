<?php

declare(strict_types=1);

namespace App\Listeners;

use App\Events\AppointmentBookedOnline;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\InAppNotification;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Queue\InteractsWithQueue;

class NotifyStaffOfOnlineBooking implements ShouldQueueAfterCommit
{
    use InteractsWithQueue;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(AppointmentBookedOnline $event): void
    {
        $clinic = Clinic::query()->find($event->clinicId);
        if ($clinic === null) {
            return;
        }

        $this->tenantContext->runInTransaction($clinic, function (Clinic $clinic) use ($event): void {
            $appointment = Appointment::query()
                ->with(['patient' => static fn ($q) => $q->withTrashed(), 'dentist:id,name'])
                ->find($event->appointmentId);

            if ($appointment === null) {
                return;
            }

            $patient = $appointment->patient;
            $patientName = $patient !== null
                ? trim($patient->first_name.' '.$patient->last_name)
                : 'A patient';

            $tz = $clinic->resolvedTimezone();
            $formattedStart = $appointment->scheduled_start !== null
                ? $appointment->scheduled_start->copy()->timezone($tz)->format('M j, Y \a\t g:i A')
                : 'upcoming slot';

            $staffUserIds = ClinicMembership::query()
                ->whereIn('role', [
                    ClinicMembership::ROLE_OWNER,
                    ClinicMembership::ROLE_RECEPTIONIST,
                ])
                ->where('is_active', true)
                ->pluck('user_id')
                ->unique()
                ->values();

            $title = $event->requiresApproval
                ? 'New Online Booking Request'
                : 'New Online Booking Scheduled';

            $body = $event->requiresApproval
                ? sprintf('%s requested an appointment for %s (%s). Review and approve in Schedule.', $patientName, $formattedStart, $tz)
                : sprintf('%s booked an appointment for %s (%s).', $patientName, $formattedStart, $tz);

            foreach ($staffUserIds as $staffUserId) {
                InAppNotification::query()->create([
                    'clinic_id' => $clinic->id,
                    'user_id' => (string) $staffUserId,
                    'title' => $title,
                    'body' => $body,
                    'category' => InAppNotification::CATEGORY_APPOINTMENT,
                    'action_url' => '/app?tab=schedule',
                ]);
            }

            // If auto-scheduled (no approval required), schedule a 24h reminder when enabled & > 24h away
            if (
                ! $event->requiresApproval
                && $patient !== null
                && $clinic->autoSchedules24hReminder()
                && $appointment->scheduled_start !== null
                && $appointment->scheduled_start->gt(now()->addHours(24))
            ) {
                $alreadyExists = Reminder::query()
                    ->where('appointment_id', $appointment->id)
                    ->where('type', Reminder::TYPE_APPOINTMENT_24H)
                    ->whereIn('status', [Reminder::STATUS_PENDING, Reminder::STATUS_QUEUED])
                    ->exists();

                if (! $alreadyExists) {
                    Reminder::query()->create([
                        'clinic_id' => $clinic->id,
                        'patient_id' => $patient->id,
                        'appointment_id' => $appointment->id,
                        'type' => Reminder::TYPE_APPOINTMENT_24H,
                        'channel' => $clinic->defaultReminderChannel(),
                        'scheduled_for' => $appointment->scheduled_start->copy()->subHours(24),
                        'status' => Reminder::STATUS_PENDING,
                        'message' => Reminder::buildDefaultMessage(
                            Reminder::TYPE_APPOINTMENT_24H,
                            $clinic,
                            $patient,
                            $appointment,
                        ),
                    ]);
                }
            }
        });
    }
}
