<?php

declare(strict_types=1);

namespace App\Services\Sms;

use App\Contracts\SmsTransportInterface;
use Illuminate\Support\Facades\Log;
use RuntimeException;

/**
 * Default pluggable SMS adapter for local development and staging.
 * Swap the binding in AppServiceProvider to Semaphore/Twilio/Vonage when going live.
 */
class LogSmsTransport implements SmsTransportInterface
{
    /**
     * @param  array<string, mixed>  $context
     */
    public function send(string $toPhone, string $message, array $context = []): void
    {
        $normalizedPhone = trim($toPhone);
        if ($normalizedPhone === '') {
            throw new RuntimeException('Cannot send SMS reminder: recipient phone number is empty.');
        }

        Log::info('SMS reminder dispatched via LogSmsTransport', [
            'to' => $normalizedPhone,
            'message' => $message,
            'context' => $context,
        ]);
    }
}
