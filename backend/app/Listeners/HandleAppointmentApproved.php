<?php

declare(strict_types=1);

namespace App\Listeners;

use App\Events\AppointmentApproved;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\InAppNotification;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Queue\InteractsWithQueue;

class HandleAppointmentApproved implements ShouldQueueAfterCommit
{
    use InteractsWithQueue;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(AppointmentApproved $event): void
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
            $tz = $clinic->resolvedTimezone();
            $formattedStart = $appointment->scheduled_start !== null
                ? $appointment->scheduled_start->copy()->timezone($tz)->format('M j, Y \a\t g:i A')
                : 'your scheduled time';

            if ($patient !== null && $patient->user_id !== null) {
                InAppNotification::query()->create([
                    'clinic_id' => $clinic->id,
                    'user_id' => $patient->user_id,
                    'title' => 'Appointment Approved',
                    'body' => sprintf('Your dental visit on %s (%s) at %s has been approved.', $formattedStart, $tz, $clinic->name),
                    'category' => InAppNotification::CATEGORY_APPOINTMENT,
                    'action_url' => '/app?tab=home',
                ]);
            }

            if (
                $patient !== null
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
