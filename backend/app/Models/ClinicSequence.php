<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class ClinicSequence extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'sequence_key',
        'current_value',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'current_value' => 'integer',
        ];
    }

    /**
     * Atomically increment and return the next sequence value for a clinic + key.
     * Safe under concurrent PostgreSQL transactions and enforced by RLS.
     */
    public static function nextValue(string $clinicId, string $sequenceKey): int
    {
        $row = DB::selectOne(
            <<<'SQL'
            INSERT INTO clinic_sequences (id, clinic_id, sequence_key, current_value, created_at, updated_at)
            VALUES (?, ?, ?, 1, NOW(), NOW())
            ON CONFLICT (clinic_id, sequence_key)
            DO UPDATE SET
                current_value = clinic_sequences.current_value + 1,
                updated_at = NOW()
            RETURNING current_value
            SQL,
            [(string) Str::uuid(), $clinicId, $sequenceKey]
        );

        return (int) ($row->current_value ?? 1);
    }
}
