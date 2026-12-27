<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreChairsideConsentRequest;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\PatientConsent;
use App\Models\PatientFile;
use App\Models\User;
use App\Services\SealedConsentPdfService;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

class ConsentIntakeController extends Controller
{
    public const DEFAULT_CONSENT_VERSION = 'ra10173-v1.0';

    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly SealedConsentPdfService $sealedConsentPdfService,
    ) {}

    /**
     * GET /api/v1/consents
     * Staff-only RA 10173 digital consent registry with sealed PDF signed URLs,
     * search (?q=), and missing-consent detection (?missing=true).
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may view the clinic consent registry.',
            ], Response::HTTP_FORBIDDEN);
        }

        $search = trim((string) $request->query('q', ''));
        $missingOnly = $request->boolean('missing');
        $includeSignedUrls = $request->has('include_signed_urls')
            ? $request->boolean('include_signed_urls')
            : true;
        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);
        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $missingPatientsQuery = Patient::query()
            ->whereDoesntHave('consents');

        if ($search !== '') {
            $like = '%'.$search.'%';
            $missingPatientsQuery->where(static function ($q) use ($like): void {
                $q->where('first_name', 'ilike', $like)
                    ->orWhere('last_name', 'ilike', $like)
                    ->orWhereRaw("(first_name || ' ' || last_name) ILIKE ?", [$like])
                    ->orWhere('phone', 'ilike', $like)
                    ->orWhere('email', 'ilike', $like);
            });
        }

        $missingPatients = $missingPatientsQuery
            ->orderByDesc('created_at')
            ->limit(200)
            ->get();

        $serializedConsents = [];
        $paginationMeta = [
            'current_page' => $page,
            'per_page' => $perPage,
            'total' => 0,
            'last_page' => 1,
        ];

        if (! $missingOnly) {
            $consentsQuery = PatientConsent::query()
                ->with([
                    'patient' => static fn ($q) => $q->withTrashed(),
                    'sealedPdfFile',
                    'signatureFile',
                ]);

            $consentTypeFilter = trim((string) $request->query('consent_type', ''));
            if ($consentTypeFilter !== '' && in_array($consentTypeFilter, PatientConsent::CONSENT_TYPES, true)) {
                $consentsQuery->where('consent_type', $consentTypeFilter);
            }

            if ($search !== '') {
                $like = '%'.$search.'%';
                $consentsQuery->where(static function ($q) use ($like): void {
                    $q->where('consent_version', 'ilike', $like)
                        ->orWhereHas('patient', static function ($pq) use ($like): void {
                            $pq->withTrashed()->where(static function ($inner) use ($like): void {
                                $inner->where('first_name', 'ilike', $like)
                                    ->orWhere('last_name', 'ilike', $like)
                                    ->orWhereRaw("(first_name || ' ' || last_name) ILIKE ?", [$like])
                                    ->orWhere('phone', 'ilike', $like)
                                    ->orWhere('email', 'ilike', $like);
                            });
                        });
                });
            }

            $paginator = $consentsQuery
                ->orderByDesc('consented_at')
                ->orderByDesc('created_at')
                ->paginate($perPage, ['*'], 'page', $page);

            $paginationMeta = PaginationHelper::meta($paginator);

            $serializedConsents = collect($paginator->items())
                ->map(fn (PatientConsent $consent): array => $this->serializeConsent($consent, $expiresAt, $includeSignedUrls))
                ->values()
                ->all();
        }

        $totalConsents = PatientConsent::query()->count();
        $patientsWithConsent = Patient::query()->whereHas('consents')->count();
        $patientsMissingConsentCount = Patient::query()->whereDoesntHave('consents')->count();

        return response()->json([
            'data' => $serializedConsents,
            'patients_missing_consent' => $missingPatients
                ->map(fn (Patient $patient): array => $this->serializeMissingPatient($patient))
                ->values()
                ->all(),
            'meta' => [
                'total_consents' => $totalConsents,
                'patients_with_consent' => $patientsWithConsent,
                'patients_missing_consent' => $patientsMissingConsentCount,
                'signed_url_ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
                'pagination' => $paginationMeta,
            ],
        ]);
    }

    /**
     * GET /api/v1/consents/{consentId}/signed-url
     * Staff-only on-demand minting of 5-minute signed URLs for a consent's sealed PDF & e-signature.
     */
    public function signedUrl(Request $request, string $consentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may request consent signed URLs.',
            ], Response::HTTP_FORBIDDEN);
        }

        $consent = PatientConsent::query()
            ->with(['sealedPdfFile', 'signatureFile'])
            ->find($consentId);

        if ($consent === null) {
            return response()->json(['message' => 'Consent record not found.'], Response::HTTP_NOT_FOUND);
        }

        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);
        $sealedPdfUrl = $this->mintSignedUrl($consent->sealedPdfFile, $expiresAt);
        $signatureUrl = $this->mintSignedUrl($consent->signatureFile, $expiresAt);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient_consent.signed_url_issued',
            'auditable_type' => PatientConsent::class,
            'auditable_id' => $consent->id,
            'metadata_json' => [
                'patient_id' => $consent->patient_id,
                'sealed_pdf_file_id' => $consent->sealed_pdf_file_id,
                'signature_file_id' => $consent->signature_file_id,
                'ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
                'expires_at' => $expiresAt->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'consent_id' => $consent->id,
            'sealed_pdf_file_id' => $consent->sealed_pdf_file_id,
            'sealed_pdf_url' => $sealedPdfUrl,
            'sealed_pdf_expires_at' => $sealedPdfUrl !== null ? $expiresAt->toIso8601String() : null,
            'signature_file_id' => $consent->signature_file_id,
            'signature_url' => $signatureUrl,
            'ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/consents
     * Staff-only chairside / walk-in RA 10173 digital consent capture with sealed PDF generation.
     */
    public function store(StoreChairsideConsentRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasStaffRole($user)) {
            return response()->json([
                'message' => 'Only clinic staff may record chairside patient consents.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $data = $request->validated();
        $updatedPatientFields = [];

        if (array_key_exists('life_threatening_allergies', $data) && is_array($data['life_threatening_allergies'])) {
            $patient->life_threatening_allergies = array_values($data['life_threatening_allergies']);
            $updatedPatientFields[] = 'life_threatening_allergies';
        }

        if (array_key_exists('medical_history_updates', $data) && is_array($data['medical_history_updates'])) {
            $patient->medical_history_json = array_merge(
                $patient->medical_history_json ?? [],
                $data['medical_history_updates'],
            );
            $updatedPatientFields[] = 'medical_history_json';
        } elseif (array_key_exists('medical_history_json', $data) && is_array($data['medical_history_json'])) {
            $patient->medical_history_json = $data['medical_history_json'];
            $updatedPatientFields[] = 'medical_history_json';
        }

        if ($updatedPatientFields !== []) {
            $patient->save();
        }

        $consentVersion = isset($data['consent_version']) && is_string($data['consent_version']) && trim($data['consent_version']) !== ''
            ? trim($data['consent_version'])
            : self::DEFAULT_CONSENT_VERSION;

        $consentType = isset($data['consent_type']) && is_string($data['consent_type'])
            ? $data['consent_type']
            : PatientConsent::TYPE_RA10173_PRIVACY;

        $procedureTitle = isset($data['procedure_title']) && is_string($data['procedure_title']) && trim($data['procedure_title']) !== ''
            ? trim($data['procedure_title'])
            : null;

        $signatureBytes = null;
        if (! empty($data['signature_data_url']) && is_string($data['signature_data_url'])) {
            $rawDataUrl = trim($data['signature_data_url']);
            if (! preg_match('/^data:image\/png;base64,([A-Za-z0-9+\/=]+)$/', $rawDataUrl, $matches)) {
                return response()->json([
                    'message' => 'Invalid e-signature format. Expected a base64-encoded PNG data URL.',
                    'errors' => [
                        'signature_data_url' => ['Signature must be a valid base64 PNG data URL (data:image/png;base64,...).'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $decoded = base64_decode($matches[1], true);
            if ($decoded === false || strlen($decoded) < 8 || substr($decoded, 0, 8) !== "\x89PNG\r\n\x1a\n") {
                return response()->json([
                    'message' => 'Invalid PNG signature payload.',
                    'errors' => [
                        'signature_data_url' => ['Decoded signature payload is not a valid PNG image.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $signatureBytes = $decoded;
        }

        $consent = PatientConsent::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'consent_version' => $consentVersion,
            'consent_type' => $consentType,
            'procedure_title' => $procedureTitle,
            'consented_at' => now(),
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent(),
        ]);

        $signatureFile = null;
        if ($signatureBytes !== null) {
            $sigStorageKey = sprintf(
                'clinics/%s/patients/%s/consents/%s-signature.png',
                $clinic->id,
                $patient->id,
                $consent->id,
            );

            $signatureFile = PatientFile::query()->create([
                'clinic_id' => $clinic->id,
                'patient_id' => $patient->id,
                'uploaded_by_user_id' => $user->id,
                'category' => PatientFile::CATEGORY_CONSENT_SIGNATURE,
                'original_filename' => sprintf('consent-signature-%s.png', $consent->id),
                'storage_key' => $sigStorageKey,
                'mime_type' => 'image/png',
                'size_bytes' => strlen($signatureBytes),
                'sha256_hash' => hash('sha256', $signatureBytes),
                'notes' => sprintf('Patient e-signature for %s consent.', $consentType),
            ]);

            $consent->signature_file_id = $signatureFile->id;
            $consent->save();

            // Defer S3/MinIO signature upload until after the PostgreSQL transaction commits
            DB::afterCommit(static function () use ($sigStorageKey, $signatureBytes): void {
                Storage::disk('s3')->put($sigStorageKey, $signatureBytes, [
                    'visibility' => 'private',
                    'ContentType' => 'image/png',
                ]);
            });
        }

        $sealedPdfFile = $this->sealedConsentPdfService->generateAndStore(
            clinic: $clinic,
            patient: $patient,
            consent: $consent,
            uploadedByUserId: $user->id,
        );

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient_consent.recorded_chairside',
            'auditable_type' => PatientConsent::class,
            'auditable_id' => $consent->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'consent_version' => $consent->consent_version,
                'consent_type' => $consent->consent_type,
                'procedure_title' => $consent->procedure_title,
                'signature_file_id' => $signatureFile?->id,
                'sealed_pdf_file_id' => $sealedPdfFile->id,
                'sealed_pdf_sha256' => $sealedPdfFile->sha256_hash,
                'updated_patient_fields' => $updatedPatientFields,
            ],
            'ip_address' => $request->ip(),
        ]);

        $consent->setRelation('patient', $patient);
        $consent->setRelation('sealedPdfFile', $sealedPdfFile);
        $consent->setRelation('signatureFile', $signatureFile);

        $clinic->forgetOverviewCache();

        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);

        return response()->json([
            'message' => 'RA 10173 digital consent recorded and sealed PDF generated.',
            'consent' => $this->serializeConsent($consent, $expiresAt),
        ], Response::HTTP_CREATED);
    }

    private function hasStaffRole(User $user): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->where('is_active', true)
            ->exists();
    }

    private function mintSignedUrl(?PatientFile $file, Carbon $expiresAt): ?string
    {
        if ($file === null || trim((string) $file->storage_key) === '') {
            return null;
        }

        try {
            return Storage::disk('s3')->temporaryUrl($file->storage_key, $expiresAt);
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeConsent(PatientConsent $consent, Carbon $expiresAt, bool $includeSignedUrls = true): array
    {
        $file = $consent->relationLoaded('sealedPdfFile') ? $consent->sealedPdfFile : null;
        $signedUrl = $includeSignedUrls ? $this->mintSignedUrl($file, $expiresAt) : null;

        $sigFile = $consent->relationLoaded('signatureFile') ? $consent->signatureFile : null;
        $sigSignedUrl = $includeSignedUrls ? $this->mintSignedUrl($sigFile, $expiresAt) : null;

        return [
            'id' => $consent->id,
            'clinic_id' => $consent->clinic_id,
            'patient_id' => $consent->patient_id,
            'consent_version' => $consent->consent_version,
            'consent_type' => $consent->consent_type ?? PatientConsent::TYPE_RA10173_PRIVACY,
            'procedure_title' => $consent->procedure_title,
            'consented_at' => $consent->consented_at?->toIso8601String(),
            'ip_address' => $consent->ip_address,
            'user_agent' => $consent->user_agent,
            'sealed_pdf_file_id' => $consent->sealed_pdf_file_id,
            'sealed_pdf_url' => $signedUrl,
            'sealed_pdf_expires_at' => $signedUrl !== null ? $expiresAt->toIso8601String() : null,
            'sealed_pdf_sha256' => $file?->sha256_hash,
            'signature_file_id' => $consent->signature_file_id,
            'signature_url' => $sigSignedUrl,
            'created_at' => $consent->created_at?->toIso8601String(),
            'patient' => $consent->relationLoaded('patient') && $consent->patient !== null
                ? [
                    'id' => $consent->patient->id,
                    'first_name' => $consent->patient->first_name,
                    'last_name' => $consent->patient->last_name,
                    'phone' => $consent->patient->phone,
                    'email' => $consent->patient->email,
                    'life_threatening_allergies' => array_values($consent->patient->life_threatening_allergies ?? []),
                ]
                : null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeMissingPatient(Patient $patient): array
    {
        return [
            'id' => $patient->id,
            'first_name' => $patient->first_name,
            'last_name' => $patient->last_name,
            'phone' => $patient->phone,
            'email' => $patient->email,
            'birthdate' => $patient->birthdate?->format('Y-m-d'),
            'sex' => $patient->sex,
            'guardian_name' => $patient->guardian_name,
            'life_threatening_allergies' => array_values($patient->life_threatening_allergies ?? []),
            'is_walk_in' => $patient->user_id === null,
            'created_at' => $patient->created_at?->toIso8601String(),
        ];
    }
}
