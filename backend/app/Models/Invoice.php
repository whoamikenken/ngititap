<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Invoice extends Model
{
    use BelongsToClinic;
    use HasFactory;
    use HasUuids;

    public const TAX_STATUS_NON_VAT = 'non_vat';

    public const TAX_STATUS_VAT_REGISTERED = 'vat_registered';

    public const STATUS_DRAFT = 'draft';

    public const STATUS_ISSUED = 'issued';

    public const STATUS_PARTIALLY_PAID = 'partially_paid';

    public const STATUS_PAID = 'paid';

    public const STATUS_VOIDED = 'voided';

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'patient_id',
        'treatment_plan_id',
        'dentist_user_id',
        'appointment_id',
        'invoice_number',
        'tax_status_snapshot',
        'is_senior_or_pwd',
        'senior_pwd_id_number',
        'subtotal_centavos',
        'vat_centavos',
        'discount_centavos',
        'total_centavos',
        'status',
        'void_reason',
        'issued_at',
        'voided_at',
        'official_receipt_number',
        'official_receipt_issued_at',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'is_senior_or_pwd' => 'boolean',
            'subtotal_centavos' => 'integer',
            'vat_centavos' => 'integer',
            'discount_centavos' => 'integer',
            'total_centavos' => 'integer',
            'issued_at' => 'datetime',
            'voided_at' => 'datetime',
            'official_receipt_issued_at' => 'datetime',
        ];
    }

    public function patient(): BelongsTo
    {
        return $this->belongsTo(Patient::class)->withTrashed();
    }

    public function treatmentPlan(): BelongsTo
    {
        return $this->belongsTo(TreatmentPlan::class)->withTrashed();
    }

    public function dentist(): BelongsTo
    {
        return $this->belongsTo(User::class, 'dentist_user_id');
    }

    public function appointment(): BelongsTo
    {
        return $this->belongsTo(Appointment::class)->withTrashed();
    }

    public function items(): HasMany
    {
        return $this->hasMany(InvoiceItem::class);
    }

    public function payments(): HasMany
    {
        return $this->hasMany(Payment::class);
    }
}
