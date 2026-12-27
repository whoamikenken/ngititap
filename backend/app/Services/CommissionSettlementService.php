<?php

declare(strict_types=1);

namespace App\Services;

use App\Http\Controllers\Api\V1\ReportsController;
use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicMembership;
use App\Models\CommissionPayout;
use App\Models\CommissionPayoutLine;
use App\Models\InAppNotification;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LabCase;
use App\Models\Payment;
use App\Models\User;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

class CommissionSettlementService
{
    /**
     * Attribute all non-voided period payments to practitioners in exact integer centavos.
     *
     * Priority order:
     * 1. Explicit `invoice_items.dentist_user_id` (line-level multi-provider proportional split)
     * 2. Explicit `invoices.dentist_user_id` (invoice-level practitioner attribution)
     * 3. Legacy appointment `LATERAL` heuristic for historical unattributed rows
     *
     * @param  list<string>  $practitionerIds
     * @return array{
     *     gross_by_practitioner: array<string, int>,
     *     unassigned_collections_centavos: int,
     *     lines_by_practitioner: array<string, list<array{
     *         payment_id: string,
     *         invoice_id: string,
     *         invoice_item_id: ?string,
     *         description: string,
     *         attributed_amount_centavos: int,
     *         attribution_source: string,
     *         paid_at: ?Carbon
     *     }>>
     * }
     */
    public function attributeCollections(
        string $clinicId,
        Carbon $periodStart,
        Carbon $periodEndExclusive,
        array $practitionerIds,
    ): array {
        /** @var array<string, int> $grossByPractitioner */
        $grossByPractitioner = [];
        /** @var array<string, list<array{payment_id: string, invoice_id: string, invoice_item_id: ?string, description: string, attributed_amount_centavos: int, attribution_source: string, paid_at: ?Carbon}>> $linesByPractitioner */
        $linesByPractitioner = [];
        $unassignedCollectionsCentavos = 0;

        $payments = Payment::query()
            ->with([
                'invoice' => static fn ($q) => $q->with('items'),
            ])
            ->whereHas('invoice', static fn ($q) => $q->where('status', '!=', Invoice::STATUS_VOIDED))
            ->where('paid_at', '>=', $periodStart)
            ->where('paid_at', '<', $periodEndExclusive)
            ->orderBy('paid_at')
            ->get();

        if ($payments->isEmpty()) {
            return [
                'gross_by_practitioner' => [],
                'unassigned_collections_centavos' => 0,
                'lines_by_practitioner' => [],
            ];
        }

        if ($practitionerIds === []) {
            return [
                'gross_by_practitioner' => [],
                'unassigned_collections_centavos' => (int) $payments->sum('amount_centavos'),
                'lines_by_practitioner' => [],
            ];
        }

        $practitionerLookup = array_fill_keys($practitionerIds, true);
        $fallbackPaymentIds = [];

        foreach ($payments as $payment) {
            $invoice = $payment->invoice;
            if ($invoice === null) {
                continue;
            }

            $amountCentavos = (int) $payment->amount_centavos;
            if ($amountCentavos <= 0) {
                continue;
            }

            $items = $invoice->relationLoaded('items') ? $invoice->items : collect();
            $hasExplicitItemDentist = $items->contains(
                static fn (InvoiceItem $item): bool => $item->dentist_user_id !== null
                    && isset($practitionerLookup[$item->dentist_user_id])
            );
            $invoiceDentistId = ($invoice->dentist_user_id !== null && isset($practitionerLookup[$invoice->dentist_user_id]))
                ? $invoice->dentist_user_id
                : null;

            if (! $hasExplicitItemDentist && $invoiceDentistId === null) {
                $fallbackPaymentIds[] = $payment->id;

                continue;
            }

            if (! $hasExplicitItemDentist && $invoiceDentistId !== null) {
                $grossByPractitioner[$invoiceDentistId] = ($grossByPractitioner[$invoiceDentistId] ?? 0) + $amountCentavos;
                $linesByPractitioner[$invoiceDentistId][] = [
                    'payment_id' => $payment->id,
                    'invoice_id' => $invoice->id,
                    'invoice_item_id' => null,
                    'description' => sprintf('Invoice %s (%s)', $invoice->invoice_number, strtoupper($payment->method)),
                    'attributed_amount_centavos' => $amountCentavos,
                    'attribution_source' => CommissionPayoutLine::SOURCE_EXPLICIT_INVOICE,
                    'paid_at' => $payment->paid_at,
                ];

                continue;
            }

            // Explicit item-level attribution: allocate payment proportionally across line items with exact centavo conservation
            $itemsList = $items->values()->all();
            $weights = array_map(
                static fn (InvoiceItem $item): int => max(0, (int) $item->line_total_centavos),
                $itemsList
            );
            $allocations = $this->allocateProportionally($amountCentavos, $weights);

            foreach ($itemsList as $index => $item) {
                $share = $allocations[$index] ?? 0;
                if ($share <= 0) {
                    continue;
                }

                $targetDentistId = null;
                $source = CommissionPayoutLine::SOURCE_EXPLICIT_ITEM;

                if ($item->dentist_user_id !== null && isset($practitionerLookup[$item->dentist_user_id])) {
                    $targetDentistId = $item->dentist_user_id;
                    $source = CommissionPayoutLine::SOURCE_EXPLICIT_ITEM;
                } elseif ($invoiceDentistId !== null) {
                    $targetDentistId = $invoiceDentistId;
                    $source = CommissionPayoutLine::SOURCE_EXPLICIT_INVOICE;
                }

                if ($targetDentistId === null) {
                    $unassignedCollectionsCentavos += $share;

                    continue;
                }

                $grossByPractitioner[$targetDentistId] = ($grossByPractitioner[$targetDentistId] ?? 0) + $share;
                $linesByPractitioner[$targetDentistId][] = [
                    'payment_id' => $payment->id,
                    'invoice_id' => $invoice->id,
                    'invoice_item_id' => $item->id,
                    'description' => mb_substr(sprintf('%s — %s', $invoice->invoice_number, $item->description), 0, 255),
                    'attributed_amount_centavos' => $share,
                    'attribution_source' => $source,
                    'paid_at' => $payment->paid_at,
                ];
            }
        }

        // Legacy appointment LATERAL fallback for unattributed historical payments
        if ($fallbackPaymentIds !== []) {
            $practitionerUuidArray = '{'.implode(',', $practitionerIds).'}';
            $paymentUuidArray = '{'.implode(',', $fallbackPaymentIds).'}';
            $periodStartIso = $periodStart->toIso8601String();
            $periodEndIso = $periodEndExclusive->toIso8601String();

            $fallbackRows = DB::select(
                <<<'SQL'
                SELECT
                    p.id AS payment_id,
                    p.invoice_id AS invoice_id,
                    p.amount_centavos AS amount_centavos,
                    p.method AS payment_method,
                    p.paid_at AS paid_at,
                    i.invoice_number AS invoice_number,
                    attr.dentist_user_id AS attributed_dentist_id
                FROM payments p
                INNER JOIN invoices i
                    ON i.id = p.invoice_id
                    AND i.clinic_id = p.clinic_id
                LEFT JOIN LATERAL (
                    SELECT a.dentist_user_id
                    FROM appointments a
                    WHERE a.clinic_id = p.clinic_id
                      AND a.deleted_at IS NULL
                      AND a.patient_id = i.patient_id
                      AND a.dentist_user_id = ANY(?::uuid[])
                      AND a.status NOT IN (?, ?)
                    ORDER BY
                        CASE
                            WHEN a.status = ?
                                 AND a.scheduled_start <= ((DATE_TRUNC('day', COALESCE(p.paid_at, i.issued_at, i.created_at, ?::timestamptz) AT TIME ZONE 'UTC') + INTERVAL '1 day' - INTERVAL '1 microsecond') AT TIME ZONE 'UTC')
                                THEN 1
                            WHEN a.status = ?
                                 AND a.scheduled_start >= ?::timestamptz
                                 AND a.scheduled_start < ?::timestamptz
                                THEN 2
                            WHEN a.status = ?
                                THEN 3
                            WHEN a.scheduled_start >= ?::timestamptz
                                 AND a.scheduled_start < ?::timestamptz
                                THEN 4
                            ELSE 5
                        END ASC,
                        CASE
                            WHEN a.status = ?
                                 AND NOT (a.scheduled_start <= ((DATE_TRUNC('day', COALESCE(p.paid_at, i.issued_at, i.created_at, ?::timestamptz) AT TIME ZONE 'UTC') + INTERVAL '1 day' - INTERVAL '1 microsecond') AT TIME ZONE 'UTC'))
                                 AND a.scheduled_start >= ?::timestamptz
                                 AND a.scheduled_start < ?::timestamptz
                                THEN EXTRACT(EPOCH FROM a.scheduled_start)
                            ELSE -EXTRACT(EPOCH FROM a.scheduled_start)
                        END ASC
                    LIMIT 1
                ) attr ON TRUE
                WHERE p.clinic_id = ?
                  AND p.id = ANY(?::uuid[])
                  AND i.status != ?
                ORDER BY p.paid_at ASC
                SQL,
                [
                    $practitionerUuidArray,
                    Appointment::STATUS_CANCELLED,
                    Appointment::STATUS_NO_SHOW,
                    Appointment::STATUS_COMPLETED,
                    $periodStartIso,
                    Appointment::STATUS_COMPLETED,
                    $periodStartIso,
                    $periodEndIso,
                    Appointment::STATUS_COMPLETED,
                    $periodStartIso,
                    $periodEndIso,
                    Appointment::STATUS_COMPLETED,
                    $periodStartIso,
                    $periodStartIso,
                    $periodEndIso,
                    $clinicId,
                    $paymentUuidArray,
                    Invoice::STATUS_VOIDED,
                ]
            );

            foreach ($fallbackRows as $row) {
                $amount = (int) $row->amount_centavos;
                if ($row->attributed_dentist_id === null) {
                    $unassignedCollectionsCentavos += $amount;

                    continue;
                }

                $dentistId = (string) $row->attributed_dentist_id;
                $grossByPractitioner[$dentistId] = ($grossByPractitioner[$dentistId] ?? 0) + $amount;
                $linesByPractitioner[$dentistId][] = [
                    'payment_id' => (string) $row->payment_id,
                    'invoice_id' => (string) $row->invoice_id,
                    'invoice_item_id' => null,
                    'description' => sprintf('Invoice %s (%s)', (string) $row->invoice_number, strtoupper((string) $row->payment_method)),
                    'attributed_amount_centavos' => $amount,
                    'attribution_source' => CommissionPayoutLine::SOURCE_LEGACY_APPOINTMENT,
                    'paid_at' => $row->paid_at !== null ? Carbon::parse((string) $row->paid_at) : null,
                ];
            }
        }

        return [
            'gross_by_practitioner' => $grossByPractitioner,
            'unassigned_collections_centavos' => $unassignedCollectionsCentavos,
            'lines_by_practitioner' => $linesByPractitioner,
        ];
    }

