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
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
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
        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);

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

        if (! $missingOnly) {
            $consentsQuery = PatientConsent::query()
                ->with([
                    'patient' => static fn ($q) => $q->withTrashed(),
                    'sealedPdfFile',
                ]);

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

            $consents = $consentsQuery
                ->orderByDesc('consented_at')
                ->orderByDesc('created_at')
                ->limit(200)
                ->get();

            $serializedConsents = $consents
                ->map(fn (PatientConsent $consent): array => $this->serializeConsent($consent, $expiresAt))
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
            ],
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

        $consent = PatientConsent::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'consent_version' => $consentVersion,
            'consented_at' => now(),
            'ip_address' => $request->ip(),
            'user_agent' => $request->userAgent(),
        ]);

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
                'sealed_pdf_file_id' => $sealedPdfFile->id,
                'sealed_pdf_sha256' => $sealedPdfFile->sha256_hash,
                'updated_patient_fields' => $updatedPatientFields,
            ],
            'ip_address' => $request->ip(),
        ]);

        $consent->setRelation('patient', $patient);
        $consent->setRelation('sealedPdfFile', $sealedPdfFile);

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
    private function serializeConsent(PatientConsent $consent, Carbon $expiresAt): array
    {
        $file = $consent->relationLoaded('sealedPdfFile') ? $consent->sealedPdfFile : null;
        $signedUrl = $this->mintSignedUrl($file, $expiresAt);

        return [
            'id' => $consent->id,
            'clinic_id' => $consent->clinic_id,
            'patient_id' => $consent->patient_id,
            'consent_version' => $consent->consent_version,
            'consented_at' => $consent->consented_at?->toIso8601String(),
            'ip_address' => $consent->ip_address,
            'user_agent' => $consent->user_agent,
            'sealed_pdf_file_id' => $consent->sealed_pdf_file_id,
            'sealed_pdf_url' => $signedUrl,
            'sealed_pdf_expires_at' => $signedUrl !== null ? $expiresAt->toIso8601String() : null,
            'sealed_pdf_sha256' => $file?->sha256_hash,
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
