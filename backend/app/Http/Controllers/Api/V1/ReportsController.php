<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\Appointment;
use App\Models\ClinicMembership;
use App\Models\Invoice;
use App\Models\Payment;
use App\Services\CommissionSettlementService;
use App\Services\PhilippineBillingCalculator;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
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
        private readonly CommissionSettlementService $settlementService,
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

        // Non-voided invoices issued/created in period — single SQL aggregate query
        $invoiceAgg = DB::table('invoices')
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
            ->whereRaw('COALESCE(invoices.issued_at, invoices.created_at) >= ? AND COALESCE(invoices.issued_at, invoices.created_at) < ?', [
                $periodStart,
                $periodEndExclusive,
            ])
            ->selectRaw('
                COALESCE(SUM(invoices.total_centavos), 0) AS billed_centavos,
                COALESCE(SUM(invoices.vat_centavos), 0) AS vat_centavos,
                COALESCE(SUM(invoices.discount_centavos) FILTER (WHERE invoices.is_senior_or_pwd = TRUE), 0) AS sc_pwd_discount_centavos,
                COALESCE(SUM(GREATEST(0, invoices.total_centavos - COALESCE(p.paid_centavos, 0))), 0) AS outstanding_centavos,
                COUNT(*) AS invoice_count,
                COUNT(*) FILTER (WHERE invoices.status = ?) AS paid_invoice_count,
                COUNT(*) FILTER (WHERE invoices.is_senior_or_pwd = TRUE) AS sc_pwd_invoice_count
            ', [Invoice::STATUS_PAID])
            ->first();

        // Payments collected in period grouped by method (excluding voided invoices)
        $methodRows = DB::table('payments')
            ->join('invoices', 'invoices.id', '=', 'payments.invoice_id')
            ->where('payments.clinic_id', $clinic->id)
            ->where('invoices.clinic_id', $clinic->id)
            ->where('invoices.status', '!=', Invoice::STATUS_VOIDED)
            ->where('payments.paid_at', '>=', $periodStart)
            ->where('payments.paid_at', '<', $periodEndExclusive)
            ->selectRaw('
                payments.method,
                COALESCE(SUM(payments.amount_centavos), 0) AS amount_centavos,
                COUNT(*) AS payment_count
            ')
            ->groupBy('payments.method')
            ->get();

        $collectionsByMethod = [];
        foreach (Payment::METHODS as $method) {
            $collectionsByMethod[$method] = [
                'amount_centavos' => 0,
                'count' => 0,
            ];
        }

        $collectedCentavos = 0;
        foreach ($methodRows as $row) {
            $method = (string) $row->method;
            $amount = (int) $row->amount_centavos;
            $count = (int) $row->payment_count;

            $collectionsByMethod[$method] = [
                'amount_centavos' => $amount,
                'count' => $count,
            ];
            $collectedCentavos += $amount;
        }

        // Daily collections grouped by UTC day in PostgreSQL
        $dailyCollections = DB::table('payments')
            ->join('invoices', 'invoices.id', '=', 'payments.invoice_id')
            ->where('payments.clinic_id', $clinic->id)
            ->where('invoices.clinic_id', $clinic->id)
            ->where('invoices.status', '!=', Invoice::STATUS_VOIDED)
            ->where('payments.paid_at', '>=', $periodStart)
            ->where('payments.paid_at', '<', $periodEndExclusive)
            ->selectRaw("
                TO_CHAR(DATE_TRUNC('day', payments.paid_at AT TIME ZONE 'UTC'), 'YYYY-MM-DD') AS date,
                COALESCE(SUM(payments.amount_centavos), 0) AS amount_centavos,
                COUNT(*) AS payment_count
            ")
            ->groupByRaw("DATE_TRUNC('day', payments.paid_at AT TIME ZONE 'UTC')")
            ->orderByRaw("DATE_TRUNC('day', payments.paid_at AT TIME ZONE 'UTC') ASC")
            ->get()
            ->map(static fn (object $row): array => [
                'date' => (string) $row->date,
                'amount_centavos' => (int) $row->amount_centavos,
                'payment_count' => (int) $row->payment_count,
            ])
            ->values()
            ->all();

        // Appointments scheduled in period — single COUNT(*) FILTER query
        $apptAgg = DB::table('appointments')
            ->where('clinic_id', $clinic->id)
            ->whereNull('deleted_at')
            ->where('scheduled_start', '>=', $periodStart)
            ->where('scheduled_start', '<', $periodEndExclusive)
            ->selectRaw('
                COUNT(*) AS total,
                COUNT(*) FILTER (WHERE status = ?) AS completed,
                COUNT(*) FILTER (WHERE status = ?) AS cancelled,
                COUNT(*) FILTER (WHERE status = ?) AS no_show,
                COUNT(*) FILTER (WHERE visit_type = ?) AS walk_in
            ', [
                Appointment::STATUS_COMPLETED,
                Appointment::STATUS_CANCELLED,
                Appointment::STATUS_NO_SHOW,
                Appointment::VISIT_TYPE_WALK_IN,
            ])
            ->first();

        return response()->json([
            'period' => [
                'from' => $fromStr,
                'to' => $toStr,
            ],
            'revenue' => [
                'billed_centavos' => (int) ($invoiceAgg->billed_centavos ?? 0),
                'collected_centavos' => $collectedCentavos,
                'outstanding_centavos' => (int) ($invoiceAgg->outstanding_centavos ?? 0),
                'vat_centavos' => (int) ($invoiceAgg->vat_centavos ?? 0),
                'sc_pwd_discount_centavos' => (int) ($invoiceAgg->sc_pwd_discount_centavos ?? 0),
                'invoice_count' => (int) ($invoiceAgg->invoice_count ?? 0),
                'paid_invoice_count' => (int) ($invoiceAgg->paid_invoice_count ?? 0),
                'sc_pwd_invoice_count' => (int) ($invoiceAgg->sc_pwd_invoice_count ?? 0),
            ],
            'collections_by_method' => $collectionsByMethod,
            'appointments' => [
                'total' => (int) ($apptAgg->total ?? 0),
                'completed' => (int) ($apptAgg->completed ?? 0),
                'cancelled' => (int) ($apptAgg->cancelled ?? 0),
                'no_show' => (int) ($apptAgg->no_show ?? 0),
                'walk_in' => (int) ($apptAgg->walk_in ?? 0),
            ],
            'daily_collections' => $dailyCollections,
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

        $clinicId = (string) $this->tenantContext->clinicId();

        // Completed visits per practitioner in the reporting period (GROUP BY in PostgreSQL)
        $completedCounts = DB::table('appointments')
            ->where('clinic_id', $clinicId)
            ->whereNull('deleted_at')
            ->where('status', Appointment::STATUS_COMPLETED)
            ->whereNotNull('dentist_user_id')
            ->where('scheduled_start', '>=', $periodStart)
            ->where('scheduled_start', '<', $periodEndExclusive)
            ->selectRaw('dentist_user_id, COUNT(*) AS completed_count')
            ->groupBy('dentist_user_id')
            ->pluck('completed_count', 'dentist_user_id')
            ->map(static fn (mixed $count): int => (int) $count)
            ->all();

        $practitionerIds = array_keys($practitionerMap);
        $attributed = $this->settlementService->attributeCollections(
            clinicId: $clinicId,
            periodStart: $periodStart,
            periodEndExclusive: $periodEndExclusive,
            practitionerIds: $practitionerIds,
        );

        $grossByPractitioner = $attributed['gross_by_practitioner'];
        $unassignedCollectionsCentavos = $attributed['unassigned_collections_centavos'];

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
