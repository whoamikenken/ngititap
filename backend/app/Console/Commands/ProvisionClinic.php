<?php

declare(strict_types=1);

namespace App\Console\Commands;

use App\Services\ClinicProvisioningService;
use Illuminate\Console\Command;
use Illuminate\Validation\ValidationException;

class ProvisionClinic extends Command
{
    protected $signature = 'clinic:provision
        {slug : DNS-safe unique clinic subdomain slug (max 63 chars, lowercase letters, digits, hyphens)}
        {name : Display name of the dental clinic}
        {--owner-email= : Email address of the clinic owner (defaults to admin@<slug>.com)}
        {--owner-password= : Password for the clinic owner account (min 8 chars; defaults to "password" for new users)}
        {--owner-name= : Full name of the clinic owner (defaults to "<name> Admin")}
        {--owner-phone= : Optional Philippine mobile number (+639XXXXXXXXX or 09XXXXXXXXX)}
        {--tax-status=non_vat : Clinic tax status (non_vat or vat_registered)}
        {--notation=fdi : Default tooth notation (fdi, universal, or palmer)}
        {--plan-tier=reverse_trial : Initial subscription plan tier (reverse_trial, free_capped, solo, clinic, pro)}
        {--template=family_general : Zone 1 landing page template (classic, family_general, cosmetic_aesthetic, orthodontics_implants, or pediatric_care)}';

    protected $description = 'Provision a new dental clinic tenant, default landing page config, and owner membership in one RLS-safe transaction.';

    public function handle(ClinicProvisioningService $provisioningService): int
    {
        try {
            $result = $provisioningService->provision([
                'slug' => (string) $this->argument('slug'),
                'name' => (string) $this->argument('name'),
                'owner_email' => (string) ($this->option('owner-email') ?? ''),
                'owner_password' => $this->option('owner-password') !== null
                    ? (string) $this->option('owner-password')
                    : null,
                'owner_name' => $this->option('owner-name') !== null
                    ? (string) $this->option('owner-name')
                    : null,
                'owner_phone' => $this->option('owner-phone') !== null
                    ? (string) $this->option('owner-phone')
                    : null,
                'tax_status' => (string) ($this->option('tax-status') ?? 'non_vat'),
                'default_tooth_notation' => (string) ($this->option('notation') ?? 'fdi'),
                'plan_tier' => (string) ($this->option('plan-tier') ?? 'reverse_trial'),
                'template' => (string) ($this->option('template') ?? 'family_general'),
            ]);
        } catch (ValidationException $e) {
            $this->error('Clinic provisioning failed validation:');
            foreach ($e->errors() as $field => $messages) {
                foreach ($messages as $message) {
                    $this->line("  - [{$field}] {$message}");
                }
            }

            return self::FAILURE;
        }

        $clinic = $result['clinic'];
        $owner = $result['owner'];

        $this->info("Provisioned clinic [{$clinic->name}] ({$clinic->slug}) successfully.");
        $this->table(
            ['Field', 'Value'],
            [
                ['Clinic ID', $clinic->id],
                ['Slug', $clinic->slug],
                ['Plan Tier', $clinic->plan_tier],
                ['Template', (string) ($result['landing_config']->theme_tokens['template'] ?? 'family_general')],
                ['Owner', sprintf('%s <%s> (%s)', $owner->name, $owner->email, $result['owner_created'] ? 'created' : 'existing user')],
                ['Dev Tunnel URL', "https://{$clinic->slug}.ngititap.live"],
                ['Local URL', "http://{$clinic->slug}.lvh.me:5173"],
            ],
        );

        return self::SUCCESS;
    }
}
