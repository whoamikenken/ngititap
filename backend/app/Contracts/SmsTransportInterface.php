<?php

declare(strict_types=1);

namespace App\Contracts;

use RuntimeException;

interface SmsTransportInterface
{
    /**
     * Send an SMS reminder to a recipient phone number (Philippine E.164 format, e.g. +639XXXXXXXXX).
     *
     * @param  array<string, mixed>  $context
     *
     * @throws RuntimeException When the SMS provider rejects or fails to deliver the message.
     */
    public function send(string $toPhone, string $message, array $context = []): void;
}
