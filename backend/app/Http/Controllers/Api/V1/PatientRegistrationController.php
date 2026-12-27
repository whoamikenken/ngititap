<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\RegisterPatientRequest;
use App\Models\AuditLog;
use App\Models\AuthVerificationCode;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\PatientClaimToken;
use App\Models\PatientConsent;
use App\Models\User;
use App\Services\SealedConsentPdfService;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Hash;
use Symfony\Component\HttpFoundation\Response;

class PatientRegistrationController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly SealedConsentPdfService $sealedConsentPdfService,
    ) {}

    /**
     * POST /api/v1/clinics/{slug}/patients/register
     *
     * Runs inside SetTenantContext's PostgreSQL transaction with app.current_clinic_id set.
     * Creates/links user + clinic_membership (patient) + patient + RA 10173 consent + audit_log.
     */
    public function store(RegisterPatientRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        abort_if($clinic === null, Response::HTTP_NOT_FOUND, 'Clinic not found.');

        $data = $request->validated();

        $otpVerified = false;
        if (isset($data['otp_code']) && is_string($data['otp_code']) && $data['otp_code'] !== '') {
            $otpRecord = AuthVerificationCode::query()
                ->where('purpose', AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP)
                ->where('identifier', $data['phone'])
                ->whereNull('consumed_at')
                ->orderByDesc('created_at')
                ->first();

            if (
                $otpRecord === null
                || $otpRecord->expires_at === null
                || $otpRecord->expires_at->isPast()
                || $otpRecord->attempts >= AuthVerificationCode::MAX_ATTEMPTS
            ) {
                return response()->json([
                    'message' => 'Verification code is invalid or has expired. Please request a new OTP.',
                    'errors' => [
                        'otp_code' => ['Verification code is invalid or has expired.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            if (! Hash::check($data['otp_code'], $otpRecord->code_hash)) {
                $otpRecord->attempts++;
                $otpRecord->save();

                return response()->json([
                    'message' => 'The 6-digit verification code is incorrect.',
                    'errors' => [
                        'otp_code' => ['The 6-digit verification code is incorrect.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $otpRecord->consumed_at = now();
            $otpRecord->save();
            $otpVerified = true;
        }

        // Resolve optional walk-in chart claim (explicit claim_token OR OTP-verified phone + birthdate match)
        $claimTokenRecord = null;
        $claimedPatient = null;
        $claimMethod = null;

        if (isset($data['claim_token']) && is_string($data['claim_token']) && trim($data['claim_token']) !== '') {
            $claimTokenRecord = PatientClaimToken::query()
                ->where('token_hash', PatientClaimToken::hashToken($data['claim_token']))
                ->lockForUpdate()
                ->first();

            if ($claimTokenRecord === null || ! $claimTokenRecord->isUsable()) {
                return response()->json([
                    'message' => 'This portal invite link is invalid or has expired. Please ask the clinic front desk for a new invite.',
                    'errors' => [
                        'claim_token' => ['This portal invite link is invalid or has expired.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $claimedPatient = Patient::query()
                ->lockForUpdate()
                ->find($claimTokenRecord->patient_id);

            if ($claimedPatient === null || $claimedPatient->user_id !== null) {
                return response()->json([
                    'message' => 'This patient chart has already been claimed or is no longer available.',
                    'errors' => [
                        'claim_token' => ['This patient chart is no longer eligible to be claimed.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $claimMethod = 'token';
        } elseif ($otpVerified) {
            $claimedPatient = Patient::query()
                ->whereNull('user_id')
                ->where('phone', $data['phone'])
                ->whereDate('birthdate', $data['birthdate'])
                ->orderBy('created_at')
                ->lockForUpdate()
                ->first();

            if ($claimedPatient !== null) {
                $claimMethod = 'otp_phone_birthdate';
            }
        }

        // Only enforce active patient cap when creating a brand-new patient chart
        if ($claimedPatient === null) {
            $capEnforced = $clinic->plan_tier === 'free_capped'
                || ($clinic->plan_tier === 'reverse_trial' && $clinic->trial_ends_at !== null && $clinic->trial_ends_at->isPast());

            if ($capEnforced && Patient::query()->count() >= $clinic->patient_cap) {
                return response()->json([
                    'message' => 'This clinic has reached its active patient registration limit. Please contact the clinic front desk.',
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $user = User::query()->where('email', $data['email'])->first();

        if ($user !== null) {
            if (! Hash::check($data['password'], $user->password)) {
                return response()->json([
                    'message' => 'An account with this email already exists. Please use your existing password or sign in.',
                    'errors' => [
                        'email' => ['An account with this email already exists.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }

            $alreadyMember = ClinicMembership::query()
                ->where('user_id', $user->id)
                ->exists();

            if ($alreadyMember) {
                return response()->json([
                    'message' => 'You are already registered at this clinic. Please sign in instead.',
                    'errors' => [
                        'email' => ['This account is already registered at this clinic.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        } else {
            $user = User::query()->create([
                'name' => trim($data['first_name'].' '.$data['last_name']),
                'email' => $data['email'],
                'phone' => $data['phone'],
                'password' => Hash::make($data['password']),
            ]);
        }

        $membership = ClinicMembership::query()->create([
            'clinic_id' => $clinic->id,
            'user_id' => $user->id,
            'role' => ClinicMembership::ROLE_PATIENT,
            'is_active' => true,
        ]);

        $isClaimed = $claimedPatient !== null;

        if ($claimedPatient !== null) {
            // Link walk-in chart to newly registered user while preserving clinic clinical data & allergies
            $mergedAllergies = array_values(array_unique(array_merge(
                $claimedPatient->life_threatening_allergies ?? [],
                array_values($data['life_threatening_allergies'] ?? []),
            )));

            $claimedPatient->user_id = $user->id;
            $claimedPatient->phone = $claimedPatient->phone ?: $data['phone'];
            $claimedPatient->email = $claimedPatient->email ?: $data['email'];
            $claimedPatient->guardian_name = $claimedPatient->guardian_name ?: ($data['guardian_name'] ?? null);
            $claimedPatient->life_threatening_allergies = $mergedAllergies;
            $claimedPatient->save();

            if ($claimTokenRecord !== null) {
                $claimTokenRecord->consumed_at = now();
                $claimTokenRecord->save();
            }

            $patient = $claimedPatient;
        } else {
            $patient = Patient::query()->create([
                'clinic_id' => $clinic->id,
                'user_id' => $user->id,
                'first_name' => $data['first_name'],
                'last_name' => $data['last_name'],
                'birthdate' => $data['birthdate'],
                'sex' => $data['sex'],
                'phone' => $data['phone'],
                'email' => $data['email'],
                'guardian_name' => $data['guardian_name'] ?? null,
                'life_threatening_allergies' => array_values($data['life_threatening_allergies'] ?? []),
                'medical_history_json' => $data['medical_history_json'] ?? [],
            ]);
        }

        // Mandatory RA 10173 privacy consent + sealed PDF in BOTH new-signup and chart-claiming flows
        $consent = PatientConsent::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'consent_version' => $data['consent_version'] ?? 'ra10173-v1.0',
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
            'action' => $isClaimed ? 'patient.chart_claimed' : 'patient.registered',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => array_filter([
                'consent_id' => $consent->id,
                'consent_version' => $consent->consent_version,
                'sealed_pdf_file_id' => $sealedPdfFile->id,
                'sealed_pdf_sha256' => $sealedPdfFile->sha256_hash,
                'has_life_threatening_allergies' => count($patient->life_threatening_allergies ?? []) > 0,
                'otp_verified' => $otpVerified,
                'claim_method' => $claimMethod,
                'claim_token_id' => $claimTokenRecord?->id,
            ], static fn (mixed $v): bool => $v !== null),
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        $token = $user->createToken('patient-web')->plainTextToken;

        return response()->json([
            'message' => $isClaimed
                ? 'Existing clinic chart claimed and linked to your patient portal account.'
                : 'Patient account created successfully.',
            'chart_claimed' => $isClaimed,
            'token' => $token,
            'user' => [
                'id' => $user->id,
                'name' => $user->name,
                'email' => $user->email,
                'phone' => $user->phone,
            ],
            'clinic' => [
                'id' => $clinic->id,
                'slug' => $clinic->slug,
                'name' => $clinic->name,
            ],
            'membership' => [
                'id' => $membership->id,
                'role' => $membership->role,
                'is_active' => $membership->is_active,
            ],
            'patient' => [
                'id' => $patient->id,
                'first_name' => $patient->first_name,
                'last_name' => $patient->last_name,
                'phone' => $patient->phone,
                'life_threatening_allergies' => $patient->life_threatening_allergies,
            ],
            'consent' => [
                'id' => $consent->id,
                'consent_version' => $consent->consent_version,
                'consented_at' => $consent->consented_at?->toIso8601String(),
                'sealed_pdf_file_id' => $sealedPdfFile->id,
            ],
        ], Response::HTTP_CREATED);
    }
}
