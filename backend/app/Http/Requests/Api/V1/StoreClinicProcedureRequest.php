<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use Illuminate\Foundation\Http\FormRequest;

class StoreClinicProcedureRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    protected function prepareForValidation(): void
    {
        $code = is_string($this->input('code')) ? strtoupper(trim($this->input('code'))) : null;
        $name = is_string($this->input('name')) ? trim($this->input('name')) : null;
        $category = is_string($this->input('category')) ? trim($this->input('category')) : null;
        $description = is_string($this->input('description')) ? trim($this->input('description')) : null;

        $this->merge([
            'code' => $code !== '' ? $code : null,
            'name' => $name,
            'category' => ($category !== null && $category !== '') ? $category : 'General Dentistry',
            'description' => ($description !== null && $description !== '') ? $description : null,
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'code' => ['nullable', 'string', 'max:32'],
            'name' => ['required', 'string', 'min:2', 'max:180'],
            'category' => ['sometimes', 'string', 'max:80'],
            'description' => ['nullable', 'string', 'max:1000'],
            'default_price_centavos' => ['required', 'integer', 'min:0', 'max:1000000000'],
            'default_duration_minutes' => ['sometimes', 'integer', 'min:5', 'max:480'],
            'is_vat_exempt_eligible' => ['sometimes', 'boolean'],
            'is_public_on_landing' => ['sometimes', 'boolean'],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }
}
