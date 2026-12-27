<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\RegisterPatientRequest;
use App\Models\AuditLog;
use App\Models\AuthVerificationCode;
use App\Models\ClinicMembership;
use App\Models\Patient;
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

        $capEnforced = $clinic->plan_tier === 'free_capped'
            || ($clinic->plan_tier === 'reverse_trial' && $clinic->trial_ends_at !== null && $clinic->trial_ends_at->isPast());

        if ($capEnforced && Patient::query()->count() >= $clinic->patient_cap) {
            return response()->json([
                'message' => 'This clinic has reached its active patient registration limit. Please contact the clinic front desk.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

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
            'action' => 'patient.registered',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'consent_id' => $consent->id,
                'consent_version' => $consent->consent_version,
                'sealed_pdf_file_id' => $sealedPdfFile->id,
                'sealed_pdf_sha256' => $sealedPdfFile->sha256_hash,
                'has_life_threatening_allergies' => count($patient->life_threatening_allergies ?? []) > 0,
                'otp_verified' => $otpVerified,
            ],
            'ip_address' => $request->ip(),
        ]);

        $token = $user->createToken('patient-web')->plainTextToken;

        return response()->json([
            'message' => 'Patient account created successfully.',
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
