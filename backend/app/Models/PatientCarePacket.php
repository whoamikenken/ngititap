<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

class PatientCarePacket extends Model
{
    use BelongsToClinic;
    use HasUuids;
    use SoftDeletes; // RA 9484 clinical retention — NEVER hard-delete

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'dentist_user_id',
        'procedure_title',
        'tooth_fdi',
        'medications_json',
        'care_instructions_json',
        'acknowledged_at',
        'notes',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'tooth_fdi' => 'integer',
            'medications_json' => 'array',
            'care_instructions_json' => 'array',
            'acknowledged_at' => 'datetime',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class);
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }
}
