<?php

declare(strict_types=1);

namespace App\Services\Billing;

use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\ClinicProcedure;
use App\Models\ClinicSequence;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\TreatmentItem;
use App\Models\TreatmentPlan;
use App\Models\User;
use App\Services\PhilippineBillingCalculator;
use Illuminate\Validation\ValidationException;

class CreateInvoiceFromTreatmentPlanAction
{
    public function __construct(
        private readonly PhilippineBillingCalculator $calculator,
    ) {}

    /**
     * Atomically convert unbilled treatment plan items into a BIR/SC-PWD invoice,
     * stamping `billed_at` on each item to prevent double-billing.
     *
     * @param  array{
     *     item_ids?: list<string>,
     *     dentist_user_id?: ?string,
     *     appointment_id?: ?string,
     *     is_senior_or_pwd?: bool,
     *     senior_pwd_id_number?: ?string,
     *     status?: string
     * }  $payload
     * @return array{invoice: Invoice, treatment_plan: TreatmentPlan, billed_item_ids: list<string>}
     */
    public function execute(
        Clinic $clinic,
        User $actor,
        TreatmentPlan $plan,
        array $payload,
        ?string $ipAddress = null,
    ): array {
        if ($plan->status === TreatmentPlan::STATUS_CANCELLED) {
            throw ValidationException::withMessages([
                'treatment_plan' => ['Cannot create an invoice from a cancelled treatment plan.'],
            ]);
        }

        $requestedItemIds = $payload['item_ids'] ?? null;

        $itemsQuery = TreatmentItem::query()
            ->where('treatment_plan_id', $plan->id)
            ->orderBy('phase_number')
            ->orderBy('sort_order')
            ->lockForUpdate();

        if (is_array($requestedItemIds) && $requestedItemIds !== []) {
            $itemsQuery->whereIn('id', $requestedItemIds);
            $selectedItems = $itemsQuery->get();

            if ($selectedItems->count() !== count($requestedItemIds)) {
                throw ValidationException::withMessages([
                    'item_ids' => ['One or more selected treatment items do not belong to this treatment plan.'],
                ]);
            }

            $cancelled = $selectedItems->first(
                static fn (TreatmentItem $item): bool => $item->status === TreatmentItem::STATUS_CANCELLED
            );
            if ($cancelled !== null) {
                throw ValidationException::withMessages([
                    'item_ids' => ['Cancelled treatment items cannot be billed.'],
                ]);
            }

            $alreadyBilled = $selectedItems->first(
                static fn (TreatmentItem $item): bool => $item->billed_at !== null
            );
            if ($alreadyBilled !== null) {
                throw ValidationException::withMessages([
                    'item_ids' => ['One or more selected treatment items have already been billed.'],
                ]);
            }
        } else {
            $selectedItems = $itemsQuery
                ->where('status', TreatmentItem::STATUS_COMPLETED)
                ->whereNull('billed_at')
                ->get();

            if ($selectedItems->isEmpty()) {
                throw ValidationException::withMessages([
                    'item_ids' => ['No unbilled completed treatment items found to invoice.'],
                ]);
            }
        }

        $dentistUserId = $this->resolveDentistUserId($plan, $payload['dentist_user_id'] ?? null);
        $appointmentId = $this->resolveAppointmentId($plan, $payload['appointment_id'] ?? null);

        // Match optional clinic procedure catalog entries by procedure_code
        $codes = $selectedItems
            ->pluck('procedure_code')
            ->filter(static fn (mixed $code): bool => is_string($code) && trim($code) !== '')
            ->map(static fn (string $code): string => strtoupper(trim($code)))
            ->unique()
            ->values()
            ->all();

        /** @var array<string, string> $procedureIdByCode */
        $procedureIdByCode = [];
        if ($codes !== []) {
            $procedures = ClinicProcedure::query()
                ->whereNotNull('code')
                ->get(['id', 'code']);

            foreach ($procedures as $procedure) {
                if ($procedure->code !== null) {
                    $procedureIdByCode[strtoupper(trim($procedure->code))] = $procedure->id;
                }
            }
        }

        $calculatorInput = $selectedItems->map(static function (TreatmentItem $item): array {
            $label = $item->tooth_fdi !== null
                ? sprintf('%s (Tooth #%d)', $item->description, $item->tooth_fdi)
                : $item->description;

            return [
                'description' => mb_substr($label, 0, 255),
                'quantity' => 1,
                'unit_price_centavos' => max(0, (int) $item->estimated_cost_centavos),
            ];
        })->values()->all();

        $isSeniorOrPwd = (bool) ($payload['is_senior_or_pwd'] ?? false);
        $computed = $this->calculator->calculateFromLineItems(
            items: $calculatorInput,
            taxStatus: $clinic->tax_status,
            isSeniorOrPwd: $isSeniorOrPwd,
        );
        $calc = $computed['calculation'];

        $status = (string) ($payload['status'] ?? Invoice::STATUS_ISSUED);
        $invoiceNumber = self::generateInvoiceNumber($clinic->id);
        $billedNow = now();

        $invoice = Invoice::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $plan->patient_id,
            'treatment_plan_id' => $plan->id,
            'dentist_user_id' => $dentistUserId,
            'appointment_id' => $appointmentId,
            'invoice_number' => $invoiceNumber,
            'tax_status_snapshot' => $clinic->tax_status,
            'is_senior_or_pwd' => $isSeniorOrPwd,
            'senior_pwd_id_number' => $isSeniorOrPwd ? ($payload['senior_pwd_id_number'] ?? null) : null,
            'subtotal_centavos' => $calc->subtotalCentavos,
            'vat_centavos' => $calc->vatCentavos,
            'discount_centavos' => $calc->discountCentavos,
            'total_centavos' => $calc->totalCentavos,
            'status' => $status,
            'issued_at' => $status === Invoice::STATUS_ISSUED ? $billedNow : null,
        ]);

        $billedItemIds = [];
        foreach ($selectedItems->values() as $idx => $treatmentItem) {
            $computedItem = $computed['items'][$idx];
            $normalizedCode = $treatmentItem->procedure_code !== null
                ? strtoupper(trim($treatmentItem->procedure_code))
                : null;
            $procedureId = $normalizedCode !== null ? ($procedureIdByCode[$normalizedCode] ?? null) : null;

            InvoiceItem::query()->create([
                'clinic_id' => $clinic->id,
                'invoice_id' => $invoice->id,
                'treatment_item_id' => $treatmentItem->id,
                'procedure_id' => $procedureId,
                'dentist_user_id' => $dentistUserId,
                'description' => $computedItem['description'],
                'quantity' => $computedItem['quantity'],
                'unit_price_centavos' => $computedItem['unit_price_centavos'],
                'line_total_centavos' => $computedItem['line_total_centavos'],
            ]);

            $treatmentItem->billed_at = $billedNow;
            $treatmentItem->save();
            $billedItemIds[] = $treatmentItem->id;
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'invoice.created_from_treatment_plan',
            'auditable_type' => Invoice::class,
            'auditable_id' => $invoice->id,
            'metadata_json' => [
                'invoice_number' => $invoice->invoice_number,
                'patient_id' => $plan->patient_id,
                'treatment_plan_id' => $plan->id,
                'dentist_user_id' => $dentistUserId,
                'billed_treatment_item_ids' => $billedItemIds,
                'subtotal_centavos' => $invoice->subtotal_centavos,
                'vat_centavos' => $invoice->vat_centavos,
                'discount_centavos' => $invoice->discount_centavos,
                'total_centavos' => $invoice->total_centavos,
                'status' => $invoice->status,
            ],
            'ip_address' => $ipAddress,
        ]);

        $clinic->forgetOverviewCache();

        $invoice->load(['patient', 'dentist:id,name', 'items.dentist:id,name', 'payments.recordedBy']);
        $plan->load(['createdBy:id,name', 'items']);

        return [
            'invoice' => $invoice,
            'treatment_plan' => $plan,
            'billed_item_ids' => $billedItemIds,
        ];
    }

    public static function generateInvoiceNumber(string $clinicId): string
    {
        $year = now()->format('Y');

        do {
            $sequence = ClinicSequence::nextValue($clinicId, "invoice:{$year}");
            $candidate = sprintf('INV-%s-%04d', $year, $sequence);
        } while (Invoice::query()->where('invoice_number', $candidate)->exists());

        return $candidate;
    }

    private function resolveDentistUserId(TreatmentPlan $plan, ?string $requestedDentistId): ?string
    {
        if ($requestedDentistId !== null && $requestedDentistId !== '') {
            $valid = ClinicMembership::query()
                ->where('user_id', $requestedDentistId)
                ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
                ->exists();

            if (! $valid) {
                throw ValidationException::withMessages([
                    'dentist_user_id' => ['Selected practitioner does not belong to this clinic.'],
                ]);
            }

            return $requestedDentistId;
        }

        $planAuthorIsPractitioner = ClinicMembership::query()
            ->where('user_id', $plan->created_by_user_id)
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->exists();

        return $planAuthorIsPractitioner ? $plan->created_by_user_id : null;
    }

    private function resolveAppointmentId(TreatmentPlan $plan, ?string $requestedAppointmentId): ?string
    {
        if ($requestedAppointmentId === null || $requestedAppointmentId === '') {
            return null;
        }

        $exists = Appointment::query()
            ->where('id', $requestedAppointmentId)
            ->where('patient_id', $plan->patient_id)
            ->exists();

        if (! $exists) {
            throw ValidationException::withMessages([
                'appointment_id' => ['Selected appointment was not found for this patient in this clinic.'],
            ]);
        }

        return $requestedAppointmentId;
    }
}
