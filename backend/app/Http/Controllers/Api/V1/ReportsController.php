<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\ClinicMembership;
use App\Models\Invoice;
use App\Models\Payment;
use App\Services\PhilippineBillingCalculator;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Symfony\Component\HttpFoundation\Response;

class ReportsController extends Controller
{
    /**
     * Display sort weight for practitioners (owners first).
     *
     * @var array<string, int>
     */
    private const PRACTITIONER_SORT_ORDER = [
        ClinicMembership::ROLE_OWNER => 0,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST => 1,
        ClinicMembership::ROLE_HYGIENIST => 2,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly PhilippineBillingCalculator $calculator,
    ) {}

    /**
     * GET /api/v1/reports/summary
     * Staff-only revenue, BIR VAT / SC-PWD, collections-by-method, appointments, and daily collections report.
     */
    public function summary(Request $request): JsonResponse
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
                'message' => 'Only clinic staff may view financial and operations reports.',
            ], Response::HTTP_FORBIDDEN);
        }

        $period = $this->resolvePeriod($request);
        if ($period instanceof JsonResponse) {
            return $period;
        }

        [$fromStr, $toStr, $periodStart, $periodEndExclusive] = $period;

        // Non-voided invoices issued/created in period
        $invoices = Invoice::query()
            ->where('status', '!=', Invoice::STATUS_VOIDED)
            ->whereRaw('COALESCE(issued_at, created_at) >= ? AND COALESCE(issued_at, created_at) < ?', [
                $periodStart,
                $periodEndExclusive,
            ])
            ->withSum('payments', 'amount_centavos')
            ->get([
                'id',
                'total_centavos',
                'vat_centavos',
                'discount_centavos',
                'is_senior_or_pwd',
                'status',
            ]);

        $billedCentavos = (int) $invoices->sum('total_centavos');
        $vatCentavos = (int) $invoices->sum('vat_centavos');
        $scPwdDiscountCentavos = (int) $invoices
            ->where('is_senior_or_pwd', true)
            ->sum('discount_centavos');
        $outstandingCentavos = (int) $invoices->sum(
            static fn (Invoice $inv): int => max(0, $inv->total_centavos - (int) ($inv->payments_sum_amount_centavos ?? 0))
        );

        // Payments collected in period (excluding voided invoices)
        $payments = Payment::query()
            ->whereHas('invoice', static fn ($q) => $q->where('status', '!=', Invoice::STATUS_VOIDED))
            ->where('paid_at', '>=', $periodStart)
            ->where('paid_at', '<', $periodEndExclusive)
            ->orderBy('paid_at')
            ->get(['id', 'amount_centavos', 'method', 'paid_at']);

        $collectedCentavos = (int) $payments->sum('amount_centavos');

        $collectionsByMethod = [];
        foreach (Payment::METHODS as $method) {
            $collectionsByMethod[$method] = [
                'amount_centavos' => 0,
                'count' => 0,
            ];
        }

        $dailyBuckets = [];
        foreach ($payments as $payment) {
            $method = (string) $payment->method;
            if (! array_key_exists($method, $collectionsByMethod)) {
                $collectionsByMethod[$method] = [
                    'amount_centavos' => 0,
                    'count' => 0,
                ];
            }

            $collectionsByMethod[$method]['amount_centavos'] += $payment->amount_centavos;
            $collectionsByMethod[$method]['count'] += 1;

            $dayKey = $payment->paid_at->copy()->timezone('UTC')->toDateString();
            if (! array_key_exists($dayKey, $dailyBuckets)) {
                $dailyBuckets[$dayKey] = [
                    'date' => $dayKey,
                    'amount_centavos' => 0,
                    'payment_count' => 0,
                ];
            }
            $dailyBuckets[$dayKey]['amount_centavos'] += $payment->amount_centavos;
            $dailyBuckets[$dayKey]['payment_count'] += 1;
        }

        ksort($dailyBuckets);

        // Appointments scheduled in period
        $appointments = Appointment::query()
            ->where('scheduled_start', '>=', $periodStart)
            ->where('scheduled_start', '<', $periodEndExclusive)
            ->get(['id', 'status', 'visit_type']);

        return response()->json([
            'period' => [
                'from' => $fromStr,
                'to' => $toStr,
            ],
            'revenue' => [
                'billed_centavos' => $billedCentavos,
                'collected_centavos' => $collectedCentavos,
                'outstanding_centavos' => $outstandingCentavos,
                'vat_centavos' => $vatCentavos,
                'sc_pwd_discount_centavos' => $scPwdDiscountCentavos,
                'invoice_count' => $invoices->count(),
                'paid_invoice_count' => $invoices->where('status', Invoice::STATUS_PAID)->count(),
                'sc_pwd_invoice_count' => $invoices->where('is_senior_or_pwd', true)->count(),
            ],
            'collections_by_method' => $collectionsByMethod,
            'appointments' => [
                'total' => $appointments->count(),
                'completed' => $appointments->where('status', Appointment::STATUS_COMPLETED)->count(),
                'cancelled' => $appointments->where('status', Appointment::STATUS_CANCELLED)->count(),
                'no_show' => $appointments->where('status', Appointment::STATUS_NO_SHOW)->count(),
                'walk_in' => $appointments->where('visit_type', Appointment::VISIT_TYPE_WALK_IN)->count(),
            ],
            'daily_collections' => array_values($dailyBuckets),
        ]);
    }

    /**
     * GET /api/v1/reports/commissions
     * Owner-only per-practitioner commission payout report in exact integer centavos.
     */
    public function commissions(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! ClinicMembership::isActiveOwnerForUser($user->id)) {
            return response()->json([
                'message' => 'Only clinic owners may view clinic-wide practitioner commission reports.',
            ], Response::HTTP_FORBIDDEN);
        }

        $period = $this->resolvePeriod($request);
        if ($period instanceof JsonResponse) {
            return $period;
        }

        [$fromStr, $toStr, $periodStart, $periodEndExclusive] = $period;

        $computed = $this->computeCommissions($periodStart, $periodEndExclusive);

        return response()->json([
            'period' => [
                'from' => $fromStr,
                'to' => $toStr,
            ],
            'data' => $computed['rows'],
            'totals' => $computed['totals'],
        ]);
    }

    /**
     * GET /api/v1/reports/bir-or-summary
     * Staff-only BIR Official Receipt (OR) summary breakdown (VATable, VAT-exempt SC/PWD, 12% VAT, Non-VAT).
     */
    public function birOrSummary(Request $request): JsonResponse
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
                'message' => 'Only clinic staff may view the BIR Official Receipt summary.',
            ], Response::HTTP_FORBIDDEN);
        }

        $period = $this->resolvePeriod($request);
        if ($period instanceof JsonResponse) {
            return $period;
        }

        [$fromStr, $toStr, $periodStart, $periodEndExclusive] = $period;

        $invoices = Invoice::query()
            ->with('patient')
            ->where('status', '!=', Invoice::STATUS_VOIDED)
            ->whereNotNull('official_receipt_number')
            ->where('official_receipt_issued_at', '>=', $periodStart)
            ->where('official_receipt_issued_at', '<', $periodEndExclusive)
            ->orderBy('official_receipt_issued_at')
            ->orderBy('official_receipt_number')
            ->get();

        $vatableSalesCentavos = 0;
        $vatExemptSalesCentavos = 0;
        $vatCentavos = 0;
        $nonVatSalesCentavos = 0;
        $scPwdDiscountCentavos = 0;
        $grossReceiptsCentavos = 0;

        $receipts = $invoices->map(function (Invoice $invoice) use (
            &$vatableSalesCentavos,
            &$vatExemptSalesCentavos,
            &$vatCentavos,
            &$nonVatSalesCentavos,
            &$scPwdDiscountCentavos,
            &$grossReceiptsCentavos,
        ): array {
            $breakdown = $this->calculator->calculate(
                subtotalCentavos: $invoice->subtotal_centavos,
                taxStatus: $invoice->tax_status_snapshot,
                isSeniorOrPwd: $invoice->is_senior_or_pwd,
            );

            if ($invoice->tax_status_snapshot === Invoice::TAX_STATUS_NON_VAT) {
                $nonVatSalesCentavos += $invoice->total_centavos;
            } else {
                $vatableSalesCentavos += $breakdown->vatableSalesCentavos;
                $vatExemptSalesCentavos += $breakdown->vatExemptSalesCentavos;
                $vatCentavos += $invoice->vat_centavos;
            }

            if ($invoice->is_senior_or_pwd) {
                $scPwdDiscountCentavos += $invoice->discount_centavos;
            }

            $grossReceiptsCentavos += $invoice->total_centavos;

            return [
                'id' => $invoice->id,
                'invoice_number' => $invoice->invoice_number,
                'official_receipt_number' => $invoice->official_receipt_number,
                'official_receipt_issued_at' => $invoice->official_receipt_issued_at?->toIso8601String(),
                'patient_id' => $invoice->patient_id,
                'patient_name' => $invoice->patient !== null
                    ? trim($invoice->patient->first_name.' '.$invoice->patient->last_name)
                    : null,
                'tax_status_snapshot' => $invoice->tax_status_snapshot,
                'is_senior_or_pwd' => $invoice->is_senior_or_pwd,
                'senior_pwd_id_number' => $invoice->senior_pwd_id_number,
                'vatable_sales_centavos' => $breakdown->vatableSalesCentavos,
                'vat_exempt_sales_centavos' => $breakdown->vatExemptSalesCentavos,
                'vat_centavos' => $invoice->vat_centavos,
                'discount_centavos' => $invoice->discount_centavos,
                'total_centavos' => $invoice->total_centavos,
                'status' => $invoice->status,
            ];
        })->values();

        return response()->json([
            'period' => [
                'from' => $fromStr,
                'to' => $toStr,
            ],
            'clinic' => [
                'id' => $clinic->id,
                'name' => $clinic->name,
                'tax_status' => $clinic->tax_status,
            ],
            'summary' => [
                'total_or_count' => $invoices->count(),
                'vatable_sales_centavos' => $vatableSalesCentavos,
                'vat_exempt_sales_centavos' => $vatExemptSalesCentavos,
                'vat_centavos' => $vatCentavos,
                'non_vat_sales_centavos' => $nonVatSalesCentavos,
                'sc_pwd_discount_centavos' => $scPwdDiscountCentavos,
                'gross_receipts_centavos' => $grossReceiptsCentavos,
            ],
            'receipts' => $receipts,
        ]);
    }

    /**
     * GET /api/v1/reports/my-commissions
     * Practitioner-only personal commission summary + completed appointments list for auth()->id().
     */
    public function myCommissions(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();

        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $membership = ClinicMembership::query()
            ->with('user:id,name')
            ->where('user_id', $user->id)
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->where('is_active', true)
            ->first();

        if ($membership === null) {
            return response()->json([
                'message' => 'Only active clinic practitioners may view personal commission summaries.',
            ], Response::HTTP_FORBIDDEN);
        }

        $period = $this->resolvePeriod($request);
        if ($period instanceof JsonResponse) {
            return $period;
        }

        [$fromStr, $toStr, $periodStart, $periodEndExclusive] = $period;

        $computed = $this->computeCommissions($periodStart, $periodEndExclusive);

        $ownRow = collect($computed['rows'])
            ->first(static fn (array $row): bool => $row['user_id'] === $user->id);

        if ($ownRow === null) {
            $ownRow = [
                'user_id' => $membership->user_id,
                'name' => $membership->user?->name ?? $user->name,
                'role' => $membership->role,
                'specialty' => $membership->specialty,
                'prc_license_number' => $membership->prc_license_number,
                'commission_rate_bps' => (int) ($membership->commission_rate_bps ?? 0),
                'completed_visits' => 0,
                'gross_collections_centavos' => 0,
                'commission_centavos' => 0,
            ];
        }

        $completedAppointments = Appointment::query()
            ->with(['patient' => static fn ($q) => $q->withTrashed()])
            ->where('dentist_user_id', $user->id)
            ->where('status', Appointment::STATUS_COMPLETED)
            ->where('scheduled_start', '>=', $periodStart)
            ->where('scheduled_start', '<', $periodEndExclusive)
            ->orderByDesc('scheduled_start')
            ->get()
            ->map(static fn (Appointment $appt): array => [
                'id' => $appt->id,
                'patient_id' => $appt->patient_id,
                'patient_name' => $appt->patient !== null
                    ? trim($appt->patient->first_name.' '.$appt->patient->last_name)
                    : null,
                'chair_label' => $appt->chair_label,
                'scheduled_start' => $appt->scheduled_start?->toIso8601String(),
                'scheduled_end' => $appt->scheduled_end?->toIso8601String(),
                'visit_type' => $appt->visit_type,
                'notes' => $appt->notes,
            ])
            ->values();

        return response()->json([
            'period' => [
                'from' => $fromStr,
                'to' => $toStr,
            ],
            'practitioner' => array_merge($ownRow, [
                'chair_assignment' => $membership->chair_assignment,
            ]),
            'completed_appointments' => $completedAppointments,
        ]);
    }

    /**
     * Exact half-up integer commission formula in centavos:
     * intdiv($grossCentavos * $commissionRateBps + 5000, 10000).
     */
    public static function calculateCommissionCentavos(int $grossCentavos, int $commissionRateBps): int
    {
        if ($grossCentavos <= 0 || $commissionRateBps <= 0) {
            return 0;
        }

        return intdiv(($grossCentavos * $commissionRateBps) + 5000, 10000);
    }

    /**
     * Compute per-practitioner collections, completed visits, and exact integer centavo commissions.
     *
     * @return array{
     *     rows: list<array<string, mixed>>,
     *     totals: array{
     *         completed_visits: int,
     *         gross_collections_centavos: int,
     *         commission_centavos: int,
     *         unassigned_collections_centavos: int
     *     }
     * }
     */
    private function computeCommissions(Carbon $periodStart, Carbon $periodEndExclusive): array
    {
        $practitionerMemberships = ClinicMembership::query()
            ->with('user:id,name')
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->get()
            ->filter(static fn (ClinicMembership $membership): bool => $membership->user !== null)
            ->sortBy(static function (ClinicMembership $membership): array {
                return [
                    $membership->is_active ? 0 : 1,
                    self::PRACTITIONER_SORT_ORDER[$membership->role] ?? 99,
                    strtolower($membership->user?->name ?? ''),
                ];
            })
            ->values();

        /** @var array<string, ClinicMembership> $practitionerMap */
        $practitionerMap = [];
        foreach ($practitionerMemberships as $membership) {
            $practitionerMap[$membership->user_id] = $membership;
        }

        // Completed visits per practitioner in the reporting period
        $completedCounts = Appointment::query()
            ->where('status', Appointment::STATUS_COMPLETED)
            ->whereNotNull('dentist_user_id')
            ->where('scheduled_start', '>=', $periodStart)
            ->where('scheduled_start', '<', $periodEndExclusive)
            ->get(['id', 'dentist_user_id'])
            ->groupBy('dentist_user_id')
            ->map(static fn (Collection $group): int => $group->count())
            ->all();

        // Payments collected in period on non-voided invoices
        $payments = Payment::query()
            ->with('invoice:id,patient_id,status,issued_at,created_at')
            ->whereHas('invoice', static fn ($q) => $q->where('status', '!=', Invoice::STATUS_VOIDED))
            ->where('paid_at', '>=', $periodStart)
            ->where('paid_at', '<', $periodEndExclusive)
            ->get(['id', 'invoice_id', 'amount_centavos', 'paid_at']);

        // Load non-cancelled/non-no-show appointments with assigned practitioners for those patients
        $patientIds = $payments
            ->map(static fn (Payment $payment): ?string => $payment->invoice?->patient_id)
            ->filter()
            ->unique()
            ->values()
            ->all();

        /** @var Collection<string, Collection<int, Appointment>> $appointmentsByPatient */
        $appointmentsByPatient = $patientIds !== []
            ? Appointment::query()
                ->whereIn('patient_id', $patientIds)
                ->whereNotNull('dentist_user_id')
                ->whereNotIn('status', [Appointment::STATUS_CANCELLED, Appointment::STATUS_NO_SHOW])
                ->orderBy('scheduled_start')
                ->get(['id', 'patient_id', 'dentist_user_id', 'status', 'scheduled_start'])
                ->groupBy('patient_id')
            : collect();

        /** @var array<string, int> $grossByPractitioner */
        $grossByPractitioner = [];
        $unassignedCollectionsCentavos = 0;

        foreach ($payments as $payment) {
            $invoice = $payment->invoice;
            if ($invoice === null) {
                $unassignedCollectionsCentavos += $payment->amount_centavos;

                continue;
            }

            $refTime = $payment->paid_at ?? $invoice->issued_at ?? $invoice->created_at ?? $periodStart;
            $patientAppointments = $appointmentsByPatient->get($invoice->patient_id, collect());

            $attributedDentistId = $this->resolveAttributedPractitionerId(
                patientAppointments: $patientAppointments,
                practitionerMap: $practitionerMap,
                refTime: $refTime,
                periodStart: $periodStart,
                periodEndExclusive: $periodEndExclusive,
            );

            if ($attributedDentistId === null) {
                $unassignedCollectionsCentavos += $payment->amount_centavos;

                continue;
            }

            $grossByPractitioner[$attributedDentistId] = ($grossByPractitioner[$attributedDentistId] ?? 0) + $payment->amount_centavos;
        }

        $rows = [];
        $totalCompletedVisits = 0;
        $totalGrossCentavos = 0;
        $totalCommissionCentavos = 0;

        foreach ($practitionerMemberships as $membership) {
            $userId = $membership->user_id;
            $completedVisits = (int) ($completedCounts[$userId] ?? 0);
            $grossCentavos = (int) ($grossByPractitioner[$userId] ?? 0);

            // Include all active practitioners, plus inactive ones only if they have activity in the period
            if (! $membership->is_active && $completedVisits === 0 && $grossCentavos === 0) {
                continue;
            }

            $rateBps = (int) ($membership->commission_rate_bps ?? 0);
            $commissionCentavos = self::calculateCommissionCentavos($grossCentavos, $rateBps);

            $rows[] = [
                'user_id' => $userId,
                'name' => $membership->user?->name,
                'role' => $membership->role,
                'specialty' => $membership->specialty,
                'prc_license_number' => $membership->prc_license_number,
                'commission_rate_bps' => $rateBps,
                'completed_visits' => $completedVisits,
                'gross_collections_centavos' => $grossCentavos,
                'commission_centavos' => $commissionCentavos,
            ];

            $totalCompletedVisits += $completedVisits;
            $totalGrossCentavos += $grossCentavos;
            $totalCommissionCentavos += $commissionCentavos;
        }

        return [
            'rows' => $rows,
            'totals' => [
                'completed_visits' => $totalCompletedVisits,
                'gross_collections_centavos' => $totalGrossCentavos,
                'commission_centavos' => $totalCommissionCentavos,
                'unassigned_collections_centavos' => $unassignedCollectionsCentavos,
            ],
        ];
    }

    /**
     * Attribute a patient payment to a clinic practitioner using completed appointments first,
     * falling back to active scheduled/in-chair appointments with an assigned practitioner.
     *
     * @param  Collection<int, Appointment>  $patientAppointments
     * @param  array<string, ClinicMembership>  $practitionerMap
     */
    private function resolveAttributedPractitionerId(
        Collection $patientAppointments,
        array $practitionerMap,
        Carbon $refTime,
        Carbon $periodStart,
        Carbon $periodEndExclusive,
    ): ?string {
        $validAppointments = $patientAppointments->filter(
            static fn (Appointment $appt): bool => $appt->dentist_user_id !== null
                && array_key_exists($appt->dentist_user_id, $practitionerMap)
        );

        if ($validAppointments->isEmpty()) {
            return null;
        }

        // Priority 1: Completed appointments
        $completed = $validAppointments->where('status', Appointment::STATUS_COMPLETED);
        if ($completed->isNotEmpty()) {
            $refEndOfDay = $refTime->copy()->endOfDay();

            $latestBeforeOrSameDay = $completed
                ->filter(static fn (Appointment $appt): bool => $appt->scheduled_start !== null && $appt->scheduled_start->lte($refEndOfDay))
                ->sortByDesc('scheduled_start')
                ->first();

            if ($latestBeforeOrSameDay !== null) {
                return $latestBeforeOrSameDay->dentist_user_id;
            }

            $inPeriod = $completed
                ->filter(static fn (Appointment $appt): bool => $appt->scheduled_start !== null
                    && $appt->scheduled_start->gte($periodStart)
                    && $appt->scheduled_start->lt($periodEndExclusive))
                ->sortBy('scheduled_start')
                ->first();

            if ($inPeriod !== null) {
                return $inPeriod->dentist_user_id;
            }

            return $completed->sortByDesc('scheduled_start')->first()?->dentist_user_id;
        }

        // Priority 2: Active scheduled / checked_in / in_chair appointment with an assigned practitioner
        $activeInPeriod = $validAppointments
            ->filter(static fn (Appointment $appt): bool => $appt->scheduled_start !== null
                && $appt->scheduled_start->gte($periodStart)
                && $appt->scheduled_start->lt($periodEndExclusive))
            ->sortByDesc('scheduled_start')
            ->first();

        if ($activeInPeriod !== null) {
            return $activeInPeriod->dentist_user_id;
        }

        return $validAppointments->sortByDesc('scheduled_start')->first()?->dentist_user_id;
    }

    /**
     * Parse and validate `from` and `to` query parameters (defaulting to current UTC month).
     *
     * @return array{0: string, 1: string, 2: Carbon, 3: Carbon}|JsonResponse
     */
    private function resolvePeriod(Request $request): array|JsonResponse
    {
        $now = now()->timezone('UTC');
        $defaultFrom = $now->copy()->startOfMonth()->toDateString();
        $defaultTo = $now->copy()->endOfMonth()->toDateString();

        $fromRaw = trim((string) $request->query('from', ''));
        $toRaw = trim((string) $request->query('to', ''));

        $fromStr = $fromRaw !== '' ? $fromRaw : $defaultFrom;
        $toStr = $toRaw !== '' ? $toRaw : $defaultTo;

        $errors = [];
        $fromDate = $this->parseStrictDate($fromStr);
        if ($fromDate === null) {
            $errors['from'] = ['The from date must be a valid calendar date formatted as YYYY-MM-DD.'];
        }

        $toDate = $this->parseStrictDate($toStr);
        if ($toDate === null) {
            $errors['to'] = ['The to date must be a valid calendar date formatted as YYYY-MM-DD.'];
        }

        if ($errors !== []) {
            return response()->json([
                'message' => 'Invalid report date range.',
                'errors' => $errors,
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if ($fromDate->gt($toDate)) {
            return response()->json([
                'message' => 'The from date must be on or before the to date.',
                'errors' => [
                    'to' => ['The to date must be on or after the from date.'],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $periodStart = $fromDate->copy()->startOfDay();
        $periodEndExclusive = $toDate->copy()->addDay()->startOfDay();

        return [$fromStr, $toStr, $periodStart, $periodEndExclusive];
    }

    private function parseStrictDate(string $value): ?Carbon
    {
        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $value) !== 1) {
            return null;
        }

        $parsed = Carbon::createFromFormat('!Y-m-d', $value, 'UTC');
        if ($parsed === false || $parsed->format('Y-m-d') !== $value) {
            return null;
        }

        return $parsed;
    }
}
