<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\Invoice;
use App\Models\Patient;
use App\Models\PatientConsent;
use App\Models\Payment;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Symfony\Component\HttpFoundation\Response;

class DashboardOverviewController extends Controller
{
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

        $now = now();
        $todayStart = $now->copy()->startOfDay();
        $todayEnd = $todayStart->copy()->addDay();
        $monthStart = $now->copy()->startOfMonth();
        $nextMonthStart = $monthStart->copy()->addMonth();

        // 1. Patients
        $activePatientsCount = Patient::query()->count();
        $archivedPatientsCount = Patient::onlyTrashed()->count();

        // 2. Today's appointments & upcoming queue
        $todayAppointments = Appointment::query()
            ->where('scheduled_start', '<', $todayEnd)
            ->where('scheduled_end', '>', $todayStart)
            ->get(['id', 'status', 'visit_type', 'dentist_user_id']);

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

        // 3. Financial KPIs (exact integer centavos, excluding voided invoices)
        $todayCollectedCentavos = (int) Payment::query()
            ->whereHas('invoice', static fn ($q) => $q->where('status', '!=', Invoice::STATUS_VOIDED))
            ->where('paid_at', '>=', $todayStart)
            ->where('paid_at', '<', $todayEnd)
            ->sum('amount_centavos');

        $monthCollectedCentavos = (int) Payment::query()
            ->whereHas('invoice', static fn ($q) => $q->where('status', '!=', Invoice::STATUS_VOIDED))
            ->where('paid_at', '>=', $monthStart)
            ->where('paid_at', '<', $nextMonthStart)
            ->sum('amount_centavos');

        $activeInvoices = Invoice::query()
            ->where('status', '!=', Invoice::STATUS_VOIDED)
            ->withSum('payments', 'amount_centavos')
            ->get(['id', 'total_centavos']);

        $outstandingArCentavos = (int) $activeInvoices->sum(
            static fn (Invoice $invoice): int => max(0, $invoice->total_centavos - (int) ($invoice->payments_sum_amount_centavos ?? 0))
        );

        $monthBilledCentavos = (int) Invoice::query()
            ->where('status', '!=', Invoice::STATUS_VOIDED)
            ->whereRaw('COALESCE(issued_at, created_at) >= ? AND COALESCE(issued_at, created_at) < ?', [
                $monthStart,
                $nextMonthStart,
            ])
            ->sum('total_centavos');

        // 4. Reminders
        $pendingRemindersCount = Reminder::query()
            ->where('status', Reminder::STATUS_PENDING)
            ->count();

        $dueNowRemindersCount = Reminder::query()
            ->where('status', Reminder::STATUS_PENDING)
            ->where('scheduled_for', '<=', $now)
            ->count();

        // 5. Inventory (safely guarded if inventory_items migration is not yet applied)
        $inventoryTotalItems = 0;
        $inventoryLowStockCount = 0;
        if (Schema::hasTable('inventory_items')) {
            $inventoryTotalItems = DB::table('inventory_items')
                ->whereNull('deleted_at')
                ->count();

            $inventoryLowStockCount = DB::table('inventory_items')
                ->whereNull('deleted_at')
                ->whereColumn('quantity_on_hand', '<=', 'reorder_level')
                ->count();
        }

        // 6. Lab cases (safely guarded if lab_cases migration is not yet applied)
        $labActiveCount = 0;
        $labOverdueCount = 0;
        if (Schema::hasTable('lab_cases')) {
            $labActiveCount = DB::table('lab_cases')
                ->whereNull('deleted_at')
                ->whereIn('status', ['ordered', 'in_production', 'received'])
                ->count();

            $labOverdueCount = DB::table('lab_cases')
                ->whereNull('deleted_at')
                ->whereIn('status', ['ordered', 'in_production'])
                ->whereNotNull('due_at')
                ->where('due_at', '<', $now)
                ->count();
        }

        // 7. Consents (RA 10173 compliance visibility)
        $totalConsents = PatientConsent::query()->count();
        $patientsMissingConsentCount = Patient::query()
            ->whereDoesntHave('consents')
            ->count();

        // 8. Recent audit activity (latest 8 rows under RLS)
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
            ->values();

        // 9. Dentist-scoped summary for auth()->id()
        $myTodayAssignedCount = $todayAppointments
            ->filter(static fn (Appointment $appt): bool => $appt->dentist_user_id === $user->id
                && ! in_array($appt->status, [Appointment::STATUS_CANCELLED, Appointment::STATUS_NO_SHOW], true))
            ->count();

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

        $myMonthCompletedCount = Appointment::query()
            ->where('dentist_user_id', $user->id)
            ->where('status', Appointment::STATUS_COMPLETED)
            ->where('scheduled_start', '>=', $monthStart)
            ->where('scheduled_start', '<', $nextMonthStart)
            ->count();

        $pendingApprovalCount = Appointment::query()
            ->where('status', Appointment::STATUS_PENDING_APPROVAL)
            ->count();

        $activeQueueCount = $todayAppointments
            ->whereIn('status', [
                Appointment::STATUS_SCHEDULED,
                Appointment::STATUS_CHECKED_IN,
                Appointment::STATUS_IN_CHAIR,
                Appointment::STATUS_PENDING_APPROVAL,
            ])
            ->count();

        return response()->json([
            'sidebar_counts' => [
                'patients_count' => $activePatientsCount,
                'active_queue_count' => $activeQueueCount,
                'pending_reminders_count' => $pendingRemindersCount,
                'low_stock_count' => $inventoryLowStockCount,
                'pending_consents_count' => $patientsMissingConsentCount,
                'pending_approval_count' => $pendingApprovalCount,
            ],
            'patients' => [
                'active_count' => $activePatientsCount,
                'archived_count' => $archivedPatientsCount,
                'patient_cap' => $clinic->patient_cap,
                'plan_tier' => $clinic->plan_tier,
            ],
            'today' => [
                'date' => $todayStart->toDateString(),
                'appointments_total' => $todayAppointments->count(),
                'checked_in_count' => $todayAppointments->where('status', Appointment::STATUS_CHECKED_IN)->count(),
                'in_chair_count' => $todayAppointments->where('status', Appointment::STATUS_IN_CHAIR)->count(),
                'completed_count' => $todayAppointments->where('status', Appointment::STATUS_COMPLETED)->count(),
                'walk_in_count' => $todayAppointments->where('visit_type', Appointment::VISIT_TYPE_WALK_IN)->count(),
                'upcoming' => $upcomingAppointments
                    ->map(fn (Appointment $appt): array => $this->serializeAppointmentSummary($appt))
                    ->values(),
            ],
            'financial' => [
                'today_collected_centavos' => $todayCollectedCentavos,
                'month_collected_centavos' => $monthCollectedCentavos,
                'outstanding_ar_centavos' => $outstandingArCentavos,
                'month_billed_centavos' => $monthBilledCentavos,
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
            'my_today' => [
                'assigned_appointments_count' => $myTodayAssignedCount,
                'next_appointment' => $myNextAppointment !== null
                    ? $this->serializeAppointmentSummary($myNextAppointment)
                    : null,
                'month_completed_count' => $myMonthCompletedCount,
            ],
        ]);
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
