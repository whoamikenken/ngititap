<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Events\AppointmentBookedOnline;
use App\Events\AppointmentStatusChanged;
use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StorePatientAppointmentRequest;
use App\Http\Requests\Api\V1\StorePatientSelfConsentRequest;
use App\Http\Requests\Api\V1\UpdatePatientSelfProfileRequest;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicBlockedTime;
use App\Models\ClinicMembership;
use App\Models\OdontogramEntry;
use App\Models\Patient;
use App\Models\PatientCarePacket;
use App\Models\PatientConsent;
use App\Models\PatientFile;
use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Services\SealedConsentPdfService;
use App\Support\ToothNotation;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\Response;

/**
 * Full Patient Self-Service Portal APIs (/api/v1/patient/me/*).
 *
 * SECURITY INVARIANTS:
 * 1. Every query is strictly scoped to the active clinic via PostgreSQL FORCE RLS
 *    AND to the authenticated user's own `patients` row (`where('user_id', $user->id)`).
 * 2. Every child record query explicitly enforces `where('patient_id', $patient->id)`.
 * 3. NEVER query, serialize, or expose private `clinical_notes` (SOAP notes).
 */
class PatientPortalController extends Controller
{
    private const PROVIDER_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
    ];

    public const DEFAULT_CONSENT_VERSION = 'ra10173-v1.0';

    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly SealedConsentPdfService $sealedConsentPdfService,
    ) {}

    /**
     * PATCH /api/v1/patient/me
     * Allows authenticated patient to update their own contact info, allergies, and medical history.
     */
    public function updateProfile(UpdatePatientSelfProfileRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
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
            'action' => 'patient.profile_updated_self',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'updated_fields' => array_keys($validated),
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'message' => 'Patient profile updated.',
            'patient' => $this->serializePatient($patient->load('consents')),
        ]);
    }

    /**
     * GET /api/v1/patient/me/appointments
     * Lists ONLY the authenticated patient's own upcoming & past appointments in the active clinic.
     */
    public function appointments(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $providerMemberships = ClinicMembership::query()
            ->with('user:id,name')
            ->whereIn('role', self::PROVIDER_ROLES)
            ->where('is_active', true)
            ->get()
            ->filter(static fn (ClinicMembership $membership): bool => $membership->user !== null);

        $providerByUserId = $providerMemberships->keyBy('user_id');

        $appointments = Appointment::query()
            ->with('dentist:id,name')
            ->where('patient_id', $patient->id)
            ->orderByDesc('scheduled_start')
            ->orderByDesc('created_at')
            ->get();

        $now = now();

        $upcomingStatuses = array_merge(
            Appointment::ACTIVE_CONFLICT_STATUSES,
            [Appointment::STATUS_PENDING_APPROVAL],
        );

        $upcoming = $appointments
            ->filter(static fn (Appointment $appointment): bool => in_array($appointment->status, $upcomingStatuses, true)
                && $appointment->scheduled_end !== null
                && $appointment->scheduled_end->gte($now))
            ->sortBy('scheduled_start')
            ->map(fn (Appointment $appointment): array => $this->serializeAppointment(
                $appointment,
                $appointment->dentist_user_id !== null ? $providerByUserId->get($appointment->dentist_user_id) : null,
            ))
            ->values();

        $past = $appointments
            ->filter(static fn (Appointment $appointment): bool => ! in_array($appointment->status, $upcomingStatuses, true)
                || $appointment->scheduled_end === null
                || $appointment->scheduled_end->lt($now))
            ->map(fn (Appointment $appointment): array => $this->serializeAppointment(
                $appointment,
                $appointment->dentist_user_id !== null ? $providerByUserId->get($appointment->dentist_user_id) : null,
            ))
            ->values();

        $allSerialized = $appointments
            ->map(fn (Appointment $appointment): array => $this->serializeAppointment(
                $appointment,
                $appointment->dentist_user_id !== null ? $providerByUserId->get($appointment->dentist_user_id) : null,
            ))
            ->values();

        $providers = $providerMemberships
            ->map(fn (ClinicMembership $membership): array => [
                'id' => $membership->user->id,
                'name' => $membership->user->name,
                'role' => $membership->role,
                'specialty' => $this->resolveProviderSpecialty($membership),
            ])
            ->sortBy('name')
            ->values()
            ->all();

        return response()->json([
            'data' => $allSerialized,
            'upcoming' => $upcoming,
            'past' => $past,
            'meta' => [
                'patient_id' => $patient->id,
                'total' => $allSerialized->count(),
                'upcoming_count' => $upcoming->count(),
                'past_count' => $past->count(),
                'providers' => $providers,
            ],
        ]);
    }

    /**
     * POST /api/v1/patient/me/appointments
     * Self-service visit booking for the authenticated patient with dentist overlap conflict validation.
     */
    public function storeAppointment(StorePatientAppointmentRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $data = $request->validated();
        $dentistUserId = $data['dentist_user_id'] ?? null;
        $providerMembership = null;

        if ($dentistUserId !== null) {
            $providerMembership = ClinicMembership::query()
                ->with('user:id,name')
                ->where('user_id', $dentistUserId)
                ->whereIn('role', self::PROVIDER_ROLES)
                ->where('is_active', true)
                ->first();

            if ($providerMembership === null) {
                return response()->json([
                    'message' => 'Selected dentist is not an active clinical provider in this clinic.',
                    'errors' => [
                        'dentist_user_id' => ['Selected dentist is not an active clinical provider in this clinic.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $start = Carbon::parse((string) $data['scheduled_start']);
        $end = Carbon::parse((string) $data['scheduled_end']);

        if ($dentistUserId !== null) {
            $dentistConflict = Appointment::query()
                ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
                ->where('dentist_user_id', $dentistUserId)
                ->where('scheduled_start', '<', $end)
                ->where('scheduled_end', '>', $start)
                ->exists();

            if ($dentistConflict) {
                return response()->json([
                    'message' => 'The selected dentist already has an overlapping appointment during this time slot.',
                    'errors' => [
                        'dentist_user_id' => ['The selected dentist is unavailable during the requested time slot.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $blockedConflict = ClinicBlockedTime::query()
            ->where('starts_at', '<', $end)
            ->where('ends_at', '>', $start)
            ->where(function ($q) use ($dentistUserId): void {
                $q->whereNull('dentist_user_id');
                if ($dentistUserId !== null) {
                    $q->orWhere('dentist_user_id', $dentistUserId);
                }
            })
            ->exists();

        if ($blockedConflict) {
            return response()->json([
                'message' => 'The selected time slot falls within a clinic blocked time.',
                'errors' => [
                    'scheduled_start' => ['The clinic or selected dentist is unavailable during this blocked time.'],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $requiresApproval = $clinic->requiresOnlineBookingApproval();
        $initialStatus = $requiresApproval
            ? Appointment::STATUS_PENDING_APPROVAL
            : Appointment::STATUS_SCHEDULED;

        $appointment = Appointment::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'dentist_user_id' => $dentistUserId,
            'chair_label' => null,
            'scheduled_start' => $start,
            'scheduled_end' => $end,
            'status' => $initialStatus,
            'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
            'notes' => $data['notes'] ?? null,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.booked_self',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'dentist_user_id' => $appointment->dentist_user_id,
                'status' => $appointment->status,
                'requires_approval' => $requiresApproval,
                'scheduled_start' => $appointment->scheduled_start?->toIso8601String(),
                'scheduled_end' => $appointment->scheduled_end?->toIso8601String(),
            ],
            'ip_address' => $request->ip(),
        ]);

        AppointmentBookedOnline::dispatch(
            $clinic->id,
            $appointment->id,
            $patient->id,
            $requiresApproval,
        );

        $appointment->load('dentist:id,name');
        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => $requiresApproval
                ? 'Appointment request submitted and pending clinic approval.'
                : 'Appointment booked successfully.',
            'appointment' => $this->serializeAppointment($appointment, $providerMembership),
        ], Response::HTTP_CREATED);
    }

    /**
     * POST /api/v1/patient/me/appointments/{appointmentId}/cancel
     * Allows patient to cancel ONLY their own scheduled appointment (404 for others, 422 if not scheduled).
     */
    public function cancelAppointment(Request $request, string $appointmentId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $appointment = Appointment::query()
            ->with('dentist:id,name')
            ->where('patient_id', $patient->id)
            ->find($appointmentId);

        if ($appointment === null) {
            return response()->json(['message' => 'Appointment not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! in_array($appointment->status, [Appointment::STATUS_SCHEDULED, Appointment::STATUS_PENDING_APPROVAL], true)) {
            return response()->json([
                'message' => "Only scheduled appointments can be cancelled online. Current status: '{$appointment->status}'.",
                'errors' => [
                    'status' => ["Cannot cancel an appointment with status '{$appointment->status}'."],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $previousStatus = $appointment->status;
        $appointment->status = Appointment::STATUS_CANCELLED;
        $appointment->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'appointment.cancelled_self',
            'auditable_type' => Appointment::class,
            'auditable_id' => $appointment->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'from_status' => $previousStatus,
                'to_status' => Appointment::STATUS_CANCELLED,
            ],
            'ip_address' => $request->ip(),
        ]);

        AppointmentStatusChanged::dispatch(
            $clinic->id,
            $appointment->id,
            $patient->id,
            $previousStatus,
            Appointment::STATUS_CANCELLED,
            $appointment->dentist_user_id,
        );

        $providerMembership = $appointment->dentist_user_id !== null
            ? ClinicMembership::query()
                ->where('user_id', $appointment->dentist_user_id)
                ->whereIn('role', self::PROVIDER_ROLES)
                ->first()
            : null;

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Appointment cancelled.',
            'appointment' => $this->serializeAppointment($appointment, $providerMembership),
        ]);
    }

    /**
     * GET /api/v1/patient/me/treatments
     * Read-only view of ONLY the authenticated patient's own treatment plans (with items)
     * and odontogram summary. CRITICAL: NEVER queries or includes private `clinical_notes` SOAP notes.
     */
    public function treatments(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $defaultNotation = in_array($clinic->default_tooth_notation, ToothNotation::NOTATIONS, true)
            ? $clinic->default_tooth_notation
            : ToothNotation::NOTATION_FDI;

        $plans = TreatmentPlan::query()
            ->with(['createdBy:id,name', 'items'])
            ->where('patient_id', $patient->id)
            ->orderByDesc('created_at')
            ->get();

        $serializedPlans = $plans
            ->map(fn (TreatmentPlan $plan): array => $this->serializeTreatmentPlan($plan))
            ->values();

        $totalEstimatedCentavos = $serializedPlans->sum(
            static fn (array $plan): int => $plan['status'] === TreatmentPlan::STATUS_CANCELLED
                ? 0
                : (int) $plan['total_estimated_centavos']
        );

        $odontogramEntries = OdontogramEntry::query()
            ->with('recordedBy:id,name')
            ->where('patient_id', $patient->id)
            ->orderByDesc('recorded_at')
            ->orderByDesc('created_at')
            ->get();

        $serializedEntries = $odontogramEntries
            ->map(fn (OdontogramEntry $entry): array => $this->serializeOdontogramEntry($entry, $defaultNotation))
            ->values();

        /** @var array<string, int> $conditionCounts */
        $conditionCounts = [];
        foreach ($odontogramEntries as $entry) {
            $code = (string) $entry->condition_code;
            $conditionCounts[$code] = ($conditionCounts[$code] ?? 0) + 1;
        }
        ksort($conditionCounts);

        return response()->json([
            'treatment_plans' => $serializedPlans,
            'odontogram_summary' => [
                'default_tooth_notation' => $defaultNotation,
                'total_entries' => $odontogramEntries->count(),
                'teeth_charted_count' => $odontogramEntries->pluck('tooth_fdi')->unique()->count(),
                'condition_counts' => $conditionCounts,
                'entries' => $serializedEntries,
            ],
            'meta' => [
                'patient_id' => $patient->id,
                'total_plans' => $serializedPlans->count(),
                'total_estimated_centavos' => $totalEstimatedCentavos,
                'total_odontogram_entries' => $odontogramEntries->count(),
            ],
        ]);
    }

    /**
     * GET /api/v1/patient/me/files
     * Read-only list of ONLY the authenticated patient's own clinical files & sealed consent PDFs
     * with fresh 5-minute signed URLs and append-only audit logging.
     */
    public function files(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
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

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient_file.self_listed',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'patient_id' => $patient->id,
                'file_count' => $files->count(),
                'category_filter' => $category !== '' && in_array($category, PatientFile::CATEGORIES, true) ? $category : null,
                'ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
            ],
            'ip_address' => $request->ip(),
        ]);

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
     * GET /api/v1/patient/me/consents
     * Lists ONLY the authenticated patient's own RA 10173 consent records with 5-min sealed PDF signed URLs.
     */
    public function consents(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $consents = PatientConsent::query()
            ->with('sealedPdfFile')
            ->where('patient_id', $patient->id)
            ->orderByDesc('consented_at')
            ->orderByDesc('created_at')
            ->get();

        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'patient_consent.self_listed',
            'auditable_type' => Patient::class,
            'auditable_id' => $patient->id,
            'metadata_json' => [
                'consent_count' => $consents->count(),
                'ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
            ],
            'ip_address' => $request->ip(),
        ]);

        return response()->json([
            'data' => $consents
                ->map(fn (PatientConsent $consent): array => $this->serializeConsent($consent, $expiresAt))
                ->values(),
            'meta' => [
                'patient_id' => $patient->id,
                'total_consents' => $consents->count(),
                'signed_url_ttl_seconds' => PatientFile::SIGNED_URL_TTL_SECONDS,
            ],
        ]);
    }

    /**
     * POST /api/v1/patient/me/consents
     * Allows authenticated patient to submit an RA 10173 intake / consent renewal,
     * generating a sealed PDF via SealedConsentPdfService and recording audit_logs.
     */
    public function storeConsent(StorePatientSelfConsentRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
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
            'action' => 'patient_consent.renewed_self',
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

        $consent->setRelation('sealedPdfFile', $sealedPdfFile);
        $clinic->forgetOverviewCache();
        $expiresAt = now()->addSeconds(PatientFile::SIGNED_URL_TTL_SECONDS);

        return response()->json([
            'message' => 'RA 10173 digital consent and intake recorded successfully.',
            'consent' => $this->serializeConsent($consent, $expiresAt),
            'patient' => $this->serializePatient($patient->load('consents')),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/patient/me/care-packets
     * Lists ONLY the authenticated patient's own post-procedure care & Rx packets.
     * NEVER exposes private clinical_notes (SOAP notes).
     */
    public function carePackets(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $packets = PatientCarePacket::query()
            ->with('dentist:id,name')
            ->where('patient_id', $patient->id)
            ->orderByDesc('created_at')
            ->get();

        $unacknowledgedCount = $packets->filter(
            static fn (PatientCarePacket $p): bool => $p->acknowledged_at === null
        )->count();

        return response()->json([
            'data' => $packets->map(
                static fn (PatientCarePacket $packet): array => CarePacketController::serializePacket($packet)
            )->values(),
            'meta' => [
                'patient_id' => $patient->id,
                'total' => $packets->count(),
                'unacknowledged_count' => $unacknowledgedCount,
            ],
        ]);
    }

    /**
     * POST /api/v1/patient/me/care-packets/{packetId}/acknowledge
     * Records patient acknowledgement of their own post-procedure care packet + audit_logs.
     */
    public function acknowledgeCarePacket(Request $request, string $packetId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $patient = $this->resolveAuthenticatedPatient($user);
        if ($patient === null) {
            return $this->patientChartNotFoundResponse();
        }

        $packet = PatientCarePacket::query()
            ->with('dentist:id,name')
            ->where('patient_id', $patient->id)
            ->find($packetId);

        if ($packet === null) {
            return response()->json(['message' => 'Care packet not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($packet->acknowledged_at === null) {
            $packet->acknowledged_at = now();
            $packet->save();

            AuditLog::query()->create([
                'clinic_id' => $clinic->id,
                'actor_user_id' => $user->id,
                'action' => 'care_packet.acknowledged_self',
                'auditable_type' => PatientCarePacket::class,
                'auditable_id' => $packet->id,
                'metadata_json' => [
                    'patient_id' => $patient->id,
                    'procedure_title' => $packet->procedure_title,
                    'acknowledged_at' => $packet->acknowledged_at->toIso8601String(),
                ],
                'ip_address' => $request->ip(),
            ]);
        }

        return response()->json([
            'message' => 'Post-procedure care instructions acknowledged.',
            'care_packet' => CarePacketController::serializePacket($packet),
        ]);
    }

    private function resolveAuthenticatedPatient(User $user): ?Patient
    {
        return Patient::query()
            ->where('user_id', $user->id)
            ->first();
    }

    private function patientChartNotFoundResponse(): JsonResponse
    {
        return response()->json([
            'message' => 'No patient chart found for your account in this clinic.',
        ], Response::HTTP_NOT_FOUND);
    }

    private function resolveProviderSpecialty(?ClinicMembership $membership): ?string
    {
        if ($membership === null) {
            return null;
        }

        $explicitSpecialty = $membership->getAttribute('specialty');
        if (is_string($explicitSpecialty) && trim($explicitSpecialty) !== '') {
            return trim($explicitSpecialty);
        }

        return match ($membership->role) {
            ClinicMembership::ROLE_OWNER => 'Clinic Dentist',
            ClinicMembership::ROLE_ASSOCIATE_DENTIST => 'Associate Dentist',
            ClinicMembership::ROLE_HYGIENIST => 'Dental Hygienist',
            default => null,
        };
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
                ? $patient->consents->map(static fn (PatientConsent $c): array => [
                    'id' => $c->id,
                    'consent_version' => $c->consent_version,
                    'consented_at' => $c->consented_at?->toIso8601String(),
                    'sealed_pdf_file_id' => $c->sealed_pdf_file_id,
                ])->values()->all()
                : [],
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeAppointment(Appointment $appointment, ?ClinicMembership $providerMembership): array
    {
        return [
            'id' => $appointment->id,
            'clinic_id' => $appointment->clinic_id,
            'patient_id' => $appointment->patient_id,
            'dentist_user_id' => $appointment->dentist_user_id,
            'chair_label' => $appointment->chair_label,
            'scheduled_start' => $appointment->scheduled_start?->toIso8601String(),
            'scheduled_end' => $appointment->scheduled_end?->toIso8601String(),
            'status' => $appointment->status,
            'visit_type' => $appointment->visit_type,
            'notes' => $appointment->notes,
            'decline_reason' => $appointment->decline_reason,
            'appointment_series_id' => $appointment->appointment_series_id,
            'recurrence_rule' => $appointment->recurrence_rule,
            'can_cancel' => in_array($appointment->status, [Appointment::STATUS_SCHEDULED, Appointment::STATUS_PENDING_APPROVAL], true),
            'dentist' => $appointment->relationLoaded('dentist') && $appointment->dentist !== null
                ? [
                    'id' => $appointment->dentist->id,
                    'name' => $appointment->dentist->name,
                    'role' => $providerMembership?->role,
                    'specialty' => $this->resolveProviderSpecialty($providerMembership),
                ]
                : null,
            'created_at' => $appointment->created_at?->toIso8601String(),
            'updated_at' => $appointment->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeTreatmentPlan(TreatmentPlan $plan): array
    {
        $items = $plan->relationLoaded('items') ? $plan->items : collect();

        $totalEstimatedCentavos = 0;
        /** @var array<int, array{phase_number: int, item_count: int, estimated_cost_centavos: int}> $phaseTotals */
        $phaseTotals = [];

        foreach ($items as $item) {
            $phase = (int) $item->phase_number;
            if (! array_key_exists($phase, $phaseTotals)) {
                $phaseTotals[$phase] = [
                    'phase_number' => $phase,
                    'item_count' => 0,
                    'estimated_cost_centavos' => 0,
                ];
            }

            $phaseTotals[$phase]['item_count']++;

            if ($item->status !== TreatmentItem::STATUS_CANCELLED) {
                $cost = (int) $item->estimated_cost_centavos;
                $phaseTotals[$phase]['estimated_cost_centavos'] += $cost;
                $totalEstimatedCentavos += $cost;
            }
        }

        ksort($phaseTotals);

        return [
            'id' => $plan->id,
            'clinic_id' => $plan->clinic_id,
            'patient_id' => $plan->patient_id,
            'created_by_name' => $plan->relationLoaded('createdBy') ? $plan->createdBy?->name : null,
            'title' => $plan->title,
            'status' => $plan->status,
            'notes' => $plan->notes,
            'approved_at' => $plan->approved_at?->toIso8601String(),
            'total_estimated_centavos' => $totalEstimatedCentavos,
            'phase_summaries' => array_values($phaseTotals),
            'items' => $items->map(static fn (TreatmentItem $item): array => [
                'id' => $item->id,
                'phase_number' => $item->phase_number,
                'tooth_fdi' => $item->tooth_fdi,
                'notation' => $item->tooth_fdi !== null ? ToothNotation::labels($item->tooth_fdi) : null,
                'procedure_code' => $item->procedure_code,
                'description' => $item->description,
                'estimated_cost_centavos' => $item->estimated_cost_centavos,
                'status' => $item->status,
                'sort_order' => $item->sort_order,
            ])->values()->all(),
            'created_at' => $plan->created_at?->toIso8601String(),
            'updated_at' => $plan->updated_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeOdontogramEntry(OdontogramEntry $entry, string $displayNotation): array
    {
        return [
            'id' => $entry->id,
            'tooth_fdi' => $entry->tooth_fdi,
            'display_tooth' => ToothNotation::format($entry->tooth_fdi, $displayNotation),
            'notation' => ToothNotation::labels($entry->tooth_fdi),
            'surface' => $entry->surface,
            'condition_code' => $entry->condition_code,
            'notes' => $entry->notes,
            'recorded_by_name' => $entry->relationLoaded('recordedBy') ? $entry->recordedBy?->name : null,
            'recorded_at' => $entry->recorded_at?->toIso8601String(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeFile(PatientFile $file, Carbon $expiresAt): array
    {
        $signedUrl = $this->mintSignedUrl($file, $expiresAt);

        return [
            'id' => $file->id,
            'clinic_id' => $file->clinic_id,
            'patient_id' => $file->patient_id,
            'uploaded_by_name' => $file->relationLoaded('uploadedBy') ? $file->uploadedBy?->name : null,
            'category' => $file->category,
            'original_filename' => $file->original_filename,
            'mime_type' => $file->mime_type,
            'size_bytes' => $file->size_bytes,
            'sha256_hash' => $file->sha256_hash,
            'notes' => $file->notes,
            'signed_url' => $signedUrl,
            'signed_url_expires_at' => $signedUrl !== null ? $expiresAt->toIso8601String() : null,
            'created_at' => $file->created_at?->toIso8601String(),
        ];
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
        ];
    }
}