    /**
     * Create a draft commission payout snapshot for a practitioner and date period.
     *
     * @param  array{
     *     dentist_user_id: string,
     *     period_start: string,
     *     period_end: string,
     *     deduct_lab_fees?: bool,
     *     lab_fee_deduction_centavos?: ?int,
     *     notes?: ?string
     * }  $payload
     */
    public function createDraft(
        Clinic $clinic,
        User $actor,
        array $payload,
        ?string $ipAddress = null,
    ): CommissionPayout {
        $dentistUserId = (string) $payload['dentist_user_id'];

        $membership = ClinicMembership::query()
            ->with('user:id,name')
            ->where('user_id', $dentistUserId)
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->first();

        if ($membership === null) {
            throw ValidationException::withMessages([
                'dentist_user_id' => ['Selected practitioner does not belong to this clinic.'],
            ]);
        }

        $periodStartDate = Carbon::createFromFormat('!Y-m-d', (string) $payload['period_start'], 'UTC');
        $periodEndDate = Carbon::createFromFormat('!Y-m-d', (string) $payload['period_end'], 'UTC');
        if ($periodStartDate === false || $periodEndDate === false || $periodStartDate->gt($periodEndDate)) {
            throw ValidationException::withMessages([
                'period_end' => ['The period end date must be on or after the period start date.'],
            ]);
        }

        // Prevent duplicate locked (finalized or paid) settlement for the exact same dentist + period
        $alreadyLocked = CommissionPayout::query()
            ->where('dentist_user_id', $dentistUserId)
            ->whereDate('period_start', $periodStartDate->toDateString())
            ->whereDate('period_end', $periodEndDate->toDateString())
            ->whereIn('status', [CommissionPayout::STATUS_FINALIZED, CommissionPayout::STATUS_PAID])
            ->exists();

        if ($alreadyLocked) {
            throw ValidationException::withMessages([
                'period_start' => ['A finalized or paid commission settlement already exists for this practitioner and period.'],
            ]);
        }

        $allPractitionerIds = ClinicMembership::query()
            ->whereIn('role', ClinicMembership::PRACTITIONER_ROLES)
            ->pluck('user_id')
            ->map(static fn (mixed $id): string => (string) $id)
            ->values()
            ->all();

        $periodStart = $periodStartDate->copy()->startOfDay();
        $periodEndExclusive = $periodEndDate->copy()->addDay()->startOfDay();

        $attributed = $this->attributeCollections(
            clinicId: $clinic->id,
            periodStart: $periodStart,
            periodEndExclusive: $periodEndExclusive,
            practitionerIds: $allPractitionerIds,
        );

        $grossCentavos = (int) ($attributed['gross_by_practitioner'][$dentistUserId] ?? 0);
        $lines = $attributed['lines_by_practitioner'][$dentistUserId] ?? [];

        $labFeeDeductionCentavos = 0;
        if (array_key_exists('lab_fee_deduction_centavos', $payload) && $payload['lab_fee_deduction_centavos'] !== null) {
            $labFeeDeductionCentavos = max(0, (int) $payload['lab_fee_deduction_centavos']);
        } elseif ((bool) ($payload['deduct_lab_fees'] ?? false)) {
            $labFeeDeductionCentavos = (int) (LabCase::query()
                ->where('dentist_user_id', $dentistUserId)
                ->where('status', '!=', LabCase::STATUS_CANCELLED)
                ->whereRaw('COALESCE(delivered_at, received_at, sent_at, created_at) >= ? AND COALESCE(delivered_at, received_at, sent_at, created_at) < ?', [
                    $periodStart,
                    $periodEndExclusive,
                ])
                ->sum('lab_fee_centavos') ?? 0);
        }

        $rateBps = (int) ($membership->commission_rate_bps ?? 0);
        $netCommissionableCentavos = max(0, $grossCentavos - $labFeeDeductionCentavos);
        $commissionCentavos = ReportsController::calculateCommissionCentavos($netCommissionableCentavos, $rateBps);

        $payout = CommissionPayout::query()->create([
            'clinic_id' => $clinic->id,
            'dentist_user_id' => $dentistUserId,
            'period_start' => $periodStartDate->toDateString(),
            'period_end' => $periodEndDate->toDateString(),
            'commission_rate_bps_snapshot' => $rateBps,
            'gross_collections_centavos' => $grossCentavos,
            'lab_fee_deduction_centavos' => $labFeeDeductionCentavos,
            'commission_centavos' => $commissionCentavos,
            'status' => CommissionPayout::STATUS_DRAFT,
            'notes' => $payload['notes'] ?? null,
        ]);

        foreach ($lines as $line) {
            CommissionPayoutLine::query()->create([
                'clinic_id' => $clinic->id,
                'commission_payout_id' => $payout->id,
                'payment_id' => $line['payment_id'],
                'invoice_id' => $line['invoice_id'],
                'invoice_item_id' => $line['invoice_item_id'],
                'description' => $line['description'],
                'attributed_amount_centavos' => $line['attributed_amount_centavos'],
                'attribution_source' => $line['attribution_source'],
                'paid_at' => $line['paid_at'],
            ]);
        }

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'commission_payout.created',
            'auditable_type' => CommissionPayout::class,
            'auditable_id' => $payout->id,
            'metadata_json' => [
                'dentist_user_id' => $dentistUserId,
                'period_start' => $periodStartDate->toDateString(),
                'period_end' => $periodEndDate->toDateString(),
                'commission_rate_bps_snapshot' => $rateBps,
                'gross_collections_centavos' => $grossCentavos,
                'lab_fee_deduction_centavos' => $labFeeDeductionCentavos,
                'commission_centavos' => $commissionCentavos,
                'line_count' => count($lines),
            ],
            'ip_address' => $ipAddress,
        ]);

        return $payout->load(['dentist:id,name', 'finalizedBy:id,name', 'lines']);
    }

    /**
     * Lock a draft commission payout as finalized (immutable snapshot) and notify the practitioner.
     */
    public function finalize(
        Clinic $clinic,
        User $actor,
        CommissionPayout $payout,
        ?string $ipAddress = null,
    ): CommissionPayout {
        if ($payout->status !== CommissionPayout::STATUS_DRAFT) {
            throw ValidationException::withMessages([
                'status' => ['Only draft commission payouts can be finalized.'],
            ]);
        }

        $payout->status = CommissionPayout::STATUS_FINALIZED;
        $payout->finalized_at = now();
        $payout->finalized_by_user_id = $actor->id;
        $payout->save();

        $formattedAmount = $this->formatPhp($payout->commission_centavos);
        $periodLabel = sprintf(
            '%s to %s',
            $payout->period_start?->toDateString() ?? '',
            $payout->period_end?->toDateString() ?? '',
        );

        InAppNotification::query()->create([
            'clinic_id' => $clinic->id,
            'user_id' => $payout->dentist_user_id,
            'title' => 'Commission Statement Finalized',
            'body' => "Your commission statement for {$periodLabel} ({$formattedAmount}) has been finalized and locked.",
            'category' => InAppNotification::CATEGORY_SYSTEM,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'commission_payout.finalized',
            'auditable_type' => CommissionPayout::class,
            'auditable_id' => $payout->id,
            'metadata_json' => [
                'dentist_user_id' => $payout->dentist_user_id,
                'period_start' => $payout->period_start?->toDateString(),
                'period_end' => $payout->period_end?->toDateString(),
                'commission_rate_bps_snapshot' => $payout->commission_rate_bps_snapshot,
                'commission_centavos' => $payout->commission_centavos,
            ],
            'ip_address' => $ipAddress,
        ]);

        return $payout->load(['dentist:id,name', 'finalizedBy:id,name', 'lines']);
    }

    /**
     * Mark a finalized commission payout as paid with timestamp and payment reference.
     *
     * @param  array{paid_at?: ?string, payment_reference?: ?string, notes?: ?string}  $payload
     */
    public function markPaid(
        Clinic $clinic,
        User $actor,
        CommissionPayout $payout,
        array $payload,
        ?string $ipAddress = null,
    ): CommissionPayout {
        if ($payout->status !== CommissionPayout::STATUS_FINALIZED) {
            throw ValidationException::withMessages([
                'status' => ['Only finalized commission payouts can be marked as paid.'],
            ]);
        }

        $payout->status = CommissionPayout::STATUS_PAID;
        $payout->paid_at = isset($payload['paid_at']) && $payload['paid_at'] !== null
            ? Carbon::parse((string) $payload['paid_at'])
            : now();
        $payout->payment_reference = $payload['payment_reference'] ?? $payout->payment_reference;
        if (array_key_exists('notes', $payload) && $payload['notes'] !== null) {
            $payout->notes = $payload['notes'];
        }
        $payout->save();

        $formattedAmount = $this->formatPhp($payout->commission_centavos);
        $periodLabel = sprintf(
            '%s to %s',
            $payout->period_start?->toDateString() ?? '',
            $payout->period_end?->toDateString() ?? '',
        );

        InAppNotification::query()->create([
            'clinic_id' => $clinic->id,
            'user_id' => $payout->dentist_user_id,
            'title' => 'Commission Payout Marked Paid',
            'body' => "Your commission payout for {$periodLabel} ({$formattedAmount}) has been disbursed.",
            'category' => InAppNotification::CATEGORY_SYSTEM,
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $actor->id,
            'action' => 'commission_payout.paid',
            'auditable_type' => CommissionPayout::class,
            'auditable_id' => $payout->id,
            'metadata_json' => [
                'dentist_user_id' => $payout->dentist_user_id,
                'commission_centavos' => $payout->commission_centavos,
                'paid_at' => $payout->paid_at?->toIso8601String(),
                'payment_reference' => $payout->payment_reference,
            ],
            'ip_address' => $ipAddress,
        ]);

        return $payout->load(['dentist:id,name', 'finalizedBy:id,name', 'lines']);
    }

    /**
     * Largest-remainder exact integer centavo proportional allocation.
     * Guarantees sum($result) === $totalCentavos with zero rounding drift.
     *
     * @param  list<int>  $weights
     * @return list<int>
     */
    private function allocateProportionally(int $totalCentavos, array $weights): array
    {
        $count = count($weights);
        if ($count === 0) {
            return [];
        }

        $totalWeight = array_sum($weights);
        if ($totalWeight <= 0) {
            // Equal split if all weights are zero
            $base = intdiv($totalCentavos, $count);
            $rem = $totalCentavos % $count;
            $shares = [];
            for ($i = 0; $i < $count; $i++) {
                $shares[] = $base + ($i < $rem ? 1 : 0);
            }

            return $shares;
        }

        $shares = [];
        $remainders = [];
        $allocated = 0;

        foreach ($weights as $idx => $weight) {
            $numerator = $totalCentavos * $weight;
            $floorShare = intdiv($numerator, $totalWeight);
            $shares[$idx] = $floorShare;
            $remainders[$idx] = $numerator % $totalWeight;
            $allocated += $floorShare;
        }

        $leftover = $totalCentavos - $allocated;
        if ($leftover > 0) {
            arsort($remainders);
            foreach (array_keys($remainders) as $idx) {
                if ($leftover <= 0) {
                    break;
                }
                $shares[$idx]++;
                $leftover--;
            }
        }

        ksort($shares);

        return array_values($shares);
    }

    private function formatPhp(int $centavos): string
    {
        $pesos = intdiv(abs($centavos), 100);
        $rem = abs($centavos) % 100;

        return sprintf('%sPHP %s.%02d', $centavos < 0 ? '-' : '', number_format($pesos), $rem);
    }
}
