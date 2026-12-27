<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\Invoice;
use App\Models\LabCase;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpFoundation\Response;

class DashboardOverviewController extends Controller
{
    private const OVERVIEW_CACHE_TTL_SECONDS = 30;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/dashboard/overview
     * Staff-only real-time clinic operations KPIs scoped strictly by PostgreSQL RLS.
     */
    public function show(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $isStaff = ClinicMembership::query()
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::STAFF_ROLES)
            ->where('is_active', true)
            ->exists();

        if (! $isStaff) {
            return response()->json([
                'message' => 'Only clinic staff may view the operations overview.',
            ], Response::HTTP_FORBIDDEN);
        }

        $tz = $clinic->resolvedTimezone();
        $now = now();
        $nowLocal = $now->copy()->timezone($tz);
        $todayDateString = $nowLocal->toDateString();
        $todayStart = $nowLocal->copy()->startOfDay()->utc();
        $todayEnd = $nowLocal->copy()->startOfDay()->addDay()->utc();
        $monthStart = $nowLocal->copy()->startOfMonth()->utc();
        $nextMonthStart = $nowLocal->copy()->startOfMonth()->addMonth()->utc();

        $clinicOverview = Cache::remember(
            $clinic->overviewCacheKey(),
            now()->addSeconds(self::OVERVIEW_CACHE_TTL_SECONDS),
            function () use ($clinic, $now, $todayDateString, $todayStart, $todayEnd, $monthStart, $nextMonthStart): array {
                // 1. Patients + Consents consolidated (active, archived, missing-consent)
                $patientStats = DB::table('patients')
                    ->where('clinic_id', $clinic->id)
                    ->selectRaw('
                        COUNT(*) FILTER (WHERE deleted_at IS NULL) AS active_count,
                        COUNT(*) FILTER (WHERE deleted_at IS NOT NULL) AS archived_count,
                        COUNT(*) FILTER (
                            WHERE deleted_at IS NULL
                              AND NOT EXISTS (
                                  SELECT 1 FROM patient_consents pc
                                  WHERE pc.clinic_id = patients.clinic_id
                                    AND pc.patient_id = patients.id
                              )
                        ) AS missing_consent_count
                    ')
                    ->first();

                $activePatientsCount = (int) ($patientStats->active_count ?? 0);
                $archivedPatientsCount = (int) ($patientStats->archived_count ?? 0);
                $patientsMissingConsentCount = (int) ($patientStats->missing_consent_count ?? 0);

                $totalConsents = (int) DB::table('patient_consents')
                    ->where('clinic_id', $clinic->id)
                    ->count();

                // 2. Today's appointments + pending approval consolidated via COUNT(*) FILTER
                $apptStats = DB::table('appointments')
                    ->where('clinic_id', $clinic->id)
                    ->whereNull('deleted_at')
                    ->selectRaw('
                        COUNT(*) FILTER (WHERE scheduled_start < ? AND scheduled_end > ?) AS today_total,
                        COUNT(*) FILTER (WHERE scheduled_start < ? AND scheduled_end > ? AND status = ?) AS checked_in_count,
                        COUNT(*) FILTER (WHERE scheduled_start < ? AND scheduled_end > ? AND status = ?) AS in_chair_count,
                        COUNT(*) FILTER (WHERE scheduled_start < ? AND scheduled_end > ? AND status = ?) AS completed_count,
                        COUNT(*) FILTER (WHERE scheduled_start < ? AND scheduled_end > ? AND visit_type = ?) AS walk_in_count,
                        COUNT(*) FILTER (WHERE scheduled_start < ? AND scheduled_end > ? AND status IN (?, ?, ?, ?)) AS active_queue_count,
                        COUNT(*) FILTER (WHERE status = ?) AS pending_approval_count
                    ', [
                        $todayEnd, $todayStart,
                        $todayEnd, $todayStart, Appointment::STATUS_CHECKED_IN,
                        $todayEnd, $todayStart, Appointment::STATUS_IN_CHAIR,
                        $todayEnd, $todayStart, Appointment::STATUS_COMPLETED,
                        $todayEnd, $todayStart, Appointment::VISIT_TYPE_WALK_IN,
                        $todayEnd, $todayStart,
                        Appointment::STATUS_SCHEDULED,
                        Appointment::STATUS_CHECKED_IN,
                        Appointment::STATUS_IN_CHAIR,
                        Appointment::STATUS_PENDING_APPROVAL,
                        Appointment::STATUS_PENDING_APPROVAL,
                    ])
                    ->first();

                $upcomingAppointments = Appointment::query()
                    ->with([
                        'patient' => static fn ($q) => $q->withTrashed(),
                        'dentist:id,name',
                    ])
                    ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
                    ->where('scheduled_end', '>=', $todayStart)
                    ->orderBy('scheduled_start')
                    ->orderBy('created_at')
                    ->limit(6)
                    ->get();

                // 3. Financial KPIs in O(1) memory via PostgreSQL aggregate queries (excluding voided invoices)
                $paymentStats = DB::table('payments')
                    ->join('invoices', 'invoices.id', '=', 'payments.invoice_id')
                    ->where('payments.clinic_id', $clinic->id)
                    ->where('invoices.clinic_id', $clinic->id)
                    ->where('invoices.status', '!=', Invoice::STATUS_VOIDED)
                    ->where('payments.paid_at', '>=', $monthStart)
                    ->where('payments.paid_at', '<', $nextMonthStart)
                    ->selectRaw('
                        COALESCE(SUM(payments.amount_centavos) FILTER (WHERE payments.paid_at >= ? AND payments.paid_at < ?), 0) AS today_collected_centavos,
                        COALESCE(SUM(payments.amount_centavos), 0) AS month_collected_centavos
                    ', [$todayStart, $todayEnd])
                    ->first();

                $invoiceStats = DB::table('invoices')
                    ->leftJoinSub(
                        DB::table('payments')
                            ->where('clinic_id', $clinic->id)
                            ->selectRaw('invoice_id, SUM(amount_centavos) AS paid_centavos')
                            ->groupBy('invoice_id'),
                        'p',
                        'p.invoice_id',
                        '=',
                        'invoices.id'
                    )
                    ->where('invoices.clinic_id', $clinic->id)
                    ->where('invoices.status', '!=', Invoice::STATUS_VOIDED)
                    ->selectRaw('
                        COALESCE(SUM(GREATEST(0, invoices.total_centavos - COALESCE(p.paid_centavos, 0))), 0) AS outstanding_ar_centavos,
                        COALESCE(SUM(invoices.total_centavos) FILTER (WHERE COALESCE(invoices.issued_at, invoices.created_at) >= ? AND COALESCE(invoices.issued_at, invoices.created_at) < ?), 0) AS month_billed_centavos
                    ', [$monthStart, $nextMonthStart])
                    ->first();

                // 4. Reminders consolidated
                $reminderStats = DB::table('reminders')
                    ->where('clinic_id', $clinic->id)
                    ->where('status', Reminder::STATUS_PENDING)
                    ->selectRaw('
                        COUNT(*) AS pending_count,
                        COUNT(*) FILTER (WHERE scheduled_for <= ?) AS due_now_count
                    ', [$now])
                    ->first();

                $pendingRemindersCount = (int) ($reminderStats->pending_count ?? 0);
                $dueNowRemindersCount = (int) ($reminderStats->due_now_count ?? 0);

                // 5. Inventory consolidated
                $inventoryStats = DB::table('inventory_items')
                    ->where('clinic_id', $clinic->id)
                    ->whereNull('deleted_at')
                    ->selectRaw('
                        COUNT(*) AS total_items,
                        COUNT(*) FILTER (WHERE quantity_on_hand <= reorder_level) AS low_stock_count
                    ')
                    ->first();

                $inventoryTotalItems = (int) ($inventoryStats->total_items ?? 0);
                $inventoryLowStockCount = (int) ($inventoryStats->low_stock_count ?? 0);

                // 6. Lab cases consolidated
                $labStats = DB::table('lab_cases')
                    ->where('clinic_id', $clinic->id)
                    ->whereNull('deleted_at')
                    ->selectRaw('
                        COUNT(*) FILTER (WHERE status IN (?, ?, ?)) AS active_count,
                        COUNT(*) FILTER (WHERE status IN (?, ?) AND due_at IS NOT NULL AND due_at < ?) AS overdue_count
                    ', [
                        LabCase::STATUS_ORDERED,
                        LabCase::STATUS_IN_PRODUCTION,
                        LabCase::STATUS_RECEIVED,
                        LabCase::STATUS_ORDERED,
                        LabCase::STATUS_IN_PRODUCTION,
                        $now,
                    ])
                    ->first();

                $labActiveCount = (int) ($labStats->active_count ?? 0);
                $labOverdueCount = (int) ($labStats->overdue_count ?? 0);

                // 7. Recent audit activity (latest 8 rows under RLS)
                $recentActivity = AuditLog::query()
                    ->with('actor:id,name')
                    ->orderByDesc('created_at')
                    ->limit(8)
                    ->get()
                    ->map(static fn (AuditLog $log): array => [
                        'id' => $log->id,
                        'action' => $log->action,
                        'actor_name' => $log->actor?->name ?? 'System',
                        'created_at' => $log->created_at?->toIso8601String(),
                        'auditable_type' => class_basename($log->auditable_type),
                        'auditable_id' => $log->auditable_id,
                    ])
                    ->values()
                    ->all();

                return [
                    'sidebar_counts' => [
                        'patients_count' => $activePatientsCount,
                        'active_queue_count' => (int) ($apptStats->active_queue_count ?? 0),
                        'pending_reminders_count' => $pendingRemindersCount,
                        'low_stock_count' => $inventoryLowStockCount,
                        'pending_consents_count' => $patientsMissingConsentCount,
                        'pending_approval_count' => (int) ($apptStats->pending_approval_count ?? 0),
                    ],
                    'patients' => [
                        'active_count' => $activePatientsCount,
                        'archived_count' => $archivedPatientsCount,
                        'patient_cap' => $clinic->patient_cap,
                        'plan_tier' => $clinic->plan_tier,
                    ],
                    'today' => [
                        'date' => $todayDateString,
                        'appointments_total' => (int) ($apptStats->today_total ?? 0),
                        'checked_in_count' => (int) ($apptStats->checked_in_count ?? 0),
                        'in_chair_count' => (int) ($apptStats->in_chair_count ?? 0),
                        'completed_count' => (int) ($apptStats->completed_count ?? 0),
                        'walk_in_count' => (int) ($apptStats->walk_in_count ?? 0),
                        'upcoming' => $upcomingAppointments
                            ->map(fn (Appointment $appt): array => $this->serializeAppointmentSummary($appt))
                            ->values()
                            ->all(),
                    ],
                    'financial' => [
                        'today_collected_centavos' => (int) ($paymentStats->today_collected_centavos ?? 0),
                        'month_collected_centavos' => (int) ($paymentStats->month_collected_centavos ?? 0),
                        'outstanding_ar_centavos' => (int) ($invoiceStats->outstanding_ar_centavos ?? 0),
                        'month_billed_centavos' => (int) ($invoiceStats->month_billed_centavos ?? 0),
                    ],
                    'reminders' => [
                        'pending_count' => $pendingRemindersCount,
                        'due_now_count' => $dueNowRemindersCount,
                    ],
                    'inventory' => [
                        'low_stock_count' => $inventoryLowStockCount,
                        'total_items' => $inventoryTotalItems,
                    ],
                    'lab_cases' => [
                        'active_count' => $labActiveCount,
                        'overdue_count' => $labOverdueCount,
                    ],
                    'consents' => [
                        'total_consents' => $totalConsents,
                        'patients_missing_consent_count' => $patientsMissingConsentCount,
                    ],
                    'recent_activity' => $recentActivity,
                ];
            }
        );

        // 8. Dentist-scoped summary for auth()->id() (user-specific, computed outside shared clinic cache)
        $myStats = DB::table('appointments')
            ->where('clinic_id', $clinic->id)
            ->whereNull('deleted_at')
            ->where('dentist_user_id', $user->id)
            ->selectRaw('
                COUNT(*) FILTER (
                    WHERE scheduled_start < ?
                      AND scheduled_end > ?
                      AND status NOT IN (?, ?)
                ) AS my_today_assigned_count,
                COUNT(*) FILTER (
                    WHERE status = ?
                      AND scheduled_start >= ?
                      AND scheduled_start < ?
                ) AS my_month_completed_count
            ', [
                $todayEnd,
                $todayStart,
                Appointment::STATUS_CANCELLED,
                Appointment::STATUS_NO_SHOW,
                Appointment::STATUS_COMPLETED,
                $monthStart,
                $nextMonthStart,
            ])
            ->first();

        $myNextAppointment = Appointment::query()
            ->with([
                'patient' => static fn ($q) => $q->withTrashed(),
                'dentist:id,name',
            ])
            ->where('dentist_user_id', $user->id)
            ->whereIn('status', Appointment::ACTIVE_CONFLICT_STATUSES)
            ->where('scheduled_end', '>=', $todayStart)
            ->orderBy('scheduled_start')
            ->orderBy('created_at')
            ->first();

        return response()->json(array_merge($clinicOverview, [
            'my_today' => [
                'assigned_appointments_count' => (int) ($myStats->my_today_assigned_count ?? 0),
                'next_appointment' => $myNextAppointment !== null
                    ? $this->serializeAppointmentSummary($myNextAppointment)
                    : null,
                'month_completed_count' => (int) ($myStats->my_month_completed_count ?? 0),
            ],
        ]));
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeAppointmentSummary(Appointment $appointment): array
    {
        $patientName = $appointment->patient !== null
            ? trim($appointment->patient->first_name.' '.$appointment->patient->last_name)
            : null;

        return [
            'id' => $appointment->id,
            'patient_id' => $appointment->patient_id,
            'patient_name' => $patientName,
            'life_threatening_allergies' => array_values($appointment->patient?->life_threatening_allergies ?? []),
            'dentist_user_id' => $appointment->dentist_user_id,
            'dentist_name' => $appointment->dentist?->name,
            'chair_label' => $appointment->chair_label,
            'scheduled_start' => $appointment->scheduled_start?->toIso8601String(),
            'scheduled_end' => $appointment->scheduled_end?->toIso8601String(),
            'status' => $appointment->status,
            'visit_type' => $appointment->visit_type,
            'notes' => $appointment->notes,
        ];
    }
}
