<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreInvoiceRequest;
use App\Http\Requests\Api\V1\StorePaymentRequest;
use App\Http\Requests\Api\V1\VoidInvoiceRequest;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\ClinicMembership;
use App\Models\ClinicProcedure;
use App\Models\ClinicSequence;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\Patient;
use App\Models\Payment;
use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Services\PhilippineBillingCalculator;
use App\Support\PaginationHelper;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\Response;

class BillingController extends Controller
{
    private const STAFF_ROLES = [
        ClinicMembership::ROLE_OWNER,
        ClinicMembership::ROLE_ASSOCIATE_DENTIST,
        ClinicMembership::ROLE_HYGIENIST,
        ClinicMembership::ROLE_RECEPTIONIST,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
        private readonly PhilippineBillingCalculator $calculator,
    ) {}

    /**
     * GET /api/v1/invoices
     * Staff-only billing ledger listing with optional status, patient, and search filters.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view the billing ledger.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = Invoice::query()
            ->with(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy']);

        $status = trim((string) $request->query('status', ''));
        if ($status !== '' && in_array($status, [
            Invoice::STATUS_DRAFT,
            Invoice::STATUS_ISSUED,
            Invoice::STATUS_PARTIALLY_PAID,
            Invoice::STATUS_PAID,
            Invoice::STATUS_VOIDED,
        ], true)) {
            $query->where('status', $status);
        }

        $patientId = trim((string) $request->query('patient_id', ''));
        if ($patientId !== '' && Str::isUuid($patientId)) {
            $query->where('patient_id', $patientId);
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(function ($q) use ($like): void {
                $q->where('invoice_number', 'ilike', $like)
                    ->orWhereHas('patient', function ($pq) use ($like): void {
                        $pq->withTrashed()->where(function ($inner) use ($like): void {
                            $inner->where('first_name', 'ilike', $like)
                                ->orWhere('last_name', 'ilike', $like)
                                ->orWhere('phone', 'ilike', $like);
                        });
                    });
            });
        }

        [$perPage, $page] = PaginationHelper::resolveParams($request);

        $paginator = $query
            ->orderByDesc('created_at')
            ->paginate($perPage, ['*'], 'page', $page);

        $invoices = collect($paginator->items());

        // Compute clinic-wide ledger KPIs in O(1) memory via PostgreSQL aggregate query (excluding voided invoices)
        $ledgerTotals = DB::table('invoices')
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
                COALESCE(SUM(invoices.total_centavos), 0) AS total_billed_centavos,
                COALESCE(SUM(COALESCE(p.paid_centavos, 0)), 0) AS total_collected_centavos,
                COALESCE(SUM(GREATEST(0, invoices.total_centavos - COALESCE(p.paid_centavos, 0))), 0) AS total_outstanding_centavos
            ')
            ->first();

        return response()->json([
            'data' => $invoices->map(fn (Invoice $invoice): array => $this->serializeInvoice($invoice))->values(),
            'meta' => [
                'clinic_tax_status' => $clinic->tax_status,
                'invoice_count' => $invoices->count(),
                'total_billed_centavos' => (int) ($ledgerTotals->total_billed_centavos ?? 0),
                'total_collected_centavos' => (int) ($ledgerTotals->total_collected_centavos ?? 0),
                'total_outstanding_centavos' => (int) ($ledgerTotals->total_outstanding_centavos ?? 0),
                'pagination' => PaginationHelper::meta($paginator),
            ],
        ]);
    }

    /**
     * POST /api/v1/invoices
     * Staff-only invoice creation using clinic tax_status snapshot & exact BIR / SC-PWD centavo math.
     */
    public function store(StoreInvoiceRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may create invoices.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        $patient = Patient::query()->find($data['patient_id']);
        if ($patient === null) {
            return response()->json([
                'message' => 'Patient not found in this clinic.',
            ], Response::HTTP_NOT_FOUND);
        }

        $dentistUserId = $data['dentist_user_id'] ?? null;
        if ($dentistUserId !== null) {
            $validDentist = ClinicMembership::query()
                ->where('user_id', $dentistUserId)
                ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
                ->exists();
            if (! $validDentist) {
                return response()->json([
                    'message' => 'Selected practitioner does not belong to this clinic.',
                    'errors' => ['dentist_user_id' => ['Selected practitioner does not belong to this clinic.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $treatmentPlanId = $data['treatment_plan_id'] ?? null;
        if ($treatmentPlanId !== null) {
            $validPlan = TreatmentPlan::query()
                ->where('id', $treatmentPlanId)
                ->where('patient_id', $patient->id)
                ->exists();
            if (! $validPlan) {
                return response()->json([
                    'message' => 'Selected treatment plan was not found for this patient.',
                    'errors' => ['treatment_plan_id' => ['Selected treatment plan was not found for this patient.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $appointmentId = $data['appointment_id'] ?? null;
        if ($appointmentId !== null) {
            $validAppt = Appointment::query()
                ->where('id', $appointmentId)
                ->where('patient_id', $patient->id)
                ->exists();
            if (! $validAppt) {
                return response()->json([
                    'message' => 'Selected appointment was not found for this patient.',
                    'errors' => ['appointment_id' => ['Selected appointment was not found for this patient.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        // Validate optional item-level foreign keys within this clinic
        $itemDentistIds = collect($data['items'])->pluck('dentist_user_id')->filter()->unique()->values()->all();
        if ($itemDentistIds !== []) {
            $validCount = ClinicMembership::query()
                ->whereIn('user_id', $itemDentistIds)
                ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
                ->distinct('user_id')
                ->count('user_id');
            if ($validCount !== count($itemDentistIds)) {
                return response()->json([
                    'message' => 'One or more item practitioners do not belong to this clinic.',
                    'errors' => ['items' => ['One or more item practitioners do not belong to this clinic.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $itemProcedureIds = collect($data['items'])->pluck('procedure_id')->filter()->unique()->values()->all();
        if ($itemProcedureIds !== []) {
            $validProcCount = ClinicProcedure::query()->whereIn('id', $itemProcedureIds)->count();
            if ($validProcCount !== count($itemProcedureIds)) {
                return response()->json([
                    'message' => 'One or more selected procedures do not belong to this clinic.',
                    'errors' => ['items' => ['One or more selected procedures do not belong to this clinic.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $itemTreatmentIds = collect($data['items'])->pluck('treatment_item_id')->filter()->unique()->values()->all();
        if ($itemTreatmentIds !== []) {
            $matchedItems = TreatmentItem::query()->whereIn('id', $itemTreatmentIds)->lockForUpdate()->get();
            if ($matchedItems->count() !== count($itemTreatmentIds)) {
                return response()->json([
                    'message' => 'One or more selected treatment items do not belong to this clinic.',
                    'errors' => ['items' => ['One or more selected treatment items do not belong to this clinic.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
            if ($matchedItems->contains(static fn (TreatmentItem $ti): bool => $ti->billed_at !== null)) {
                return response()->json([
                    'message' => 'One or more selected treatment items have already been billed.',
                    'errors' => ['items' => ['One or more selected treatment items have already been billed.']],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $isSeniorOrPwd = (bool) ($data['is_senior_or_pwd'] ?? false);
        $computed = $this->calculator->calculateFromLineItems(
            items: $data['items'],
            taxStatus: $clinic->tax_status,
            isSeniorOrPwd: $isSeniorOrPwd,
        );
        $calc = $computed['calculation'];

        $status = (string) ($data['status'] ?? Invoice::STATUS_ISSUED);
        $invoiceNumber = $this->generateInvoiceNumber($clinic->id);

        $invoice = Invoice::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'treatment_plan_id' => $treatmentPlanId,
            'dentist_user_id' => $dentistUserId,
            'appointment_id' => $appointmentId,
            'invoice_number' => $invoiceNumber,
            'tax_status_snapshot' => $clinic->tax_status,
            'is_senior_or_pwd' => $isSeniorOrPwd,
            'senior_pwd_id_number' => $isSeniorOrPwd ? ($data['senior_pwd_id_number'] ?? null) : null,
            'subtotal_centavos' => $calc->subtotalCentavos,
            'vat_centavos' => $calc->vatCentavos,
            'discount_centavos' => $calc->discountCentavos,
            'total_centavos' => $calc->totalCentavos,
            'status' => $status,
            'issued_at' => $status === Invoice::STATUS_ISSUED ? now() : null,
        ]);

        $billedNow = now();
        foreach ($computed['items'] as $idx => $item) {
            $rawItem = $data['items'][$idx] ?? [];
            $itemTreatmentId = $rawItem['treatment_item_id'] ?? null;

            InvoiceItem::query()->create([
                'clinic_id' => $clinic->id,
                'invoice_id' => $invoice->id,
                'treatment_item_id' => $itemTreatmentId,
                'procedure_id' => $rawItem['procedure_id'] ?? null,
                'dentist_user_id' => $rawItem['dentist_user_id'] ?? null,
                'description' => $item['description'],
                'quantity' => $item['quantity'],
                'unit_price_centavos' => $item['unit_price_centavos'],
                'line_total_centavos' => $item['line_total_centavos'],
            ]);

            if ($itemTreatmentId !== null) {
                TreatmentItem::query()->where('id', $itemTreatmentId)->update(['billed_at' => $billedNow]);
            }
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'invoice.created',
            'auditable_type' => Invoice::class,
            'auditable_id' => $invoice->id,
            'metadata_json' => [
                'invoice_number' => $invoice->invoice_number,
                'patient_id' => $patient->id,
                'treatment_plan_id' => $invoice->treatment_plan_id,
                'dentist_user_id' => $invoice->dentist_user_id,
                'appointment_id' => $invoice->appointment_id,
                'tax_status_snapshot' => $invoice->tax_status_snapshot,
                'is_senior_or_pwd' => $invoice->is_senior_or_pwd,
                'subtotal_centavos' => $invoice->subtotal_centavos,
                'vat_centavos' => $invoice->vat_centavos,
                'discount_centavos' => $invoice->discount_centavos,
                'total_centavos' => $invoice->total_centavos,
                'status' => $invoice->status,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Invoice created successfully.',
            'invoice' => $this->serializeInvoice($invoice->load(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy'])),
        ], Response::HTTP_CREATED);
    }

    /**
     * GET /api/v1/invoices/{invoiceId}
     * Staff-only single invoice detail with line items and installment payment history.
     */
    public function show(Request $request, string $invoiceId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may view invoice details.',
            ], Response::HTTP_FORBIDDEN);
        }

        $invoice = Invoice::query()
            ->with(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy'])
            ->find($invoiceId);

        if ($invoice === null) {
            return response()->json(['message' => 'Invoice not found.'], Response::HTTP_NOT_FOUND);
        }

        return response()->json([
            'invoice' => $this->serializeInvoice($invoice),
        ]);
    }

    /**
     * POST /api/v1/invoices/{invoiceId}/payments
     * Records a full or partial installment payment and auto-transitions status to partially_paid / paid.
     */
    public function storePayment(StorePaymentRequest $request, string $invoiceId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may record invoice payments.',
            ], Response::HTTP_FORBIDDEN);
        }

        $invoice = Invoice::query()
            ->with('payments')
            ->find($invoiceId);

        if ($invoice === null) {
            return response()->json(['message' => 'Invoice not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($invoice->status === Invoice::STATUS_VOIDED) {
            return response()->json([
                'message' => 'Cannot record a payment on a voided invoice.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if ($invoice->status === Invoice::STATUS_PAID) {
            return response()->json([
                'message' => 'Invoice is already fully paid.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $request->validated();
        $currentPaidCentavos = (int) $invoice->payments->sum('amount_centavos');
        $balanceDueCentavos = max(0, $invoice->total_centavos - $currentPaidCentavos);
        $amountCentavos = (int) $data['amount_centavos'];

        if ($amountCentavos > $balanceDueCentavos) {
            return response()->json([
                'message' => 'Payment amount exceeds remaining invoice balance due.',
                'errors' => [
                    'amount_centavos' => ['Payment amount cannot exceed the remaining balance due.'],
                ],
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $paidAt = isset($data['paid_at']) ? Carbon::parse((string) $data['paid_at']) : now();

        $payment = Payment::query()->create([
            'clinic_id' => $clinic->id,
            'invoice_id' => $invoice->id,
            'recorded_by_user_id' => $user->id,
            'amount_centavos' => $amountCentavos,
            'method' => $data['method'],
            'reference_number' => $data['reference_number'] ?? null,
            'paid_at' => $paidAt,
            'notes' => $data['notes'] ?? null,
        ]);

        $newPaidCentavos = $currentPaidCentavos + $amountCentavos;
        $newBalanceDueCentavos = max(0, $invoice->total_centavos - $newPaidCentavos);
        $newStatus = $newPaidCentavos >= $invoice->total_centavos
            ? Invoice::STATUS_PAID
            : Invoice::STATUS_PARTIALLY_PAID;

        $invoice->status = $newStatus;
        if ($invoice->issued_at === null) {
            $invoice->issued_at = now();
        }
        $invoice->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'invoice.payment_recorded',
            'auditable_type' => Invoice::class,
            'auditable_id' => $invoice->id,
            'metadata_json' => [
                'invoice_number' => $invoice->invoice_number,
                'payment_id' => $payment->id,
                'amount_centavos' => $payment->amount_centavos,
                'method' => $payment->method,
                'reference_number' => $payment->reference_number,
                'amount_paid_centavos' => $newPaidCentavos,
                'balance_due_centavos' => $newBalanceDueCentavos,
                'status' => $newStatus,
            ],
            'ip_address' => $request->ip(),
        ]);

        $freshInvoice = $invoice->fresh(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy']);
        $payment->load('recordedBy');

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Payment recorded successfully.',
            'payment' => $this->serializePayment($payment),
            'invoice' => $this->serializeInvoice($freshInvoice ?? $invoice),
        ], Response::HTTP_CREATED);
    }

    /**
     * POST /api/v1/invoices/{invoiceId}/void
     * Voids an invoice with a mandatory audit reason (never hard-deletes).
     */
    public function void(VoidInvoiceRequest $request, string $invoiceId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may void invoices.',
            ], Response::HTTP_FORBIDDEN);
        }

        $invoice = Invoice::query()->find($invoiceId);
        if ($invoice === null) {
            return response()->json(['message' => 'Invoice not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($invoice->status === Invoice::STATUS_VOIDED) {
            return response()->json([
                'message' => 'Invoice is already voided.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        $data = $request->validated();
        $previousStatus = $invoice->status;

        $invoice->status = Invoice::STATUS_VOIDED;
        $invoice->void_reason = $data['void_reason'];
        $invoice->voided_at = now();
        $invoice->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'invoice.voided',
            'auditable_type' => Invoice::class,
            'auditable_id' => $invoice->id,
            'metadata_json' => [
                'invoice_number' => $invoice->invoice_number,
                'previous_status' => $previousStatus,
                'void_reason' => $invoice->void_reason,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'Invoice voided successfully.',
            'invoice' => $this->serializeInvoice($invoice->load(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy'])),
        ]);
    }

    /**
     * POST /api/v1/invoices/{invoiceId}/official-receipt
     * Issues a sequential tenant-scoped BIR Official Receipt (OR) number for a non-voided invoice.
     */
    public function issueOfficialReceipt(Request $request, string $invoiceId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! $this->hasRole($user, self::STAFF_ROLES)) {
            return response()->json([
                'message' => 'Only clinic staff may issue BIR Official Receipts.',
            ], Response::HTTP_FORBIDDEN);
        }

        $invoice = Invoice::query()
            ->with(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy'])
            ->lockForUpdate()
            ->find($invoiceId);

        if ($invoice === null) {
            return response()->json(['message' => 'Invoice not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($invoice->status === Invoice::STATUS_VOIDED) {
            return response()->json([
                'message' => 'Cannot issue an Official Receipt for a voided invoice.',
            ], Response::HTTP_UNPROCESSABLE_ENTITY);
        }

        if ($invoice->official_receipt_number !== null) {
            return response()->json([
                'message' => 'Official Receipt already issued for this invoice.',
                'official_receipt_number' => $invoice->official_receipt_number,
                'official_receipt_issued_at' => $invoice->official_receipt_issued_at?->toIso8601String(),
                'invoice' => $this->serializeInvoice($invoice),
            ]);
        }

        $orNumber = $this->generateOfficialReceiptNumber($clinic->id);
        $issuedAt = now();

        $invoice->official_receipt_number = $orNumber;
        $invoice->official_receipt_issued_at = $issuedAt;
        $invoice->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'invoice.official_receipt_issued',
            'auditable_type' => Invoice::class,
            'auditable_id' => $invoice->id,
            'metadata_json' => [
                'invoice_number' => $invoice->invoice_number,
                'official_receipt_number' => $orNumber,
                'total_centavos' => $invoice->total_centavos,
                'tax_status_snapshot' => $invoice->tax_status_snapshot,
                'is_senior_or_pwd' => $invoice->is_senior_or_pwd,
            ],
            'ip_address' => $request->ip(),
        ]);

        $clinic->forgetOverviewCache();

        return response()->json([
            'message' => 'BIR Official Receipt issued successfully.',
            'official_receipt_number' => $orNumber,
            'official_receipt_issued_at' => $issuedAt->toIso8601String(),
            'invoice' => $this->serializeInvoice($invoice),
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

    private function generateInvoiceNumber(string $clinicId): string
    {
        $year = now()->format('Y');

        do {
            $sequence = ClinicSequence::nextValue($clinicId, "invoice:{$year}");
            $candidate = sprintf('INV-%s-%04d', $year, $sequence);
        } while (Invoice::query()->where('invoice_number', $candidate)->exists());

        return $candidate;
    }

    private function generateOfficialReceiptNumber(string $clinicId): string
    {
        $year = now()->format('Y');

        do {
            $sequence = ClinicSequence::nextValue($clinicId, "or:{$year}");
            $candidate = sprintf('OR-%s-%04d', $year, $sequence);
        } while (Invoice::query()->where('official_receipt_number', $candidate)->exists());

        return $candidate;
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeInvoice(Invoice $invoice): array
    {
        $payments = $invoice->relationLoaded('payments') ? $invoice->payments : collect();
        $amountPaidCentavos = (int) $payments->sum('amount_centavos');
        $balanceDueCentavos = $invoice->status === Invoice::STATUS_VOIDED
            ? 0
            : max(0, $invoice->total_centavos - $amountPaidCentavos);

        $breakdown = $this->calculator->calculate(
            subtotalCentavos: $invoice->subtotal_centavos,
            taxStatus: $invoice->tax_status_snapshot,
            isSeniorOrPwd: $invoice->is_senior_or_pwd,
        );

        return [
            'id' => $invoice->id,
            'clinic_id' => $invoice->clinic_id,
            'patient_id' => $invoice->patient_id,
            'treatment_plan_id' => $invoice->treatment_plan_id,
            'dentist_user_id' => $invoice->dentist_user_id,
            'dentist_name' => $invoice->relationLoaded('dentist') ? $invoice->dentist?->name : null,
            'appointment_id' => $invoice->appointment_id,
            'patient' => $invoice->relationLoaded('patient') && $invoice->patient !== null
                ? [
                    'id' => $invoice->patient->id,
                    'first_name' => $invoice->patient->first_name,
                    'last_name' => $invoice->patient->last_name,
                    'phone' => $invoice->patient->phone,
                ]
                : null,
            'invoice_number' => $invoice->invoice_number,
            'official_receipt_number' => $invoice->official_receipt_number,
            'official_receipt_issued_at' => $invoice->official_receipt_issued_at?->toIso8601String(),
            'tax_status_snapshot' => $invoice->tax_status_snapshot,
            'is_senior_or_pwd' => $invoice->is_senior_or_pwd,
            'senior_pwd_id_number' => $invoice->senior_pwd_id_number,
            'subtotal_centavos' => $invoice->subtotal_centavos,
            'vatable_sales_centavos' => $breakdown->vatableSalesCentavos,
            'vat_exempt_sales_centavos' => $breakdown->vatExemptSalesCentavos,
            'less_vat_centavos' => $breakdown->lessVatCentavos,
            'vat_centavos' => $invoice->vat_centavos,
            'discount_centavos' => $invoice->discount_centavos,
            'total_centavos' => $invoice->total_centavos,
            'amount_paid_centavos' => $amountPaidCentavos,
            'balance_due_centavos' => $balanceDueCentavos,
            'status' => $invoice->status,
            'void_reason' => $invoice->void_reason,
            'issued_at' => $invoice->issued_at?->toIso8601String(),
            'voided_at' => $invoice->voided_at?->toIso8601String(),
            'created_at' => $invoice->created_at?->toIso8601String(),
            'updated_at' => $invoice->updated_at?->toIso8601String(),
            'items' => $invoice->relationLoaded('items')
                ? $invoice->items->map(static fn (InvoiceItem $item): array => [
                    'id' => $item->id,
                    'treatment_item_id' => $item->treatment_item_id,
                    'procedure_id' => $item->procedure_id,
                    'dentist_user_id' => $item->dentist_user_id,
                    'dentist_name' => $item->relationLoaded('dentist') ? $item->dentist?->name : null,
                    'description' => $item->description,
                    'quantity' => $item->quantity,
                    'unit_price_centavos' => $item->unit_price_centavos,
                    'line_total_centavos' => $item->line_total_centavos,
                ])->values()->all()
                : [],
            'payments' => $payments
                ->sortBy('paid_at')
                ->map(fn (Payment $payment): array => $this->serializePayment($payment))
                ->values()
                ->all(),
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function serializePayment(Payment $payment): array
    {
        return [
            'id' => $payment->id,
            'invoice_id' => $payment->invoice_id,
            'recorded_by_user_id' => $payment->recorded_by_user_id,
            'recorded_by_name' => $payment->relationLoaded('recordedBy') ? $payment->recordedBy?->name : null,
            'amount_centavos' => $payment->amount_centavos,
            'method' => $payment->method,
            'reference_number' => $payment->reference_number,
            'paid_at' => $payment->paid_at?->toIso8601String(),
            'notes' => $payment->notes,
            'created_at' => $payment->created_at?->toIso8601String(),
        ];
    }
}
