<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\InventoryItem;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StoreInventoryItemRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $merge = [];

        foreach (['sku', 'supplier_name', 'notes', 'expires_at'] as $nullableString) {
            if ($this->has($nullableString)) {
                $val = is_string($this->input($nullableString)) ? trim($this->input($nullableString)) : null;
                $merge[$nullableString] = ($val === '' || $val === null) ? null : $val;
            }
        }

        if (is_string($this->input('name'))) {
            $merge['name'] = trim($this->input('name'));
        }

        if (is_string($this->input('category'))) {
            $merge['category'] = strtolower(trim($this->input('category')));
        }

        $unitInput = $this->input('unit');
        if ($unitInput === null || (is_string($unitInput) && trim($unitInput) === '')) {
            $merge['unit'] = 'pcs';
        } elseif (is_string($unitInput)) {
            $merge['unit'] = trim($unitInput);
        }

        if (! $this->has('quantity_on_hand') || $this->input('quantity_on_hand') === null || $this->input('quantity_on_hand') === '') {
            $merge['quantity_on_hand'] = 0;
        }

        if (! $this->has('reorder_level') || $this->input('reorder_level') === null || $this->input('reorder_level') === '') {
            $merge['reorder_level'] = 5;
        }

        if (! $this->has('unit_cost_centavos') || $this->input('unit_cost_centavos') === null || $this->input('unit_cost_centavos') === '') {
            $merge['unit_cost_centavos'] = 0;
        }

        $this->merge($merge);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'sku' => ['nullable', 'string', 'max:64'],
            'name' => ['required', 'string', 'max:160'],
            'category' => ['required', 'string', Rule::in(InventoryItem::CATEGORIES)],
            'unit' => ['required', 'string', 'max:32'],
            'quantity_on_hand' => ['required', 'integer', 'min:0'],
            'reorder_level' => ['required', 'integer', 'min:0'],
            'unit_cost_centavos' => ['required', 'integer', 'min:0'],
            'supplier_name' => ['nullable', 'string', 'max:160'],
            'expires_at' => ['nullable', 'date'],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }
}
