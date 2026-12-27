<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

class UpdateClinicProcedureRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $updates = [];

        if ($this->has('code')) {
            $code = is_string($this->input('code')) ? strtoupper(trim($this->input('code'))) : '';
            $updates['code'] = $code !== '' ? $code : null;
        }
        if ($this->has('name') && is_string($this->input('name'))) {
            $updates['name'] = trim($this->input('name'));
        }
        if ($this->has('category') && is_string($this->input('category'))) {
            $category = trim($this->input('category'));
            $updates['category'] = $category !== '' ? $category : 'General Dentistry';
        }
        if ($this->has('description')) {
            $description = is_string($this->input('description')) ? trim($this->input('description')) : '';
            $updates['description'] = $description !== '' ? $description : null;
        }

        if ($updates !== []) {
            $this->merge($updates);
        }
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'code' => ['sometimes', 'nullable', 'string', 'max:32'],
            'name' => ['sometimes', 'string', 'min:2', 'max:180'],
            'category' => ['sometimes', 'string', 'max:80'],
            'description' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'default_price_centavos' => ['sometimes', 'integer', 'min:0', 'max:1000000000'],
            'default_duration_minutes' => ['sometimes', 'integer', 'min:5', 'max:480'],
            'is_vat_exempt_eligible' => ['sometimes', 'boolean'],
            'is_public_on_landing' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }
}
