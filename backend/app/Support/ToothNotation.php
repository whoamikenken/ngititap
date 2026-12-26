<?php

declare(strict_types=1);

namespace App\Support;

use InvalidArgumentException;

/**
 * Dental tooth notation mapper converting canonical ISO 3950 (FDI) codes
 * to and from ADA Universal and Palmer notations for both permanent (32 teeth:
 * 11-18, 21-28, 31-38, 41-48) and primary/deciduous (20 teeth: 51-55, 61-65,
 * 71-75, 81-85) dentitions.
 */
final class ToothNotation
{
    public const NOTATION_FDI = 'fdi';

    public const NOTATION_UNIVERSAL = 'universal';

    public const NOTATION_PALMER = 'palmer';

    /** @var list<string> */
    public const NOTATIONS = [
        self::NOTATION_FDI,
        self::NOTATION_UNIVERSAL,
        self::NOTATION_PALMER,
    ];

    /** @var array<int, string> */
    private const FDI_TO_UNIVERSAL = [
        // Permanent Upper Right (Q1)
        18 => '1', 17 => '2', 16 => '3', 15 => '4', 14 => '5', 13 => '6', 12 => '7', 11 => '8',
        // Permanent Upper Left (Q2)
        21 => '9', 22 => '10', 23 => '11', 24 => '12', 25 => '13', 26 => '14', 27 => '15', 28 => '16',
        // Permanent Lower Left (Q3)
        38 => '17', 37 => '18', 36 => '19', 35 => '20', 34 => '21', 33 => '22', 32 => '23', 31 => '24',
        // Permanent Lower Right (Q4)
        41 => '25', 42 => '26', 43 => '27', 44 => '28', 45 => '29', 46 => '30', 47 => '31', 48 => '32',
        // Primary Upper Right (Q5)
        55 => 'A', 54 => 'B', 53 => 'C', 52 => 'D', 51 => 'E',
        // Primary Upper Left (Q6)
        61 => 'F', 62 => 'G', 63 => 'H', 64 => 'I', 65 => 'J',
        // Primary Lower Left (Q7)
        75 => 'K', 74 => 'L', 73 => 'M', 72 => 'N', 71 => 'O',
        // Primary Lower Right (Q8)
        81 => 'P', 82 => 'Q', 83 => 'R', 84 => 'S', 85 => 'T',
    ];

    /** @var array<int, string> */
    private const QUADRANT_TO_PALMER_PREFIX = [
        1 => 'UR',
        2 => 'UL',
        3 => 'LL',
        4 => 'LR',
        5 => 'UR',
        6 => 'UL',
        7 => 'LL',
        8 => 'LR',
    ];

    /** @var array<int, string> */
    private const PRIMARY_POSITION_LETTERS = [
        1 => 'A',
        2 => 'B',
        3 => 'C',
        4 => 'D',
        5 => 'E',
    ];

    /**
     * @return list<int>
     */
    public static function validFdiCodes(): array
    {
        return array_keys(self::FDI_TO_UNIVERSAL);
    }

    public static function isValidFdi(int $fdi): bool
    {
        return array_key_exists($fdi, self::FDI_TO_UNIVERSAL);
    }

    public static function dentition(int $fdi): string
    {
        self::assertValidFdi($fdi);

        return $fdi >= 51 ? 'primary' : 'permanent';
    }

    public static function toUniversal(int $fdi): string
    {
        self::assertValidFdi($fdi);

        return self::FDI_TO_UNIVERSAL[$fdi];
    }

    public static function fromUniversal(int|string $universal): int
    {
        $normalized = strtoupper(trim((string) $universal));
        if ($normalized === '') {
            throw new InvalidArgumentException('Universal tooth notation cannot be empty.');
        }

        // Remove leading '#' if caller passed e.g. "#8"
        if (str_starts_with($normalized, '#')) {
            $normalized = substr($normalized, 1);
        }

        $lookup = array_flip(self::FDI_TO_UNIVERSAL);
        if (! array_key_exists($normalized, $lookup)) {
            throw new InvalidArgumentException("Invalid Universal tooth notation: {$universal}");
        }

        return (int) $lookup[$normalized];
    }

    /**
     * Canonical ASCII Palmer representation (e.g. "UR1", "UL8", "LLE", "LRA").
     */
    public static function toPalmer(int $fdi): string
    {
        self::assertValidFdi($fdi);

        $quadrant = intdiv($fdi, 10);
        $position = $fdi % 10;
        $prefix = self::QUADRANT_TO_PALMER_PREFIX[$quadrant];

        $token = $quadrant >= 5
            ? self::PRIMARY_POSITION_LETTERS[$position]
            : (string) $position;

        return $prefix.$token;
    }

