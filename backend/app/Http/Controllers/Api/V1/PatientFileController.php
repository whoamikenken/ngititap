<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StorePatientFileRequest;
use App\Models\Patient;
use App\Models\PatientFile;
use App\Services\AuditLogger;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use RuntimeException;
use Symfony\Component\HttpFoundation\Response;

class PatientFileController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/patients/{patientId}/files
     * Lists non-archived clinical media & sealed consent PDFs with short-lived (5-minute) signed URLs.
     */
    public function index(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', PatientFile::class)) {
            return response()->json([
                'message' => 'Only clinic staff may view patient clinical files.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $query = PatientFile::query()
            ->with('uploadedBy:id,name')
            ->where('patient_id', $patient->id);

        $category = trim((string) $request->query('category', ''));
        if ($category !== '' && in_array($category, PatientFile::CATEGORIES, true)) {
            $query->where('category', $category);
        }

        $files = $query
            ->orderByDesc('created_at')
            ->get();

        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);

        return response()->json([
            'data' => $files
                ->map(fn (PatientFile $file): array => $this->serializeFile($file, $expiresAt))
                ->values(),
            'meta' => [
                'patient_id' => $patient->id,
                'total_files' => $files->count(),
                'signed_url_ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
            ],
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/files
     * Validates MIME type & size, computes SHA-256 hash, uploads strictly to private s3 disk,
     * writes append-only audit_logs, and returns metadata + 5-minute signed URL.
     */
    public function store(StorePatientFileRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('create', PatientFile::class)) {
            return response()->json([
                'message' => 'Only clinic staff may upload patient clinical files.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        $uploadedFile = $request->file('file');
        abort_if($uploadedFile === null, Response::HTTP_UNPROCESSABLE_ENTITY, 'File upload is required.');

        $detectedMime = (string) ($uploadedFile->getMimeType() ?? $uploadedFile->getClientMimeType());
        $extension = PatientFile::ALLOWED_MIME_EXTENSIONS[$detectedMime] ?? null;

        if ($extension === null) {
            return response()->json([
                'message' => 'Unsupported clinical file MIME type.',
                'errors' => [
                    'file' => ['Only JPEG, PNG, WebP images and PDF documents are allowed for clinical records.'],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $realPath = $uploadedFile->getRealPath();
        if ($realPath === false || ! is_readable($realPath)) {
            return response()->json([
                'message' => 'Unable to read uploaded file contents.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $sha256Hash = hash_file('sha256', $realPath);
        if ($sha256Hash === false) {
            return response()->json([
                'message' => 'Unable to compute uploaded file checksum.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $sizeBytes = (int) ($uploadedFile->getSize() ?: filesize($realPath));
        $fileId = (string) Str::uuid();
        $directory = sprintf('clinics/%s/patients/%s', $clinic->id, $patient->id);
        $filename = sprintf('%s.%s', $fileId, $extension);
        $storageKey = sprintf('%s/%s', $directory, $filename);

        $originalName = Str::limit(
            basename((string) $uploadedFile->getClientOriginalName()) ?: "upload.{$extension}",
            255,
            '',
        );

        $notes = isset($data['notes']) && trim((string) $data['notes']) !== ''
            ? trim((string) $data['notes'])
            : null;

        $file = PatientFile::query()->create([
            'id' => $fileId,
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'uploaded_by_user_id' => $user->id,
            'category' => $data['category'],
            'original_filename' => $originalName,
            'storage_key' => $storageKey,
            'mime_type' => $detectedMime,
            'size_bytes' => $sizeBytes,
            'sha256_hash' => $sha256Hash,
            'notes' => $notes,
        ]);

        AuditLogger::record(
            action: 'patient_file.uploaded',
            auditable: $file,
            metadata: [
                'patient_id' => $patient->id,
                'category' => $file->category,
                'mime_type' => $file->mime_type,
                'size_bytes' => $file->size_bytes,
                'sha256_hash' => $file->sha256_hash,
                'storage_key' => $file->storage_key,
            ],
            actorUserId: $user->id,
            ipAddress: $request->ip(),
        );

        // Defer S3/MinIO upload strictly after the PostgreSQL transaction commits
        // so slow external object-storage I/O never holds an open database transaction or lock.
        DB::afterCommit(static function () use ($directory, $uploadedFile, $filename, $detectedMime): void {
            $storedPath = Storage::disk('s3')->putFileAs($directory, $uploadedFile, $filename, [
                'visibility' => 'private',
                'ContentType' => $detectedMime,
            ]);

            if ($storedPath === false) {
                throw new RuntimeException('Unable to store clinical file in private object storage.');
            }
        });

        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);

        return response()->json([
            'message' => 'Clinical file uploaded securely.',
            'file' => $this->serializeFile($file->load('uploadedBy:id,name'), $expiresAt),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/patients/{patientId}/files/{fileId}/signed-url
     * Mints a fresh 5-minute signed URL from private S3/MinIO storage and records an audit trail entry.
     */
    public function signedUrl(Request $request, string $patientId, string $fileId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', PatientFile::class)) {
            return response()->json([
                'message' => 'Only clinic staff may request signed URLs for patient clinical files.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $file = PatientFile::query()
            ->where('patient_id', $patient->id)
            ->find($fileId);

        if ($file === null) {
            return response()->json(['message' => 'Clinical file not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('view', $file)) {
            return response()->json([
                'message' => 'Only clinic staff may request signed URLs for patient clinical files.',
            ], Response::HTTP_FORBIDDEN);
        }

        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);
        $signedUrl = Storage::disk('s3')->temporaryUrl($file->storage_key, $expiresAt);

        AuditLogger::record(
            action: 'patient_file.signed_url_issued',
            auditable: $file,
            metadata: [
                'patient_id' => $patient->id,
                'category' => $file->category,
                'ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
                'expires_at' => $expiresAt->toIso8601String(),
            ],
            actorUserId: $user->id,
            ipAddress: $request->ip(),
        );

        return response()->json([
            'file_id' => $file->id,
            'signed_url' => $signedUrl,
            'expires_at' => $expiresAt->toIso8601String(),
            'ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
        ]);
    }

    /**
     * DELETE /api/v1/patients/{patientId}/files/{fileId}
     * Owner & Associate Dentist only. Performs RA 9484 soft-delete ONLY — NEVER deletes the S3 object
     * or hard-deletes the database row.
     */
    public function destroy(Request $request, string $patientId, string $fileId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('deleteAny', PatientFile::class)) {
            return response()->json([
                'message' => 'Only clinic owners and associate dentists may archive clinical files.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $file = PatientFile::query()
            ->where('patient_id', $patient->id)
            ->find($fileId);

        if ($file === null) {
            return response()->json(['message' => 'Clinical file not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('delete', $file)) {
            return response()->json([
                'message' => 'Only clinic owners and associate dentists may archive clinical files.',
            ], Response::HTTP_FORBIDDEN);
        }

        $file->delete(); // SoftDeletes tombstone ONLY — NEVER delete underlying S3 object (RA 9484)

        AuditLogger::record(
            action: 'patient_file.archived',
            auditable: $file,
            metadata: [
                'patient_id' => $patient->id,
                'category' => $file->category,
                'storage_key' => $file->storage_key,
                'sha256_hash' => $file->sha256_hash,
                's3_object_preserved' => true,
                'retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE',
            ],
            actorUserId: $user->id,
            ipAddress: $request->ip(),
        );

        return response()->json([
            'message' => 'Clinical file archived (retained under RA 9484 10-year retention policy; private storage object preserved).',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeFile(PatientFile $file, Carbon $expiresAt): array
    {
        return [
            'id' => $file->id,
            'clinic_id' => $file->clinic_id,
            'patient_id' => $file->patient_id,
            'uploaded_by_user_id' => $file->uploaded_by_user_id,
            'uploaded_by_name' => $file->relationLoaded('uploadedBy') ? $file->uploadedBy?->name : null,
            'category' => $file->category,
            'original_filename' => $file->original_filename,
            'mime_type' => $file->mime_type,
            'size_bytes' => $file->size_bytes,
            'sha256_hash' => $file->sha256_hash,
            'notes' => $file->notes,
            'signed_url' => Storage::disk('s3')->temporaryUrl($file->storage_key, $expiresAt),
            'signed_url_expires_at' => $expiresAt->toIso8601String(),
            'created_at' => $file->created_at?->toIso8601String(),
            'updated_at' => $file->updated_at?->toIso8601String(),
            'deleted_at' => $file->deleted_at?->toIso8601String(),
        ];
    }
}
