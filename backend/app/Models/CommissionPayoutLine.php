<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class CommissionPayoutLine extends Model
{
    use BelongsToClinic;
    use HasUuids;

    public const SOURCE_EXPLICIT_ITEM = 'explicit_item';

    public const SOURCE_EXPLICIT_INVOICE = 'explicit_invoice';

    public const SOURCE_LEGACY_APPOINTMENT = 'legacy_appointment';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'commission_payout_id',
        'payment_id',
        'invoice_id',
        'invoice_item_id',
        'description',
        'attributed_amount_centavos',
        'attribution_source',
        'paid_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'attributed_amount_centavos' => 'integer',
            'paid_at' => 'datetime',
        ];
    }

    public function payout(): BelongsTo
    {
        return $this->belongsTo(CommissionPayout::class, 'commission_payout_id');
    }

    public function payment(): BelongsTo
    {
        return $this->belongsTo(Payment::class);
    }

    public function invoice(): BelongsTo
    {
        return $this->belongsTo(Invoice::class);
    }

    public function invoiceItem(): BelongsTo
    {
        return $this->belongsTo(InvoiceItem::class);
    }
}
