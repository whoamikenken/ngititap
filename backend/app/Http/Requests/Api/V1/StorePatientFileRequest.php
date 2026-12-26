<?php

declare(strict_types=1);

namespace App\Http\Requests\Api\V1;

use App\Models\PatientFile;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

class StorePatientFileRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'file' => [
                'required',
                'file',
                'max:'.PatientFile::MAX_FILE_SIZE_KB,
                'mimetypes:'.implode(',', PatientFile::ALLOWED_MIME_TYPES),
            ],
            'category' => [
                'required',
                'string',
                Rule::in(PatientFile::CATEGORIES),
            ],
            'notes' => ['nullable', 'string', 'max:2000'],
        ];
    }

    /**
     * @return array<string, string>
     */
    public function messages(): array
    {
        return [
            'file.mimetypes' => 'Only JPEG, PNG, WebP images and PDF documents are allowed for clinical records.',
            'file.max' => 'Clinical files must not exceed 15 MB.',
        ];
    }
}
