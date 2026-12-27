<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Models\User;
use App\Support\PhoneNormalizer;
use App\Tenancy\TenantContext;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ClinicProvisioningService
{
    public const DEFAULT_OWNER_PASSWORD = 'password';

    /**
     * Default patient caps by subscription plan tier.
     *
     * @var array<string, int>
     */
    private const PLAN_PATIENT_CAPS = [
        'reverse_trial' => 50,
        'free_capped' => 50,
        'solo' => 500,
        'clinic' => 2500,
        'pro' => 100000,
    ];

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * Validate and atomically provision a new dental clinic tenant, its default
     * landing configuration, owner user account (reusing an existing user if the
     * email is already registered), owner clinic membership, and initial audit log
     * within a single PostgreSQL transaction respecting FORCE ROW LEVEL SECURITY.
     *
     * @param  array{
     *     slug: string,
     *     name: string,
     *     owner_email: string,
     *     owner_password?: ?string,
     *     owner_name?: ?string,
     *     owner_phone?: ?string,
     *     tax_status?: ?string,
     *     default_tooth_notation?: ?string,
     *     plan_tier?: ?string,
     *     patient_cap?: ?int,
     *     template?: ?string,
     *     actor_ip?: ?string,
     * }  $input
     * @return array{
     *     clinic: Clinic,
     *     owner: User,
     *     membership: ClinicMembership,
     *     landing_config: ClinicLandingConfig,
     *     owner_created: bool,
     * }
     *
     * @throws ValidationException
     */
    public function provision(array $input, ?string $connection = null): array
    {
        $slug = strtolower(trim((string) ($input['slug'] ?? '')));
        $name = trim((string) ($input['name'] ?? ''));
        $rawOwnerEmail = strtolower(trim((string) ($input['owner_email'] ?? '')));
        $ownerEmail = $rawOwnerEmail !== ''
            ? $rawOwnerEmail
            : ($slug !== '' ? "admin@{$slug}.com" : '');
        $ownerName = trim((string) ($input['owner_name'] ?? ''));
        $rawOwnerPassword = isset($input['owner_password']) && (string) $input['owner_password'] !== ''
            ? (string) $input['owner_password']
            : null;
        $rawOwnerPhone = isset($input['owner_phone']) && trim((string) $input['owner_phone']) !== ''
            ? trim((string) $input['owner_phone'])
            : null;
        $normalizedPhone = $rawOwnerPhone !== null ? PhoneNormalizer::normalizePh($rawOwnerPhone) : null;

        $db = DB::connection($connection);
        $connectionName = $db->getName();
        $uniqueClinicsTable = $connection !== null ? "{$connection}.clinics" : 'clinics';

        $existingOwner = $ownerEmail !== ''
            ? User::on($connectionName)->where('email', $ownerEmail)->first()
            : null;

        $ownerPassword = $rawOwnerPassword ?? ($existingOwner === null ? self::DEFAULT_OWNER_PASSWORD : null);

        $data = [
            'slug' => $slug,
            'name' => $name,
            'owner_email' => $ownerEmail,
            'owner_name' => $ownerName !== '' ? $ownerName : ($existingOwner?->name ?? ($name !== '' ? "{$name} Admin" : '')),
            'owner_password' => $ownerPassword,
            'owner_phone' => $rawOwnerPhone,
            'tax_status' => (string) ($input['tax_status'] ?? 'non_vat'),
            'default_tooth_notation' => (string) ($input['default_tooth_notation'] ?? 'fdi'),
            'plan_tier' => (string) ($input['plan_tier'] ?? 'reverse_trial'),
            'patient_cap' => $input['patient_cap'] ?? null,
            'template' => (string) ($input['template'] ?? 'family_general'),
        ];

        $validator = Validator::make($data, [
            'slug' => [
                'required',
                'string',
                'max:63',
                'regex:'.TenantContext::SLUG_REGEX,
                Rule::notIn(TenantContext::RESERVED_SUBDOMAINS),
                Rule::unique($uniqueClinicsTable, 'slug'),
            ],
            'name' => ['required', 'string', 'min:2', 'max:160'],
            'owner_email' => ['required', 'string', 'email', 'max:255'],
            'owner_name' => ['required', 'string', 'min:2', 'max:160'],
            'owner_password' => $existingOwner === null
                ? ['required', 'string', 'min:8']
                : ['nullable', 'string', 'min:8'],
            'owner_phone' => ['nullable', 'string', 'max:32'],
            'tax_status' => ['required', 'string', Rule::in(['non_vat', 'vat_registered'])],
            'default_tooth_notation' => ['required', 'string', Rule::in(['fdi', 'universal', 'palmer'])],
            'plan_tier' => ['required', 'string', Rule::in(array_keys(self::PLAN_PATIENT_CAPS))],
            'patient_cap' => ['nullable', 'integer', 'min:1'],
            'template' => ['required', 'string', Rule::in(ClinicLandingConfig::ALLOWED_TEMPLATES)],
        ], [
            'slug.regex' => 'The clinic slug must be a valid DNS label (1–63 lowercase letters, digits, or internal hyphens).',
            'slug.not_in' => 'The clinic slug is a reserved platform subdomain and cannot be used.',
            'slug.unique' => 'A clinic with this slug already exists.',
        ]);

        $validator->after(function ($validator) use ($rawOwnerPhone, $normalizedPhone): void {
            if ($rawOwnerPhone !== null && $normalizedPhone === null) {
                $validator->errors()->add(
                    'owner_phone',
                    'The owner phone must be a valid Philippine mobile number (+639XXXXXXXXX or 09XXXXXXXXX).',
                );
            }
        });

        $validated = $validator->validate();

        $planTier = (string) $validated['plan_tier'];
        $patientCap = isset($validated['patient_cap'])
            ? (int) $validated['patient_cap']
            : self::PLAN_PATIENT_CAPS[$planTier];
        $trialEndsAt = $planTier === 'reverse_trial' ? now()->addDays(14) : null;
        $actorIp = isset($input['actor_ip']) && is_string($input['actor_ip']) && $input['actor_ip'] !== ''
            ? $input['actor_ip']
            : '127.0.0.1';

        $previousClinic = $this->tenantContext->clinic();

        try {
            return $db->transaction(function () use (
                $db,
                $connectionName,
                $validated,
                $normalizedPhone,
                $planTier,
                $patientCap,
                $trialEndsAt,
                $actorIp,
            ): array {
                $clinic = Clinic::on($connectionName)->create([
                    'slug' => $validated['slug'],
                    'name' => $validated['name'],
                    'tax_status' => $validated['tax_status'],
                    'default_tooth_notation' => $validated['default_tooth_notation'],
                    'plan_tier' => $planTier,
                    'trial_ends_at' => $trialEndsAt,
                    'patient_cap' => $patientCap,
                ]);

                // Bind transaction-local PostgreSQL RLS context to the newly created clinic
                $this->tenantContext->set($clinic);
                if ($db->getDriverName() === 'pgsql') {
                    $db->selectOne("SELECT set_config('app.current_clinic_id', ?, true)", [$clinic->id]);
                }

                $owner = User::on($connectionName)
                    ->where('email', $validated['owner_email'])
                    ->first();

                $ownerCreated = false;
                if ($owner === null) {
                    $owner = User::on($connectionName)->create([
                        'name' => $validated['owner_name'],
                        'email' => $validated['owner_email'],
                        'phone' => $normalizedPhone,
                        'password' => Hash::make((string) $validated['owner_password']),
                        'email_verified_at' => now(),
                    ]);
                    $ownerCreated = true;
                }

                $membership = ClinicMembership::on($connectionName)->create([
                    'clinic_id' => $clinic->id,
                    'user_id' => $owner->id,
                    'role' => ClinicMembership::ROLE_OWNER,
                    'is_active' => true,
                ]);

                $landingConfig = ClinicLandingConfig::on($connectionName)->create([
                    'clinic_id' => $clinic->id,
                    'theme_tokens' => [
                        'primary' => '#005454',
                        'accent' => '#14B8A6',
                        'font' => 'alata-instrument',
                        'template' => (string) $validated['template'],
                    ],
                    'hero_title' => $clinic->name,
                    'hero_subtitle' => 'Modern, patient-centered dental care powered by NgitiTap.',
                    'about_text' => sprintf(
                        '%s provides comprehensive preventive and restorative dental care with digital clinical charting.',
                        $clinic->name,
                    ),
                    'services_json' => [
                        [
                            'name' => 'Oral Prophylaxis & Wellness Check',
                            'description' => 'Comprehensive dental examination, ultrasonic scaling, and polishing.',
                            'duration_minutes' => 45,
                        ],
                        [
                            'name' => 'Tooth-Colored Restorations',
                            'description' => 'Natural-looking composite fillings matched to your enamel.',
                            'duration_minutes' => 60,
                        ],
                    ],
                    'clinic_hours_json' => [
                        ['day' => 'Monday – Saturday', 'hours' => '09:00 AM – 06:00 PM'],
                        ['day' => 'Sunday', 'hours' => 'By Appointment Only'],
                    ],
                    'contact_info_json' => array_filter([
                        'phone' => $normalizedPhone ?? $owner->phone,
                        'email' => $owner->email,
                    ], static fn (mixed $value): bool => is_string($value) && $value !== ''),
                    'show_doctors_section' => true,
                ]);

                AuditLog::on($connectionName)->create([
                    'clinic_id' => $clinic->id,
                    'actor_user_id' => $owner->id,
                    'action' => 'clinic.provisioned',
                    'auditable_type' => Clinic::class,
                    'auditable_id' => $clinic->id,
                    'metadata_json' => [
                        'slug' => $clinic->slug,
                        'plan_tier' => $clinic->plan_tier,
                        'template' => (string) $validated['template'],
                        'owner_created' => $ownerCreated,
                    ],
                    'ip_address' => $actorIp,
                ]);

                return [
                    'clinic' => $clinic,
                    'owner' => $owner,
                    'membership' => $membership,
                    'landing_config' => $landingConfig,
                    'owner_created' => $ownerCreated,
                ];
            });
        } finally {
            $this->tenantContext->set($previousClinic);
        }
    }
}
