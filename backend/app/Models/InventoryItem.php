<?php

declare(strict_types=1);

namespace App\Models;

use App\Models\Concerns\BelongsToClinic;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\SoftDeletes;

class InventoryItem extends Model
{
    use BelongsToClinic;
    use HasFactory;
    use HasUuids;
    use SoftDeletes;

    public const CATEGORY_CONSUMABLE = 'consumable';

    public const CATEGORY_INSTRUMENT = 'instrument';

    public const CATEGORY_MEDICATION = 'medication';

    public const CATEGORY_IMPLANT = 'implant';

    public const CATEGORY_ORTHODONTIC = 'orthodontic';

    public const CATEGORY_OTHER = 'other';

    /**
     * @var list<string>
     */
    public const CATEGORIES = [
        self::CATEGORY_CONSUMABLE,
        self::CATEGORY_INSTRUMENT,
        self::CATEGORY_MEDICATION,
        self::CATEGORY_IMPLANT,
        self::CATEGORY_ORTHODONTIC,
        self::CATEGORY_OTHER,
    ];

    public $incrementing = false;

    protected $keyType = 'string';

    protected $fillable = [
        'clinic_id',
        'sku',
        'name',
        'category',
        'unit',
        'quantity_on_hand',
        'reorder_level',
        'unit_cost_centavos',
        'supplier_name',
        'expires_at',
        'notes',
    ];

    /**
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'quantity_on_hand' => 'integer',
            'reorder_level' => 'integer',
            'unit_cost_centavos' => 'integer',
            'expires_at' => 'date',
        ];
    }

    public function isLowStock(): bool
    {
        return $this->quantity_on_hand <= $this->reorder_level;
    }

    public function totalValueCentavos(): int
    {
        return $this->quantity_on_hand * $this->unit_cost_centavos;
    }
}
