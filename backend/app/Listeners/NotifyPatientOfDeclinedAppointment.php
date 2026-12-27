<?php

declare(strict_types=1);

namespace App\Listeners;

use App\Events\AppointmentDeclined;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\InAppNotification;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Queue\InteractsWithQueue;

class NotifyPatientOfDeclinedAppointment implements ShouldQueueAfterCommit
{
    use InteractsWithQueue;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(AppointmentDeclined $event): void
    {
        $clinic = Clinic::query()->find($event->clinicId);
        if ($clinic === null) {
            return;
        }

        $this->tenantContext->runInTransaction($clinic, function (Clinic $clinic) use ($event): void {
            $appointment = Appointment::query()
                ->with(['patient' => static fn ($q) => $q->withTrashed()])
                ->find($event->appointmentId);

            if ($appointment === null || $appointment->patient === null || $appointment->patient->user_id === null) {
                return;
            }

            $tz = $clinic->resolvedTimezone();
            $formattedStart = $appointment->scheduled_start !== null
                ? $appointment->scheduled_start->copy()->timezone($tz)->format('M j, Y \a\t g:i A')
                : 'the requested time';

            $body = sprintf('Your appointment request for %s (%s) at %s was declined.', $formattedStart, $tz, $clinic->name);
            if ($event->declineReason !== null && trim($event->declineReason) !== '') {
                $body .= ' Reason: '.trim($event->declineReason);
            }

            InAppNotification::query()->create([
                'clinic_id' => $clinic->id,
                'user_id' => $appointment->patient->user_id,
                'title' => 'Appointment Request Declined',
                'body' => $body,
                'category' => InAppNotification::CATEGORY_APPOINTMENT,
                'action_url' => '/app?tab=book',
            ]);
        });
    }
}
