<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class InvoiceItem extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'invoice_id',
        'treatment_item_id',
        'procedure_id',
        'dentist_user_id',
        'description',
        'quantity',
        'unit_price_centavos',
        'line_total_centavos',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'quantity' => 'integer',
            'unit_price_centavos' => 'integer',
            'line_total_centavos' => 'integer',
        ];
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function treatmentItem(): BelongsTo
    {
        return $this->belongsTo(TreatmentItem::class)->withTrashed();
    }

    public function procedure(): BelongsTo
    {
        return $this->belongsTo(ClinicProcedure::class, 'procedure_id')->withTrashed();
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }
}
