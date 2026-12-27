<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\InventoryItem;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class UpdateInventoryItemRequest extends FormRequest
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

        if ($this->has('name') && is_string($this->input('name'))) {
            $merge['name'] = trim($this->input('name'));
        }

        if ($this->has('category') && is_string($this->input('category'))) {
            $merge['category'] = strtolower(trim($this->input('category')));
        }

        if ($this->has('unit') && is_string($this->input('unit'))) {
            $merge['unit'] = trim($this->input('unit'));
        }

        if ($merge !== []) {
            $this->merge($merge);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'sku' => ['sometimes', 'nullable', 'string', 'max:64'],
            'name' => ['sometimes', 'required', 'string', 'max:160'],
            'category' => ['sometimes', 'required', 'string', Rule::in(InventoryItem::CATEGORIES)],
            'unit' => ['sometimes', 'required', 'string', 'max:32'],
            'reorder_level' => ['sometimes', 'required', 'integer', 'min:0'],
            'unit_cost_centavos' => ['sometimes', 'required', 'integer', 'min:0'],
            'supplier_name' => ['sometimes', 'nullable', 'string', 'max:160'],
            'expires_at' => ['sometimes', 'nullable', 'date'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:2000'],
        ];
    }
}
