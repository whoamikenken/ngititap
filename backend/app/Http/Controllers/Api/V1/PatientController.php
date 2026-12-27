<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StorePatientRequest;
use App\Http\Requests\Api\V1\UpdatePatientRequest;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\PatientClaimToken;
use App\Models\User;
use App\Support\PaginationHelper;
use App\Support\PhoneNormalizer;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class PatientController extends Controller
{
    private const STAFF_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    private const ARCHIVE_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/patients
     * Staff-only searchable patient directory with active/archived filter & plan cap metadata.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view the patient directory.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = Patient::query()->with('consents');

        $archived = (string) $request->query('archived', 'exclude');
        if ($archived === 'only') {
            $query->onlyTrashed();
        } elseif ($archived === 'with') {
            $query->withTrashed();
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $cleanChartToken = ltrim($search, '#');
            if (Str::isUuid($cleanChartToken)) {
                // Short-circuit exact UUID searches via primary key index instead of CAST(id AS TEXT) ILIKE
                $query->where('id', $cleanChartToken);
            } else {
                $like = '%'.$search.'%';
                $query->where(function ($q) use ($like): void {
                    $q->where('first_name', 'ilike', $like)
                        ->orWhere('last_name', 'ilike', $like)
                        ->orWhereRaw("(first_name || ' ' || last_name) ILIKE ?", [$like])
                        ->orWhere('phone', 'ilike', $like)
                        ->orWhere('email', 'ilike', $like);
                });
            }
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $patients = collect($paginator->items());
        $activeCount = Patient::query()->count();

        return response()->json([
            'data' => $patients->map(fn (Patient $patient): array => $this->serializePatient($patient))->values(),
            'meta' => [
                'active_count' => $activeCount,
                'patient_cap' => $clinic->patient_cap,
                'plan_tier' => $clinic->plan_tier,
                'cap_enforced' => $this->isCapEnforced($clinic),
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * POST /api/v1/patients
     * Staff-only walk-in patient creation (user_id = null). Enforces patient_cap on capped tiers.
     */
    public function store(StorePatientRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may create walk-in patient records.',
            ], Response::HTTP_FORBIDDEN);
        }

        if ($this->isCapEnforced($clinic) && Patient::query()->count() >= $clinic->patient_cap) {
            return response()->json([
                'message' => "Patient cap of {$clinic->patient_cap} active patients reached for your current plan. Upgrade your clinic plan to add more patients.",
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $request->validated();

        $patient = Patient::query()->create([
            'clinic_id' => $clinic->id,
            'user_id' => null,
            'first_name' => $data['first_name'],
            'last_name' => $data['last_name'],
            'birthdate' => $data['birthdate'],
            'sex' => $data['sex'],
            'phone' => $data['phone'],
            'email' => $data['email'] ?? null,
            'guardian_name' => $data['guardian_name'] ?? null,
            'life_threatening_allergies' => array_values($data['life_threatening_allergies'] ?? []),
            'medical_history_json' => $data['medical_history_json'] ?? [],
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient.created_walkin',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'has_life_threatening_allergies' => count($patient->life_threatening_allergies ?? []) > 0,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Walk-in patient created successfully.',
            'patient' => $this->serializePatient($patient->load('consents')),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/patients/{patientId}
     * Staff-only single patient chart view (including soft-deleted records for RA 9484 retention).
     */
    public function show(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may access patient charts.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::withTrashed()->with('consents')->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'patient' => $this->serializePatient($patient),
        ]);
    }

    /**
     * GET /api/v1/patients/duplicates
     * Staff-only soft duplicate pre-check by normalized PH phone or (first_name, last_name, birthdate).
     */
    public function duplicates(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may check for duplicate patient charts.',
            ], Response::HTTP_FORBIDDEN);
        }

        $rawPhone = trim((string) $request->query('phone', ''));
        $normalizedPhone = $rawPhone !== '' ? (PhoneNormalizer::normalizePh($rawPhone) ?? $rawPhone) : null;
        $firstName = trim((string) $request->query('first_name', ''));
        $lastName = trim((string) $request->query('last_name', ''));
        $birthdate = trim((string) $request->query('birthdate', ''));
        $excludePatientId = trim((string) $request->query('exclude_patient_id', ''));

        $hasNameAndBirthdate = $firstName !== ''
            && $lastName !== ''
            && preg_match('/^\d{4}-\d{2}-\d{2}$/', $birthdate) === 1;

        if ($normalizedPhone === null && ! $hasNameAndBirthdate) {
            return response()->json(['data' => []]);
        }

        $query = Patient::query();

        if ($excludePatientId !== '' && Str::isUuid($excludePatientId)) {
            $query->where('id', '!=', $excludePatientId);
        }

        $query->where(function ($q) use ($normalizedPhone, $hasNameAndBirthdate, $firstName, $lastName, $birthdate): void {
            if ($normalizedPhone !== null) {
                $q->where('phone', $normalizedPhone);
            }

            if ($hasNameAndBirthdate) {
                $method = $normalizedPhone !== null ? 'orWhere' : 'where';
                $q->{$method}(function ($sub) use ($firstName, $lastName, $birthdate): void {
                    $sub->whereRaw('LOWER(first_name) = ?', [strtolower($firstName)])
                        ->whereRaw('LOWER(last_name) = ?', [strtolower($lastName)])
                        ->whereDate('birthdate', $birthdate);
                });
            }
        });

        $matches = $query->orderByDesc('created_at')->limit(10)->get();

        $serialized = $matches->map(function (Patient $patient) use ($normalizedPhone, $hasNameAndBirthdate, $firstName, $lastName, $birthdate): array {
            $reasons = [];
            if ($normalizedPhone !== null && $patient->phone === $normalizedPhone) {
                $reasons[] = 'phone';
            }
            if (
                $hasNameAndBirthdate
                && strtolower($patient->first_name) === strtolower($firstName)
                && strtolower($patient->last_name) === strtolower($lastName)
                && $patient->birthdate?->format('Y-m-d') === $birthdate
            ) {
                $reasons[] = 'name_and_birthdate';
            }

            return [
                'id' => $patient->id,
                'first_name' => $patient->first_name,
                'last_name' => $patient->last_name,
                'birthdate' => $patient->birthdate?->format('Y-m-d'),
                'phone' => $patient->phone,
                'email' => $patient->email,
                'is_walk_in' => $patient->user_id === null,
                'match_reasons' => $reasons,
            ];
        })->values();

        return response()->json([
            'data' => $serialized,
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/portal-invite
     * Staff-only generation of a 7-day single-use claim token & invite URL for a walk-in patient.
     */
    public function portalInvite(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may generate patient portal invites.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($patient->user_id !== null) {
            return response()->json([
                'message' => 'This patient chart is already linked to a patient portal account.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $plainToken = bin2hex(random_bytes(24));
        $expiresAt = now()->addDays(PatientClaimToken::TTL_DAYS);

        $claimToken = PatientClaimToken::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'token_hash' => PatientClaimToken::hashToken($plainToken),
            'expires_at' => $expiresAt,
            'created_by_user_id' => $user->id,
        ]);

        $frontendBaseUrl = rtrim((string) env('FRONTEND_URL', 'http://localhost:5173'), '/');
        $inviteUrl = sprintf(
            '%s/patient/signup?clinic=%s&claim=%s',
            $frontendBaseUrl,
            rawurlencode($clinic->slug),
            rawurlencode($plainToken),
        );

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient.portal_invite_created',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'claim_token_id' => $claimToken->id,
                'expires_at' => $expiresAt->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Portal invite generated. Share this single-use link with the patient.',
            'invite' => [
                'id' => $claimToken->id,
                'patient_id' => $patient->id,
                'claim_token' => $plainToken,
                'invite_url' => $inviteUrl,
                'expires_at' => $expiresAt->toIso8601String(),
            ],
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/patients/{patientId}
     * Staff-only update of patient demographics, allergies, and medical history.
     */
    public function update(UpdatePatientRequest $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may update patient records.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $validated = $request->validated();
        if (array_key_exists('life_threatening_allergies', $validated)) {
            $validated['life_threatening_allergies'] = array_values($validated['life_threatening_allergies']);
        }

        $patient->fill($validated);
        $patient->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient.updated',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Patient record updated.',
            'patient' => $this->serializePatient($patient->load('consents')),
        ]);
    }

    /**
     * DELETE /api/v1/patients/{patientId}
     * Owner & Associate Dentist only. Performs RA 9484 soft-delete tombstone (NEVER hard-delete).
     */
    public function destroy(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::ARCHIVE_ROLES)) {
            return response()->json([
                'message' => 'Only clinic owners and associate dentists may archive patient charts.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::query()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $patient->delete(); // SoftDeletes tombstone

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient.archived',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => ['retention_policy' => 'RA_9484_10_YEAR_SOFT_DELETE'],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Patient chart archived (retained under RA 9484 10-year retention policy).',
        ]);
    }

    /**
     * POST /api/v1/patients/{patientId}/restore
     * Owner & Associate Dentist only. Restores a soft-deleted patient chart.
     */
    public function restore(Request $request, string $patientId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::ARCHIVE_ROLES)) {
            return response()->json([
                'message' => 'Only clinic owners and associate dentists may restore archived patient charts.',
            ], Response::HTTP_FORBIDDEN);
        }

        $patient = Patient::onlyTrashed()->find($patientId);
        if ($patient === null) {
            return response()->json(['message' => 'Archived patient not found.'], Response::HTTP_NOT_FOUND);
        }

        $patient->restore();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient.restored',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Patient chart restored.',
            'patient' => $this->serializePatient($patient->load('consents')),
        ]);
    }

    /**
     * GET /api/v1/patient/me
     * Patient portal self-view: returns only the authenticated user's own patient chart in this clinic.
     */
    public function me(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = Patient::query()
            ->with('consents')
            ->where('user_id', $user->id)
            ->first();

        if ($patient === null) {
            return response()->json([
                'message' => 'No patient chart found for your account in this clinic.',
            ], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'patient' => $this->serializePatient($patient),
        ]);
    }

    /**
     * @param  list<string>  $roles
     */
    private function hasRole(User $user, array $roles): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', $roles)
            ->where('is_active', true)
            ->exists();
    }

    private function isCapEnforced(Clinic $clinic): bool
    {
        if ($clinic->plan_tier === 'free_capped') {
            return true;
        }

        return $clinic->plan_tier === 'reverse_trial'
            && $clinic->trial_ends_at !== null
            && $clinic->trial_ends_at->isPast();
    }

    /**
     * @return array<string, mixed>
     */
    private function serializePatient(Patient $patient): array
    {
        return [
            'id' => $patient->id,
            'clinic_id' => $patient->clinic_id,
            'user_id' => $patient->user_id,
            'first_name' => $patient->first_name,
            'last_name' => $patient->last_name,
            'birthdate' => $patient->birthdate?->format('Y-m-d'),
            'sex' => $patient->sex,
            'phone' => $patient->phone,
            'email' => $patient->email,
            'guardian_name' => $patient->guardian_name,
            'life_threatening_allergies' => array_values($patient->life_threatening_allergies ?? []),
            'medical_history_json' => $patient->medical_history_json ?? [],
            'is_walk_in' => $patient->user_id === null,
            'created_at' => $patient->created_at?->toIso8601String(),
            'updated_at' => $patient->updated_at?->toIso8601String(),
            'deleted_at' => $patient->deleted_at?->toIso8601String(),
            'consents' => $patient->relationLoaded('consents')
                ? $patient->consents->map(static fn ($c): array => [
                    'id' => $c->id,
                    'consent_version' => $c->consent_version,
                    'consented_at' => $c->consented_at?->toIso8601String(),
                    'sealed_pdf_file_id' => $c->sealed_pdf_file_id,
                ])->values()->all()
                : [],
        ];
    }
}