    /**
     * Unicode quadrant-bracket Palmer symbol for chart display (e.g. "1┘", "└8", "┌E", "A┐").
     */
    public static function toPalmerSymbol(int $fdi): string
    {
        self::assertValidFdi($fdi);

        $quadrant = intdiv($fdi, 10);
        $position = $fdi % 10;
        $token = $quadrant >= 5
            ? self::PRIMARY_POSITION_LETTERS[$position]
            : (string) $position;

        return match ($quadrant) {
            1, 5 => $token.'┘',
            2, 6 => '└'.$token,
            3, 7 => '┌'.$token,
            4, 8 => $token.'┐',
            default => throw new InvalidArgumentException("Invalid FDI tooth code: {$fdi}"),
        };
    }

    /**
     * Parse either ASCII Palmer ("UR1", "UR 1", "LLA") or Unicode Palmer ("1┘", "└1", "┌A", "A┐")
     * back to its canonical FDI integer code.
     */
    public static function fromPalmer(string $palmer): int
    {
        $cleaned = trim($palmer);
        if ($cleaned === '') {
            throw new InvalidArgumentException('Palmer tooth notation cannot be empty.');
        }

        // Unicode bracket format
        if (preg_match('/^([1-8A-Ea-e])┘$/u', $cleaned, $m) === 1) {
            return self::palmerPartsToFdi('UR', strtoupper($m[1]));
        }
        if (preg_match('/^└([1-8A-Ea-e])$/u', $cleaned, $m) === 1) {
            return self::palmerPartsToFdi('UL', strtoupper($m[1]));
        }
        if (preg_match('/^┌([1-8A-Ea-e])$/u', $cleaned, $m) === 1) {
            return self::palmerPartsToFdi('LL', strtoupper($m[1]));
        }
        if (preg_match('/^([1-8A-Ea-e])┐$/u', $cleaned, $m) === 1) {
            return self::palmerPartsToFdi('LR', strtoupper($m[1]));
        }

        // ASCII quadrant + position format (e.g. UR1, UR 1, ul8, ll-e)
        $upper = strtoupper(preg_replace('/[\s\-]+/', '', $cleaned) ?? '');
        if (preg_match('/^(UR|UL|LL|LR)([1-8A-E])$/', $upper, $m) === 1) {
            return self::palmerPartsToFdi($m[1], $m[2]);
        }

        throw new InvalidArgumentException("Invalid Palmer tooth notation: {$palmer}");
    }

    public static function format(int $fdi, string $notation = self::NOTATION_FDI): string
    {
        self::assertValidFdi($fdi);

        return match (strtolower($notation)) {
            self::NOTATION_FDI => (string) $fdi,
            self::NOTATION_UNIVERSAL => self::toUniversal($fdi),
            self::NOTATION_PALMER => self::toPalmer($fdi),
            default => throw new InvalidArgumentException("Unsupported tooth notation: {$notation}"),
        };
    }

    /**
     * @return array{fdi: string, universal: string, palmer: string, palmer_symbol: string, dentition: string}
     */
    public static function labels(int $fdi): array
    {
        self::assertValidFdi($fdi);

        return [
            'fdi' => (string) $fdi,
            'universal' => self::toUniversal($fdi),
            'palmer' => self::toPalmer($fdi),
            'palmer_symbol' => self::toPalmerSymbol($fdi),
            'dentition' => self::dentition($fdi),
        ];
    }

    private static function palmerPartsToFdi(string $quadrantCode, string $token): int
    {
        $isPrimary = ctype_alpha($token);

        $quadrant = match ($quadrantCode) {
            'UR' => $isPrimary ? 5 : 1,
            'UL' => $isPrimary ? 6 : 2,
            'LL' => $isPrimary ? 7 : 3,
            'LR' => $isPrimary ? 8 : 4,
            default => throw new InvalidArgumentException("Invalid Palmer quadrant: {$quadrantCode}"),
        };

        if ($isPrimary) {
            $positionLookup = array_flip(self::PRIMARY_POSITION_LETTERS);
            if (! array_key_exists($token, $positionLookup)) {
                throw new InvalidArgumentException("Invalid primary Palmer tooth letter: {$token}");
            }
            $position = (int) $positionLookup[$token];
        } else {
            $position = (int) $token;
            if ($position < 1 || $position > 8) {
                throw new InvalidArgumentException("Invalid permanent Palmer tooth number: {$token}");
            }
        }

        return ($quadrant * 10) + $position;
    }

    private static function assertValidFdi(int $fdi): void
    {
        if (! self::isValidFdi($fdi)) {
            throw new InvalidArgumentException("Invalid FDI tooth code: {$fdi}");
        }
    }
}
