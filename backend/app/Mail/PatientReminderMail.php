<?php

declare(strict_types=1);

namespace App\Mail;

use App\Models\Reminder;
use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Queue\SerializesModels;

class PatientReminderMail extends Mailable
{
    use Queueable;
    use SerializesModels;

    public function __construct(
        public readonly string $clinicName,
        public readonly string $patientName,
        public readonly string $reminderType,
        public readonly string $reminderMessage,
        public readonly ?string $scheduledForFormatted = null,
        public readonly ?string $appointmentStartFormatted = null,
    ) {}

    public function envelope(): Envelope
    {
        $subjectPrefix = match ($this->reminderType) {
            Reminder::TYPE_APPOINTMENT_24H => 'Appointment Reminder',
            Reminder::TYPE_RECALL_6M => '6-Month Dental Recall Reminder',
            Reminder::TYPE_BRACES_ADJUSTMENT => 'Braces Adjustment Reminder',
            default => 'Dental Care Reminder',
        };

        return new Envelope(
            subject: sprintf('%s — %s', $subjectPrefix, $this->clinicName),
        );
    }

    public function content(): Content
    {
        return new Content(
            view: 'emails.patient-reminder',
        );
    }
}
