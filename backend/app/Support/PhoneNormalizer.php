<?php

declare(strict_types=1);

namespace App\Support;

final class PhoneNormalizer
{
    /**
     * Normalize Philippine mobile numbers to strict E.164 (+639XXXXXXXXX).
     * Returns null if the input cannot be normalized to a valid +63 mobile number.
     */
    public static function normalizePh(?string $raw): ?string
    {
        if ($raw === null) {
            return null;
        }

        $cleaned = preg_replace('/[\s\-\(\)\.]+/', '', trim($raw));
        if ($cleaned === null || $cleaned === '') {
            return null;
        }

        if (preg_match('/^\+63(9\d{9})$/', $cleaned, $matches) === 1) {
            return '+63'.$matches[1];
        }

        if (preg_match('/^63(9\d{9})$/', $cleaned, $matches) === 1) {
            return '+63'.$matches[1];
        }

        if (preg_match('/^0(9\d{9})$/', $cleaned, $matches) === 1) {
            return '+63'.$matches[1];
        }

        if (preg_match('/^(9\d{9})$/', $cleaned, $matches) === 1) {
            return '+63'.$matches[1];
        }

        return null;
    }
}
