<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicalNote;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Models\HmoClaim;
use App\Models\InventoryItem;
use App\Models\Invoice;
use App\Models\LabCase;
use App\Models\OdontogramEntry;
use App\Models\Patient;
use App\Models\PatientCarePacket;
use App\Models\PatientConsent;
use App\Models\PatientFile;
use App\Models\Payment;
use App\Models\Reminder;
use App\Models\SterilizationLog;
use App\Models\TreatmentPlan;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Throwable;

class AuditLogController extends Controller
{
    /**
     * Allowlisted short resource aliases mapped to Eloquent model classes.
     *
     * @var array<string, class-string>
     */
    private const AUDITABLE_TYPE_ALIASES = [
        'patient' => Patient::class,
        'appointment' => Appointment::class,
        'invoice' => Invoice::class,
        'payment' => Payment::class,
        'treatment_plan' => TreatmentPlan::class,
        'clinical_note' => ClinicalNote::class,
        'odontogram_entry' => OdontogramEntry::class,
        'patient_file' => PatientFile::class,
        'patient_consent' => PatientConsent::class,
        'patient_care_packet' => PatientCarePacket::class,
        'clinic' => Clinic::class,
        'clinic_landing_config' => ClinicLandingConfig::class,
        'clinic_membership' => ClinicMembership::class,
        'inventory_item' => InventoryItem::class,
        'lab_case' => LabCase::class,
        'reminder' => Reminder::class,
        'hmo_claim' => HmoClaim::class,
        'sterilization_log' => SterilizationLog::class,
        'audit_log' => AuditLog::class,
    ];

    /**
     * Sensitive metadata keys stripped when rendering non-owner clinical timelines or exports.
     *
     * @var list<string>
     */
    private const SENSITIVE_METADATA_KEYS = [
        'password',
        'temporary_password',
        'token',
        'token_hash',
        'claim_token',
        'otp_code',
        'code_hash',
        'authorization',
        'session_id',
        'user_agent',
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/audit-logs
     *
     * Clinic owners can search and filter the full clinic-wide compliance audit trail.
     * Clinical staff (associate dentist / hygienist) may view a patient-scoped activity timeline
     * by passing `auditable_id` (and optionally `auditable_type=patient` or `App\Models\Patient`).
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $isOwner = Gate::forUser($user)->allows('viewAny', AuditLog::class);
        $canViewPatientTimeline = Gate::forUser($user)->allows('viewPatientTimeline', AuditLog::class);

        $rawAuditableId = trim((string) $request->query('auditable_id', ''));
        $rawAuditableType = trim((string) $request->query('auditable_type', ''));
        $resolvedAuditableType = $this->resolveAuditableType($rawAuditableType);

        $isPatientScopedRequest = $rawAuditableId !== ''
            && Str::isUuid($rawAuditableId)
            && ($rawAuditableType === '' || $resolvedAuditableType === Patient::class);

        if (! $isOwner) {
            if (! $canViewPatientTimeline || ! $isPatientScopedRequest) {
                return response()->json([
                    'message' => 'Only clinic owners may view the clinic-wide compliance audit trail.',
                ], Response::HTTP_FORBIDDEN);
            }

            $patientExists = Patient::withTrashed()
                ->where('id', $rawAuditableId)
                ->exists();

            if (! $patientExists) {
                return response()->json([
                    'message' => 'Patient not found.',
                ], Response::HTTP_NOT_FOUND);
            }
        }

        $query = AuditLog::query()->with(['actor:id,name,email']);

        if (! $isOwner) {
            // Strictly scope clinical staff to the requested patient's non-auth activity events
            $query->where('auditable_type', Patient::class)
                ->where('auditable_id', $rawAuditableId)
                ->where('action', 'not like', 'auth.%');
        }

        $appliedFilters = $this->applyFilters($query, $request, $isOwner);

        [$perPage, $page] = PaginationHelper::resolveParams($request, defaultPerPage: 25, maxPerPage: 100);

        $paginator = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->paginate($perPage, ['*'], 'page', $page);

        $items = collect($paginator->items());

        $meta = [
            'pagination' => PaginationHelper::meta($paginator),
            'filters' => $appliedFilters,
            'scope' => $isOwner ? 'clinic' : 'patient_timeline',
        ];

        if ($isOwner) {
            $meta['distinct_actions'] = AuditLog::query()
                ->select('action')
                ->distinct()
                ->orderBy('action')
                ->limit(150)
                ->pluck('action')
                ->values()
                ->all();
        }

        return response()->json([
            'data' => $items->map(fn (AuditLog $log): array => $this->serializeAuditLog($log, $isOwner))->values(),
            'meta' => $meta,
        ]);
    }

