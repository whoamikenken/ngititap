<?php

declare(strict_types=1);

namespace App\Listeners;

use App\Events\AppointmentStatusChanged;
use App\Models\Appointment;
use App\Models\Clinic;
use App\Models\InAppNotification;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Queue\InteractsWithQueue;

class HandleAppointmentStatusChanged implements ShouldQueueAfterCommit
{
    use InteractsWithQueue;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(AppointmentStatusChanged $event): void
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
                : 'Patient';

            $tz = $clinic->resolvedTimezone();

            if ($event->toStatus === Appointment::STATUS_CHECKED_IN) {
                $dentistUserId = $appointment->dentist_user_id ?? $event->dentistUserId;
                if ($dentistUserId !== null) {
                    $formattedStart = $appointment->scheduled_start !== null
                        ? $appointment->scheduled_start->copy()->timezone($tz)->format('g:i A')
                        : 'their visit';

                    InAppNotification::query()->create([
                        'clinic_id' => $clinic->id,
                        'user_id' => $dentistUserId,
                        'title' => 'Patient Checked In',
                        'body' => sprintf('%s has checked in for their %s appointment.', $patientName, $formattedStart),
                        'category' => InAppNotification::CATEGORY_QUEUE,
                        'action_url' => '/app?tab=schedule',
                    ]);
                }

                return;
            }

            if ($event->toStatus === Appointment::STATUS_COMPLETED) {
                if ($patient !== null && $clinic->autoSchedules6mRecall()) {
                    $alreadyExists = Reminder::query()
                        ->where('appointment_id', $appointment->id)
                        ->where('type', Reminder::TYPE_RECALL_6M)
                        ->whereIn('status', [Reminder::STATUS_PENDING, Reminder::STATUS_QUEUED])
                        ->exists();

                    if (! $alreadyExists) {
                        $recallAt = now($tz)->addMonths(6)->setTime(9, 0)->utc();

                        Reminder::query()->create([
                            'clinic_id' => $clinic->id,
                            'patient_id' => $patient->id,
                            'appointment_id' => $appointment->id,
                            'type' => Reminder::TYPE_RECALL_6M,
                            'channel' => $clinic->defaultReminderChannel(),
                            'scheduled_for' => $recallAt,
                            'status' => Reminder::STATUS_PENDING,
                            'message' => Reminder::buildDefaultMessage(
                                Reminder::TYPE_RECALL_6M,
                                $clinic,
                                $patient,
                                $appointment,
                            ),
                        ]);
                    }
                }

                return;
            }

            if ($event->toStatus === Appointment::STATUS_CANCELLED) {
                Reminder::query()
                    ->where('appointment_id', $appointment->id)
                    ->where('type', Reminder::TYPE_APPOINTMENT_24H)
                    ->where('status', Reminder::STATUS_PENDING)
                    ->update(['status' => Reminder::STATUS_CANCELLED]);
            }
        });
    }
}
