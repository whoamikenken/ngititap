<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Support\ToothNotation;
use InvalidArgumentException;
use PHPUnit\Framework\TestCase;

class ToothNotationTest extends TestCase
{
    public function test_valid_fdi_codes_cover_all_32_permanent_and_20_primary_teeth(): void
    {
        $codes = ToothNotation::validFdiCodes();

        $this->assertCount(52, $codes);

        // Spot-check quadrant boundaries
        foreach ([11, 18, 21, 28, 31, 38, 41, 48] as $permanent) {
            $this->assertTrue(ToothNotation::isValidFdi($permanent));
            $this->assertSame('permanent', ToothNotation::dentition($permanent));
        }

        foreach ([51, 55, 61, 65, 71, 75, 81, 85] as $primary) {
            $this->assertTrue(ToothNotation::isValidFdi($primary));
            $this->assertSame('primary', ToothNotation::dentition($primary));
        }

        // Invalid gap and out-of-range codes
        foreach ([-11, 0, 1, 10, 19, 20, 29, 30, 39, 40, 49, 50, 56, 60, 66, 70, 76, 80, 86, 91, 99] as $invalid) {
            $this->assertFalse(ToothNotation::isValidFdi($invalid), "FDI {$invalid} should be invalid");
        }
    }

    public function test_fdi_to_universal_and_back_round_trips_for_all_52_teeth(): void
    {
        $expectedAnchors = [
            18 => '1',
            11 => '8',
            21 => '9',
            28 => '16',
            38 => '17',
            31 => '24',
            41 => '25',
            48 => '32',
            55 => 'A',
            51 => 'E',
            61 => 'F',
            65 => 'J',
            75 => 'K',
            71 => 'O',
            81 => 'P',
            85 => 'T',
        ];

        foreach ($expectedAnchors as $fdi => $universal) {
            $this->assertSame($universal, ToothNotation::toUniversal($fdi));
            $this->assertSame($fdi, ToothNotation::fromUniversal($universal));
        }

        // Round-trip every single valid tooth code
        foreach (ToothNotation::validFdiCodes() as $fdi) {
            $universal = ToothNotation::toUniversal($fdi);
            $this->assertSame($fdi, ToothNotation::fromUniversal($universal));
        }

        // Also supports optional "#" prefix and lowercase letters
        $this->assertSame(11, ToothNotation::fromUniversal('#8'));
        $this->assertSame(55, ToothNotation::fromUniversal('a'));
    }

    public function test_fdi_to_palmer_and_back_round_trips_for_all_52_teeth(): void
    {
        $expectedAscii = [
            18 => 'UR8',
            11 => 'UR1',
            21 => 'UL1',
            28 => 'UL8',
            31 => 'LL1',
            38 => 'LL8',
            41 => 'LR1',
            48 => 'LR8',
            55 => 'URE',
            51 => 'URA',
            61 => 'ULA',
            65 => 'ULE',
            71 => 'LLA',
            75 => 'LLE',
            81 => 'LRA',
            85 => 'LRE',
        ];

        $expectedSymbols = [
            18 => '8┘',
            11 => '1┘',
            21 => '└1',
            28 => '└8',
            31 => '┌1',
            38 => '┌8',
            41 => '1┐',
            48 => '8┐',
            55 => 'E┘',
            61 => '└A',
            75 => '┌E',
            81 => 'A┐',
        ];

        foreach ($expectedAscii as $fdi => $palmer) {
            $this->assertSame($palmer, ToothNotation::toPalmer($fdi));
            $this->assertSame($fdi, ToothNotation::fromPalmer($palmer));
        }

        foreach ($expectedSymbols as $fdi => $symbol) {
            $this->assertSame($symbol, ToothNotation::toPalmerSymbol($fdi));
            $this->assertSame($fdi, ToothNotation::fromPalmer($symbol));
        }

        foreach (ToothNotation::validFdiCodes() as $fdi) {
            $this->assertSame($fdi, ToothNotation::fromPalmer(ToothNotation::toPalmer($fdi)));
            $this->assertSame($fdi, ToothNotation::fromPalmer(ToothNotation::toPalmerSymbol($fdi)));
        }

        // Tolerates whitespace/lowercase ASCII Palmer
        $this->assertSame(26, ToothNotation::fromPalmer('ul 6'));
        $this->assertSame(74, ToothNotation::fromPalmer('ll-d'));
    }

    public function test_format_and_labels_output_all_notations(): void
    {
        $this->assertSame('16', ToothNotation::format(16, 'fdi'));
        $this->assertSame('3', ToothNotation::format(16, 'universal'));
        $this->assertSame('UR6', ToothNotation::format(16, 'palmer'));

        $this->assertSame([
            'fdi' => '16',
            'universal' => '3',
            'palmer' => 'UR6',
            'palmer_symbol' => '6┘',
            'dentition' => 'permanent',
        ], ToothNotation::labels(16));
    }

    public function test_invalid_inputs_throw_invalid_argument_exception(): void
    {
        $this->expectException(InvalidArgumentException::class);
        ToothNotation::toUniversal(19);
    }

    public function test_invalid_universal_throws_invalid_argument_exception(): void
    {
        $this->expectException(InvalidArgumentException::class);
        ToothNotation::fromUniversal('33');
    }

    public function test_invalid_palmer_throws_invalid_argument_exception(): void
    {
        $this->expectException(InvalidArgumentException::class);
        ToothNotation::fromPalmer('UR9');
    }
}
