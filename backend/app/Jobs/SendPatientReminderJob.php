<?php

declare(strict_types=1);

namespace App\Jobs;

use App\Contracts\SmsTransportInterface;
use App\Mail\PatientReminderMail;
use App\Models\Clinic;
use App\Models\Reminder;
use App\Services\AuditLogger;
use App\Tenancy\TenantContext;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Contracts\Queue\ShouldQueueAfterCommit;
use Illuminate\Foundation\Queue\Queueable;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Mail;
use Illuminate\Support\Str;
use Throwable;

/**
 * Tenant-safe queued job for sending patient email/SMS reminders.
 *
 * Accepts scalar IDs only (never serialized RLS-protected Eloquent models) so that
 * Redis queue workers re-establish PostgreSQL transaction-local `app.current_clinic_id`
 * via `TenantContext::runInTransaction($clinic, ...)` before querying tenant tables.
 *
 * Execution is split into three phases so external Mail/SMS I/O never holds an open
 * PostgreSQL transaction or row lock:
 *   (a) Short RLS transaction: load/lock reminder, enforce idempotency, handle permanent
 *       missing-contact/unsupported-channel errors immediately, and extract scalar payload.
 *   (b) Outside any DB transaction: perform Mail/SMS delivery. Transient transport errors
 *       are rethrown so Laravel Queue honors `$tries = 3` and `$backoff`.
 *   (c) Short RLS transaction: persist `sent` status and append `reminder.sent` audit log.
 *
 * When all retry attempts are exhausted, `failed(Throwable $e)` persists `failed` status
 * and records `reminder.failed` inside a short RLS transaction.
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

        // Phase (a): Short RLS transaction to load/lock reminder and extract scalar delivery payload.
        $deliveryPayload = $tenantContext->runInTransaction($clinic, function (Clinic $clinic): ?array {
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

                return null;
            }

            // Idempotency guard: never re-send already delivered or cancelled reminders.
            if (in_array($reminder->status, [Reminder::STATUS_SENT, Reminder::STATUS_CANCELLED], true)) {
                return null;
            }

            $patient = $reminder->patient;
            if ($patient === null) {
                $this->recordFailure($clinic, $reminder, 'Associated patient record was not found.');

                return null;
            }

            $messageBody = trim((string) ($reminder->message ?? '')) !== ''
                ? trim((string) $reminder->message)
                : Reminder::buildDefaultMessage($reminder->type, $clinic, $patient, $reminder->appointment);

            if ($reminder->channel === Reminder::CHANNEL_EMAIL) {
                $email = $patient->email !== null ? trim($patient->email) : '';
                if ($email === '') {
                    $this->recordFailure($clinic, $reminder, 'Patient does not have an email address on file.');

                    return null;
                }

                $patientFullName = trim($patient->first_name.' '.$patient->last_name);

                return [
                    'clinic_id' => $clinic->id,
                    'clinic_name' => $clinic->name,
                    'clinic_slug' => $clinic->slug,
                    'reminder_id' => $reminder->id,
                    'patient_id' => $patient->id,
                    'appointment_id' => $reminder->appointment_id,
                    'type' => $reminder->type,
                    'channel' => Reminder::CHANNEL_EMAIL,
                    'recipient' => $email,
                    'message_body' => $messageBody,
                    'patient_name' => $patientFullName !== '' ? $patientFullName : 'Patient',
                    'scheduled_for_formatted' => $reminder->scheduled_for?->copy()
                        ->timezone('Asia/Manila')
                        ->format('M j, Y g:i A \P\H\T'),
                    'appointment_start_formatted' => $reminder->appointment?->scheduled_start?->copy()
                        ->timezone('Asia/Manila')
                        ->format('M j, Y g:i A \P\H\T'),
                ];
            }

            if ($reminder->channel === Reminder::CHANNEL_SMS) {
                $phone = trim((string) $patient->phone);
                if ($phone === '') {
                    $this->recordFailure($clinic, $reminder, 'Patient does not have a mobile phone number on file.');

                    return null;
                }

                return [
                    'clinic_id' => $clinic->id,
                    'clinic_name' => $clinic->name,
                    'clinic_slug' => $clinic->slug,
                    'reminder_id' => $reminder->id,
                    'patient_id' => $patient->id,
                    'appointment_id' => $reminder->appointment_id,
                    'type' => $reminder->type,
                    'channel' => Reminder::CHANNEL_SMS,
                    'recipient' => $phone,
                    'message_body' => $messageBody,
                ];
            }

            $this->recordFailure(
                $clinic,
                $reminder,
                sprintf('Unsupported reminder channel: %s', $reminder->channel),
            );

            return null;
        });

        if ($deliveryPayload === null) {
            return;
        }

        // Phase (b): Perform external Mail/SMS network I/O strictly OUTSIDE any DB transaction.
        // Transient exceptions propagate so Laravel Queue retries with `$tries` and `$backoff`.
        if ($deliveryPayload['channel'] === Reminder::CHANNEL_EMAIL) {
            Mail::to($deliveryPayload['recipient'])->send(new PatientReminderMail(
                clinicName: $deliveryPayload['clinic_name'],
                patientName: $deliveryPayload['patient_name'],
                reminderType: $deliveryPayload['type'],
                reminderMessage: $deliveryPayload['message_body'],
                scheduledForFormatted: $deliveryPayload['scheduled_for_formatted'],
                appointmentStartFormatted: $deliveryPayload['appointment_start_formatted'],
            ));
        } else {
            $smsTransport->send($deliveryPayload['recipient'], $deliveryPayload['message_body'], [
                'clinic_id' => $deliveryPayload['clinic_id'],
                'clinic_slug' => $deliveryPayload['clinic_slug'],
                'reminder_id' => $deliveryPayload['reminder_id'],
                'patient_id' => $deliveryPayload['patient_id'],
                'type' => $deliveryPayload['type'],
            ]);
        }

        // Phase (c): Short RLS transaction to persist `sent` status and append-only audit log.
        $tenantContext->runInTransaction($clinic, function () use ($deliveryPayload): void {
            $reminder = Reminder::query()
                ->lockForUpdate()
                ->find($this->reminderId);

            if ($reminder === null || in_array($reminder->status, [Reminder::STATUS_SENT, Reminder::STATUS_CANCELLED], true)) {
                return;
            }

            $reminder->status = Reminder::STATUS_SENT;
            $reminder->sent_at = now();
            $reminder->failure_reason = null;
            $reminder->save();

            AuditLogger::record(
                action: 'reminder.sent',
                auditable: $reminder,
                metadata: [
                    'patient_id' => $reminder->patient_id,
                    'appointment_id' => $reminder->appointment_id,
                    'type' => $reminder->type,
                    'channel' => $reminder->channel,
                    'recipient' => $deliveryPayload['recipient'],
                ],
                actorUserId: $this->actorUserId,
                fromHttpContext: false,
            );
        });
    }

    /**
     * Persist final failure status and audit log once all queue retry attempts are exhausted.
     */
    public function failed(Throwable $exception): void
    {
        $clinic = Clinic::query()->find($this->clinicId);
        if ($clinic === null) {
            return;
        }

        /** @var TenantContext $tenantContext */
        $tenantContext = app(TenantContext::class);

        $tenantContext->runInTransaction($clinic, function (Clinic $clinic) use ($exception): void {
            $reminder = Reminder::query()
                ->with(['patient' => static fn ($q) => $q->withTrashed()])
                ->lockForUpdate()
                ->find($this->reminderId);

            if ($reminder === null || in_array($reminder->status, [Reminder::STATUS_SENT, Reminder::STATUS_CANCELLED], true)) {
                return;
            }

            $recipient = null;
            if ($reminder->patient !== null) {
                $rawRecipient = $reminder->channel === Reminder::CHANNEL_EMAIL
                    ? $reminder->patient->email
                    : $reminder->patient->phone;
                $trimmed = $rawRecipient !== null ? trim((string) $rawRecipient) : '';
                $recipient = $trimmed !== '' ? $trimmed : null;
            }

            $this->recordFailure($clinic, $reminder, $exception->getMessage(), $recipient);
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

        AuditLogger::record(
            action: 'reminder.failed',
            auditable: $reminder,
            metadata: [
                'patient_id' => $reminder->patient_id,
                'appointment_id' => $reminder->appointment_id,
                'type' => $reminder->type,
                'channel' => $reminder->channel,
                'recipient' => $recipient,
                'failure_reason' => $safeReason,
            ],
            actorUserId: $this->actorUserId,
            clinicId: $clinic->id,
            fromHttpContext: false,
        );
    }
}