    /**
     * GET /api/v1/audit-logs/export
     *
     * Owner-only streaming CSV export for RA 10173 / NPC DPO compliance audits.
     * Self-audits every export by appending an immutable `audit_log.exported` record.
     */
    public function export(Request $request): Response
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('export', AuditLog::class)) {
            return response()->json([
                'message' => 'Only clinic owners may export compliance audit logs.',
            ], Response::HTTP_FORBIDDEN);
        }

        // Probe filters up front so we can record accurate self-audit metadata inside the active RLS transaction
        $probeQuery = AuditLog::query();
        $appliedFilters = $this->applyFilters($probeQuery, $request, true);
        $matchedCount = $probeQuery->count();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'audit_log.exported',
            'auditable_type' => Clinic::class,
            'auditable_id' => $clinic->id,
            'metadata_json' => [
                'format' => 'csv',
                'exported_row_count' => $matchedCount,
                'filters' => $appliedFilters,
            ],
            'ip_address' => $request->ip(),
        ]);

        $dateStamp = Carbon::now('Asia/Manila')->format('Y-m-d_His');
        $filename = sprintf('audit-logs-%s-%s.csv', $clinic->slug, $dateStamp);
        $capturedQueryParams = $request->query();

        return new StreamedResponse(
            function () use ($clinic, $capturedQueryParams): void {
                $handle = fopen('php://output', 'w');
                if ($handle === false) {
                    return;
                }

                // UTF-8 BOM for clean Philippine Excel opening
                fwrite($handle, "\xEF\xBB\xBF");

                fputcsv($handle, [
                    'Timestamp (PHT)',
                    'Event ID',
                    'Action',
                    'Actor Name',
                    'Actor Email',
                    'Resource Type',
                    'Resource ID',
                    'IP Address',
                    'Metadata JSON',
                ]);

                // Re-enter transaction-scoped PostgreSQL RLS inside the streamed response callback
                $this->tenantContext->runInTransaction($clinic, function () use ($handle, $capturedQueryParams): void {
                    $streamRequest = Request::create('/api/v1/audit-logs/export', 'GET', $capturedQueryParams);
                    $query = AuditLog::query()
                        ->with(['actor:id,name,email'])
                        ->orderByDesc('created_at')
                        ->orderByDesc('id');

                    $this->applyFilters($query, $streamRequest, true);

                    foreach ($query->cursor() as $log) {
                        /** @var AuditLog $log */
                        $sanitizedMeta = $this->sanitizeMetadata($log->metadata_json ?? [], true);
                        $phtTimestamp = $log->created_at
                            ? $log->created_at->copy()->timezone('Asia/Manila')->format('Y-m-d H:i:s P')
                            : '';

                        fputcsv($handle, [
                            $this->escapeCsvCell($phtTimestamp),
                            $this->escapeCsvCell($log->id),
                            $this->escapeCsvCell($log->action),
                            $this->escapeCsvCell($log->actor?->name ?? 'System'),
                            $this->escapeCsvCell($log->actor?->email ?? ''),
                            $this->escapeCsvCell(class_basename($log->auditable_type)),
                            $this->escapeCsvCell((string) ($log->auditable_id ?? '')),
                            $this->escapeCsvCell((string) ($log->ip_address ?? '')),
                            $this->escapeCsvCell(json_encode($sanitizedMeta, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) ?: '{}'),
                        ]);
                    }
                });

                fclose($handle);
            },
            Response::HTTP_OK,
            [
                'Content-Type' => 'text/csv; charset=UTF-8',
                'Content-Disposition' => 'attachment; filename="'.$filename.'"',
                'Cache-Control' => 'no-store, no-cache, must-revalidate',
                'Pragma' => 'no-cache',
            ],
        );
    }

    /**
     * @param  Builder<AuditLog>  $query
     * @return array<string, string>
     */
    private function applyFilters(Builder $query, Request $request, bool $isOwner): array
    {
        $applied = [];

        $action = trim((string) $request->query('action', ''));
        if ($action !== '') {
            $applied['action'] = $action;
            if (str_ends_with($action, '.*')) {
                $prefix = substr($action, 0, -1);
                $query->where('action', 'like', $prefix.'%');
            } elseif (str_ends_with($action, '.')) {
                $query->where('action', 'like', $action.'%');
            } else {
                $query->where('action', $action);
            }
        }

        $actorUserId = trim((string) $request->query('actor_user_id', ''));
        if ($actorUserId !== '' && Str::isUuid($actorUserId)) {
            $applied['actor_user_id'] = $actorUserId;
            $query->where('actor_user_id', $actorUserId);
        }

        if ($isOwner) {
            $rawAuditableType = trim((string) $request->query('auditable_type', ''));
            if ($rawAuditableType !== '') {
                $resolved = $this->resolveAuditableType($rawAuditableType);
                $applied['auditable_type'] = $resolved;
                $query->where('auditable_type', $resolved);
            }

            $auditableId = trim((string) $request->query('auditable_id', ''));
            if ($auditableId !== '' && Str::isUuid($auditableId)) {
                $applied['auditable_id'] = $auditableId;
                $query->where('auditable_id', $auditableId);
            }
        }

        $fromRaw = trim((string) $request->query('from', ''));
        if ($fromRaw !== '') {
            $from = $this->parseDateBoundary($fromRaw, endOfDay: false);
            if ($from !== null) {
                $applied['from'] = $fromRaw;
                $query->where('created_at', '>=', $from);
            }
        }

        $toRaw = trim((string) $request->query('to', ''));
        if ($toRaw !== '') {
            $to = $this->parseDateBoundary($toRaw, endOfDay: true);
            if ($to !== null) {
                $applied['to'] = $toRaw;
                $query->where('created_at', '<=', $to);
            }
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $applied['q'] = $search;
            $like = '%'.$search.'%';
            $query->where(function (Builder $q) use ($like, $search, $isOwner): void {
                $q->where('action', 'ilike', $like)
                    ->orWhere('auditable_type', 'ilike', $like)
                    ->orWhereRaw('CAST(metadata_json AS TEXT) ILIKE ?', [$like])
                    ->orWhereHas('actor', function (Builder $actorQuery) use ($like, $isOwner): void {
                        $actorQuery->where('name', 'ilike', $like);
                        if ($isOwner) {
                            $actorQuery->orWhere('email', 'ilike', $like);
                        }
                    });

                if (Str::isUuid($search)) {
                    $q->orWhere('auditable_id', $search)
                        ->orWhere('actor_user_id', $search)
                        ->orWhere('id', $search);
                }

                if ($isOwner) {
                    $q->orWhere('ip_address', 'ilike', $like);
                }
            });
        }

        return $applied;
    }

    private function resolveAuditableType(string $raw): string
    {
        $normalized = strtolower(trim($raw));
        if (isset(self::AUDITABLE_TYPE_ALIASES[$normalized])) {
            return self::AUDITABLE_TYPE_ALIASES[$normalized];
        }

        // Also match short class basenames like "Patient" or "Invoice"
        foreach (self::AUDITABLE_TYPE_ALIASES as $fqcn) {
            if (strtolower(class_basename($fqcn)) === $normalized) {
                return $fqcn;
            }
        }

        return $raw;
    }

    private function parseDateBoundary(string $value, bool $endOfDay): ?Carbon
    {
        try {
            // Date-only inputs (YYYY-MM-DD) are interpreted in Philippine Standard Time (Asia/Manila)
            if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) === 1) {
                $parsed = Carbon::createFromFormat('Y-m-d', $value, 'Asia/Manila');
                if ($parsed === false) {
                    return null;
                }

                return ($endOfDay ? $parsed->endOfDay() : $parsed->startOfDay())->utc();
            }

            return Carbon::parse($value)->utc();
        } catch (Throwable) {
            return null;
        }
    }

    /**
     * @param  array<string, mixed>  $metadata
     * @return array<string, mixed>
     */
    private function sanitizeMetadata(array $metadata, bool $isOwner): array
    {
        $sanitized = [];

        foreach ($metadata as $key => $value) {
            $lowerKey = strtolower((string) $key);
            if (in_array($lowerKey, self::SENSITIVE_METADATA_KEYS, true)) {
                continue;
            }

            if (! $isOwner && in_array($lowerKey, ['ip_address', 'ip', 'actor_email', 'email'], true)) {
                continue;
            }

            if (is_array($value)) {
                $sanitized[$key] = $this->sanitizeMetadata($value, $isOwner);
            } else {
                $sanitized[$key] = $value;
            }
        }

        return $sanitized;
    }

    private function escapeCsvCell(string $value): string
    {
        if ($value !== '' && in_array($value[0], ['=', '+', '-', '@', "\t", "\r"], true)) {
            return "'".$value;
        }

        return $value;
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeAuditLog(AuditLog $log, bool $isOwner): array
    {
        return [
            'id' => $log->id,
            'clinic_id' => $log->clinic_id,
            'actor_user_id' => $log->actor_user_id,
            'actor_name' => $log->actor?->name ?? 'System',
            'actor_email' => $isOwner ? $log->actor?->email : null,
            'action' => $log->action,
            'auditable_type' => $log->auditable_type,
            'auditable_type_short' => class_basename($log->auditable_type),
            'auditable_id' => $log->auditable_id,
            'metadata_json' => $this->sanitizeMetadata($log->metadata_json ?? [], $isOwner),
            'ip_address' => $isOwner ? $log->ip_address : null,
            'created_at' => $log->created_at?->toIso8601String(),
        ];
    }
}
