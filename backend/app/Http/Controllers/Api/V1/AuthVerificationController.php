<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Contracts\SmsTransportInterface;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\ResetPasswordRequest;
use App\Http\Requests\Api\V1\SendPasswordResetCodeRequest;
use App\Http\Requests\Api\V1\SendPatientOtpRequest;
use App\Models\AuditLog;
use App\Models\AuthVerificationCode;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\User;
use App\Support\PhoneNormalizer;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class AuthVerificationController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly SmsTransportInterface $smsTransport,
    ) {}

    /**
     * POST /api/v1/auth/patient/otp/send
     *
     * Sends a 6-digit SMS OTP for patient registration (5-min TTL, 45s resend cooldown).
     */
    public function sendPatientOtp(SendPatientOtpRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        abort_if($clinic === null, Response::HTTP_NOT_FOUND, 'Clinic not found.');

        $phone = (string) $request->validated('phone');

        $recentCode = AuthVerificationCode::query()
            ->where('purpose', AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP)
            ->where('identifier', $phone)
            ->whereNull('consumed_at')
            ->orderByDesc('created_at')
            ->first();

        if ($recentCode !== null && $recentCode->created_at !== null) {
            $elapsed = (int) $recentCode->created_at->diffInSeconds(now());
            if ($elapsed < AuthVerificationCode::RESEND_COOLDOWN_SECONDS) {
                $retryAfter = max(1, AuthVerificationCode::RESEND_COOLDOWN_SECONDS - $elapsed);

                return response()->json([
                    'message' => "Please wait {$retryAfter} seconds before requesting a new verification code.",
                    'resend_after_seconds' => $retryAfter,
                    'retry_after_seconds' => $retryAfter,
                ], Response::HTTP_TOO_MANY_REQUESTS);
            }
        }

        // Invalidate any prior unconsumed OTPs for this phone in this clinic
        AuthVerificationCode::query()
            ->where('purpose', AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP)
            ->where('identifier', $phone)
            ->whereNull('consumed_at')
            ->update(['consumed_at' => now()]);

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

        $verification = AuthVerificationCode::query()->create([
            'clinic_id' => $clinic->id,
            'purpose' => AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP,
            'identifier' => $phone,
            'code_hash' => Hash::make($code),
            'expires_at' => now()->addMinutes(AuthVerificationCode::OTP_TTL_MINUTES),
            'attempts' => 0,
        ]);

        try {
            $this->smsTransport->send(
                toPhone: $phone,
                message: "{$clinic->name}: Your NgitiTap verification code is {$code}. Valid for 5 minutes.",
                context: [
                    'clinic_id' => $clinic->id,
                    'purpose' => AuthVerificationCode::PURPOSE_PATIENT_SIGNUP_OTP,
                    'verification_id' => $verification->id,
                ],
            );
        } catch (\Throwable) {
            // SMS delivery failure is logged by transport; keep response safe
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => null,
            'action' => 'auth.patient_otp_sent',
            'auditable_type' => AuthVerificationCode::class,
            'auditable_id' => $verification->id,
            'metadata_json' => [
                'masked_phone' => self::maskPhone($phone),
                'expires_at' => $verification->expires_at?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        $payload = [
            'message' => 'A 6-digit verification code has been sent via SMS.',
            'masked_phone' => self::maskPhone($phone),
            'resend_after_seconds' => AuthVerificationCode::RESEND_COOLDOWN_SECONDS,
            'expires_in_seconds' => AuthVerificationCode::OTP_TTL_MINUTES * 60,
        ];

        if (app()->environment(['local', 'testing'])) {
            $payload['dev_otp_code'] = $code;
        }

        return response()->json($payload);
    }

    /**
     * POST /api/v1/auth/password/send-code
     *
     * Non-enumerating 200 endpoint for requesting a 6-digit password reset code
     * via email, PH mobile number, or patient UUID.
     */
    public function sendPasswordResetCode(SendPasswordResetCodeRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        abort_if($clinic === null, Response::HTTP_NOT_FOUND, 'Clinic not found.');

        $identifier = (string) $request->validated('identifier');
        $user = $this->resolveUserByIdentifier($identifier);

        $payload = [
            'message' => 'If an account matches that identifier, a 6-digit verification code has been sent.',
            'resend_after_seconds' => AuthVerificationCode::RESEND_COOLDOWN_SECONDS,
            'expires_in_seconds' => AuthVerificationCode::PASSWORD_RESET_TTL_MINUTES * 60,
        ];

        if ($user === null) {
            return response()->json($payload);
        }

        $canonicalIdentifier = $this->canonicalUserIdentifier($user);

        AuthVerificationCode::query()
            ->where('purpose', AuthVerificationCode::PURPOSE_PASSWORD_RESET)
            ->where('identifier', $canonicalIdentifier)
            ->whereNull('consumed_at')
            ->update(['consumed_at' => now()]);

        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

        $verification = AuthVerificationCode::query()->create([
            'clinic_id' => $clinic->id,
            'purpose' => AuthVerificationCode::PURPOSE_PASSWORD_RESET,
            'identifier' => $canonicalIdentifier,
            'code_hash' => Hash::make($code),
            'expires_at' => now()->addMinutes(AuthVerificationCode::PASSWORD_RESET_TTL_MINUTES),
            'attempts' => 0,
        ]);

        $normalizedPhone = PhoneNormalizer::normalizePh($user->phone);
        if ($normalizedPhone !== null) {
            try {
                $this->smsTransport->send(
                    toPhone: $normalizedPhone,
                    message: "{$clinic->name}: Your NgitiTap password reset code is {$code}. Valid for 10 minutes.",
                    context: [
                        'clinic_id' => $clinic->id,
                        'purpose' => AuthVerificationCode::PURPOSE_PASSWORD_RESET,
                        'verification_id' => $verification->id,
                    ],
                );
            } catch (\Throwable) {
                // Keep non-enumerating response resilient
            }
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'auth.password_reset_code_sent',
            'auditable_type' => User::class,
            'auditable_id' => $user->id,
            'metadata_json' => [
                'verification_id' => $verification->id,
                'expires_at' => $verification->expires_at?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        if (app()->environment(['local', 'testing'])) {
            $payload['dev_reset_code'] = $code;
        }

        return response()->json($payload);
    }

    /**
     * POST /api/v1/auth/password/reset
     *
     * Verifies the 6-digit code, updates password, revokes all prior Sanctum tokens,
     * issues a fresh Sanctum token, and writes an append-only audit log.
     */
    public function resetPassword(ResetPasswordRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        abort_if($clinic === null, Response::HTTP_NOT_FOUND, 'Clinic not found.');

        $data = $request->validated();
        $user = $this->resolveUserByIdentifier((string) $data['identifier']);

        if ($user === null) {
            return $this->invalidResetCodeResponse();
        }

        $verification = AuthVerificationCode::query()
            ->where('purpose', AuthVerificationCode::PURPOSE_PASSWORD_RESET)
            ->where('identifier', $this->canonicalUserIdentifier($user))
            ->whereNull('consumed_at')
            ->orderByDesc('created_at')
            ->first();

        if (
            $verification === null
            || $verification->expires_at === null
            || $verification->expires_at->isPast()
            || $verification->attempts >= AuthVerificationCode::MAX_ATTEMPTS
        ) {
            return $this->invalidResetCodeResponse();
        }

        if (! Hash::check((string) $data['code'], $verification->code_hash)) {
            $verification->attempts++;
            $verification->save();

            return $this->invalidResetCodeResponse();
        }

        $verification->consumed_at = now();
        $verification->save();

        $user->password = Hash::make((string) $data['password']);
        $user->save();

        // Revoke all existing Sanctum tokens so compromised sessions are immediately terminated
        $revokedCount = $user->tokens()->delete();

        $token = $user->createToken((string) ($data['device_name'] ?? 'web-pwa'))->plainTextToken;

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'auth.password_reset_completed',
            'auditable_type' => User::class,
            'auditable_id' => $user->id,
            'metadata_json' => [
                'verification_id' => $verification->id,
                'revoked_tokens_count' => $revokedCount,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Password updated successfully.',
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
            'memberships' => $user->activeClinicMemberships(),
        ]);
    }

    private function resolveUserByIdentifier(string $rawIdentifier): ?User
    {
        $identifier = trim($rawIdentifier);
        if ($identifier === '') {
            return null;
        }

        // 1. Email address lookup (must have active membership in active clinic)
        if (str_contains($identifier, '@')) {
            $user = User::query()
                ->whereRaw('LOWER(email) = ?', [strtolower($identifier)])
                ->first();

            if ($user !== null && $this->hasActiveClinicMembership($user->id)) {
                return $user;
            }

            return null;
        }

        // 2. Philippine mobile number lookup (User.phone or Patient.phone linked to User)
        $normalizedPhone = PhoneNormalizer::normalizePh($identifier);
        if ($normalizedPhone !== null) {
            $memberUserIds = ClinicMembership::query()
                ->where('is_active', true)
                ->pluck('user_id');

            $user = User::query()
                ->whereIn('id', $memberUserIds)
                ->where('phone', $normalizedPhone)
                ->first();

            if ($user !== null) {
                return $user;
            }

            $patient = Patient::query()
                ->where('phone', $normalizedPhone)
                ->whereNotNull('user_id')
                ->first();

            if ($patient !== null && $patient->user_id !== null && $this->hasActiveClinicMembership($patient->user_id)) {
                return User::query()->find($patient->user_id);
            }

            return null;
        }

        // 3. Patient UUID lookup (scoped to active clinic via RLS)
        if (Str::isUuid($identifier)) {
            $patient = Patient::query()
                ->where('id', $identifier)
                ->whereNotNull('user_id')
                ->first();

            if ($patient !== null && $patient->user_id !== null && $this->hasActiveClinicMembership($patient->user_id)) {
                return User::query()->find($patient->user_id);
            }
        }

        return null;
    }

    private function hasActiveClinicMembership(string $userId): bool
    {
        return ClinicMembership::query()
            ->where('user_id', $userId)
            ->where('is_active', true)
            ->exists();
    }

    private function canonicalUserIdentifier(User $user): string
    {
        return 'user:'.$user->id;
    }

    private function invalidResetCodeResponse(): JsonResponse
    {
        return response()->json([
            'message' => 'Invalid or expired verification code.',
            'errors' => [
                'code' => ['Invalid or expired verification code.'],
            ],
        ], Response::HTTP_UNPROCESSABLE_ENTITY);
    }

    public static function maskPhone(string $e164Phone): string
    {
        if (preg_match('/^\+63(\d{3})(\d{3})(\d{4})$/', $e164Phone, $matches) === 1) {
            return '+63 '.$matches[1].' ••• '.$matches[3];
        }

        return substr($e164Phone, 0, 4).'••••'.substr($e164Phone, -2);
    }
}
