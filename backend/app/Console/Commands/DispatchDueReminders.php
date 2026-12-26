<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Jobs\SendPatientReminderJob;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\Reminder;
use App\Tenancy\TenantContext;
use Illuminate\Console\Command;

class DispatchDueReminders extends Command
{
    protected $signature = 'reminders:dispatch
        {--clinic= : Optional clinic slug to limit dispatch to a single tenant}
        {--limit=200 : Maximum number of due pending reminders to queue per clinic}';

    protected $description = 'Iterate clinics under PostgreSQL RLS, mark due pending reminders as queued, and dispatch SendPatientReminderJob.';

    public function handle(TenantContext $tenantContext): int
    {
        $clinicSlugOption = $this->option('clinic');
        $clinicSlug = is_string($clinicSlugOption) && trim($clinicSlugOption) !== ''
            ? strtolower(trim($clinicSlugOption))
            : null;

        $limit = max(1, min(1000, (int) $this->option('limit')));

        $clinicsQuery = Clinic::query()->orderBy('id');
        if ($clinicSlug !== null) {
            $clinicsQuery->where('slug', $clinicSlug);
        }

        $clinics = $clinicsQuery->get();

        if ($clinicSlug !== null && $clinics->isEmpty()) {
            $this->error("Clinic with slug '{$clinicSlug}' was not found.");

            return self::FAILURE;
        }

        $totalQueued = 0;

        foreach ($clinics as $clinic) {
            /** @var list<string> $queuedIds */
            $queuedIds = $tenantContext->runInTransaction($clinic, function (Clinic $clinic) use ($limit): array {
                $dueReminders = Reminder::query()
                    ->where('status', Reminder::STATUS_PENDING)
                    ->where('scheduled_for', '<=', now())
                    ->orderBy('scheduled_for')
                    ->limit($limit)
                    ->lockForUpdate()
                    ->get();

                $ids = [];

                foreach ($dueReminders as $reminder) {
                    $reminder->status = Reminder::STATUS_QUEUED;
                    $reminder->failure_reason = null;
                    $reminder->save();

                    AuditLog::query()->create([
                        'clinic_id' => $clinic->id,
                        'actor_user_id' => null,
                        'action' => 'reminder.queued',
                        'auditable_type' => Reminder::class,
                        'auditable_id' => $reminder->id,
                        'metadata_json' => [
                            'trigger' => 'scheduler',
                            'patient_id' => $reminder->patient_id,
                            'type' => $reminder->type,
                            'channel' => $reminder->channel,
                            'scheduled_for' => $reminder->scheduled_for?->toIso8601String(),
                        ],
                        'ip_address' => null,
                    ]);

                    $ids[] = $reminder->id;
                }

                return $ids;
            });

            // Dispatch after the clinic's RLS transaction has committed so Redis workers always see `queued` rows.
            foreach ($queuedIds as $reminderId) {
                SendPatientReminderJob::dispatch($clinic->id, $reminderId);
                $totalQueued++;
            }
        }

        $this->info(sprintf(
            'Scanned %d clinic(s) and queued %d due reminder(s).',
            $clinics->count(),
            $totalQueued,
        ));

        return self::SUCCESS;
    }
}
