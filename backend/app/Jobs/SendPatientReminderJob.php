<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Contracts\SmsTransportInterface;
use App\Mail\PatientReminderMail;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use RuntimeException;
use Throwable;

/**
 * Tenant-safe queued job for sending patient email/SMS reminders.
 *
 * Accepts scalar IDs only (never serialized RLS-protected Eloquent models) so that
 * Redis queue workers re-establish PostgreSQL transaction-local `app.current_clinic_id`
 * via `TenantContext::runInTransaction($clinic, ...)` before querying tenant tables.
 */
class SendPatientReminderJob implements ShouldQueue, ShouldQueueAfterCommit
{
    use Queueable;

    public int $tries = 3;

    /**
     * @var list<int>
     */
    public array $backoff = [30, 120, 300];

    public function __construct(
        public readonly string $clinicId,
        public readonly string $reminderId,
        public readonly ?string $actorUserId = null,
    ) {}

    public function handle(
        TenantContext $tenantContext,
        SmsTransportInterface $smsTransport,
    ): void {
        // `clinics` is the global tenant directory (non-RLS), safe to query before setting tenant context.
        $clinic = Clinic::query()->find($this->clinicId);

        if ($clinic === null) {
            Log::warning('SendPatientReminderJob skipped: clinic not found.', [
                'clinic_id' => $this->clinicId,
                'reminder_id' => $this->reminderId,
            ]);

            return;
        }

        $tenantContext->runInTransaction($clinic, function (Clinic $clinic) use ($smsTransport): void {
            $reminder = Reminder::query()
                ->with([
                    'patient' => static fn ($q) => $q->withTrashed(),
                    'appointment' => static fn ($q) => $q->withTrashed(),
                ])
                ->lockForUpdate()
                ->find($this->reminderId);

            if ($reminder === null) {
                Log::warning('SendPatientReminderJob skipped: reminder not found in clinic RLS scope.', [
                    'clinic_id' => $clinic->id,
                    'reminder_id' => $this->reminderId,
                ]);

                return;
            }

            // Idempotency guard: never re-send already delivered or cancelled reminders.
            if (in_array($reminder->status, [Reminder::STATUS_SENT, Reminder::STATUS_CANCELLED], true)) {
                return;
            }

            $patient = $reminder->patient;
            if ($patient === null) {
                $this->recordFailure($clinic, $reminder, 'Associated patient record was not found.');

                return;
            }

            $messageBody = trim((string) ($reminder->message ?? '')) !== ''
                ? trim((string) $reminder->message)
                : Reminder::buildDefaultMessage($reminder->type, $clinic, $patient, $reminder->appointment);

            $recipient = null;

            try {
                if ($reminder->channel === Reminder::CHANNEL_EMAIL) {
                    $email = $patient->email !== null ? trim($patient->email) : '';
                    if ($email === '') {
                        throw new RuntimeException('Patient does not have an email address on file.');
                    }
                    $recipient = $email;

                    $patientFullName = trim($patient->first_name.' '.$patient->last_name);
                    $scheduledForFormatted = $reminder->scheduled_for?->copy()
                        ->timezone('Asia/Manila')
                        ->format('M j, Y g:i A \P\H\T');
                    $appointmentStartFormatted = $reminder->appointment?->scheduled_start?->copy()
                        ->timezone('Asia/Manila')
                        ->format('M j, Y g:i A \P\H\T');

                    Mail::to($email)->send(new PatientReminderMail(
                        clinicName: $clinic->name,
                        patientName: $patientFullName !== '' ? $patientFullName : 'Patient',
                        reminderType: $reminder->type,
                        reminderMessage: $messageBody,
                        scheduledForFormatted: $scheduledForFormatted,
                        appointmentStartFormatted: $appointmentStartFormatted,
                    ));
                } elseif ($reminder->channel === Reminder::CHANNEL_SMS) {
                    $phone = trim((string) $patient->phone);
                    if ($phone === '') {
                        throw new RuntimeException('Patient does not have a mobile phone number on file.');
                    }
                    $recipient = $phone;

                    $smsTransport->send($phone, $messageBody, [
                        'clinic_id' => $clinic->id,
                        'clinic_slug' => $clinic->slug,
                        'reminder_id' => $reminder->id,
                        'patient_id' => $patient->id,
                        'type' => $reminder->type,
                    ]);
                } else {
                    throw new RuntimeException(sprintf('Unsupported reminder channel: %s', $reminder->channel));
                }

                $reminder->status = Reminder::STATUS_SENT;
                $reminder->sent_at = now();
                $reminder->failure_reason = null;
                $reminder->save();

                AuditLog::query()->create([
                    'clinic_id' => $clinic->id,
                    'actor_user_id' => $this->actorUserId,
                    'action' => 'reminder.sent',
                    'auditable_type' => Reminder::class,
                    'auditable_id' => $reminder->id,
                    'metadata_json' => [
                        'patient_id' => $reminder->patient_id,
                        'appointment_id' => $reminder->appointment_id,
                        'type' => $reminder->type,
                        'channel' => $reminder->channel,
                        'recipient' => $recipient,
                    ],
                    'ip_address' => null,
                ]);
            } catch (Throwable $e) {
                $this->recordFailure($clinic, $reminder, $e->getMessage(), $recipient);
            }
        });
    }

    private function recordFailure(
        Clinic $clinic,
        Reminder $reminder,
        string $reason,
        ?string $recipient = null,
    ): void {
        $safeReason = Str::limit(trim($reason) !== '' ? trim($reason) : 'Unknown delivery error.', 1000);

        $reminder->status = Reminder::STATUS_FAILED;
        $reminder->failure_reason = $safeReason;
        $reminder->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $this->actorUserId,
            'action' => 'reminder.failed',
            'auditable_type' => Reminder::class,
            'auditable_id' => $reminder->id,
            'metadata_json' => [
                'patient_id' => $reminder->patient_id,
                'appointment_id' => $reminder->appointment_id,
                'type' => $reminder->type,
                'channel' => $reminder->channel,
                'recipient' => $recipient,
                'failure_reason' => $safeReason,
            ],
            'ip_address' => null,
        ]);
    }
}
