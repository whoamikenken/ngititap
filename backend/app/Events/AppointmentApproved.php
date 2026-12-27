<?php

declare(strict_types=1);

namespace App\Events;

use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;

class AppointmentApproved
{
    use Dispatchable;
    use SerializesModels;

    public function __construct(
        public readonly string $clinicId,
        public readonly string $appointmentId,
        public readonly string $patientId,
        public readonly ?string $approvedByUserId = null,
    ) {}
}
