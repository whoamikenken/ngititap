<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Models\Patient;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed two distinct demo clinics (`smilecare` and `brighttooth`) using the
     * privileged `pgsql_migrations` connection so multi-tenancy and customizable
     * landing pages can be tested side-by-side immediately.
     */
    public function run(): void
    {
        $previousDefault = DB::getDefaultConnection();
        DB::setDefaultConnection('pgsql_migrations');

        try {
            $this->seedClinic(
                clinicAttributes: [
                    'slug' => 'smilecare',
                    'name' => 'SmileCare Dental Studio',
                    'tax_status' => 'non_vat',
                    'default_tooth_notation' => 'fdi',
                    'plan_tier' => 'reverse_trial',
                    'trial_ends_at' => now()->addDays(14),
                    'patient_cap' => 50,
                ],
                ownerAttributes: [
                    'name' => 'Dr. Maria Santos, DMD',
                    'email' => 'dr.santos@smilecare.test',
                    'phone' => '+639171234567',
                ],
                landingAttributes: [
                    'theme_tokens' => [
                        'primary' => '#0F766E',
                        'accent' => '#14B8A6',
                        'font' => 'plus-jakarta',
                    ],
                    'hero_title' => 'Gentle, Modern Dental Care in Metro Manila',
                    'hero_subtitle' => 'Preventive, cosmetic, and family dentistry with transparent pricing and digital FDI charting.',
                    'about_text' => 'SmileCare Dental Studio combines warm Filipino hospitality with modern sterilization and digital treatment planning in the heart of Makati.',
                    'services_json' => [
                        [
                            'name' => 'Oral Prophylaxis & Wellness Check',
                            'description' => 'Ultrasonic scaling, polishing, and comprehensive digital exam.',
                            'duration_minutes' => 45,
                        ],
                        [
                            'name' => 'Tooth-Colored Composite Restorations',
                            'description' => 'Seamless resin fillings matched to your natural enamel shade.',
                            'duration_minutes' => 60,
                        ],
                        [
                            'name' => 'In-Office Teeth Whitening',
                            'description' => 'Safe, sensitivity-managed brightening in a single clinic visit.',
                            'duration_minutes' => 75,
                        ],
                        [
                            'name' => 'Pediatric Gentle Checkups',
                            'description' => 'Fluoride varnish, sealants, and cavity prevention for kids.',
                            'duration_minutes' => 30,
                        ],
                    ],
                    'clinic_hours_json' => [
                        ['day' => 'Monday – Friday', 'hours' => '09:00 AM – 06:00 PM'],
                        ['day' => 'Saturday', 'hours' => '09:00 AM – 04:00 PM'],
                        ['day' => 'Sunday', 'hours' => 'By Appointment Only'],
                    ],
                    'contact_info_json' => [
                        'phone' => '+639171234567',
                        'email' => 'hello@smilecare.test',
                        'address' => 'Unit 402, Salcedo Medical Plaza, Makati City, Metro Manila',
                    ],
                    'show_doctors_section' => true,
                ],
                samplePatients: [
                    [
                        'first_name' => 'Clarissa',
                        'last_name' => 'Mendoza',
                        'birthdate' => '1991-08-19',
                        'sex' => 'female',
                        'phone' => '+639175001122',
                        'email' => 'clarissa.mendoza@example.test',
                        'guardian_name' => null,
                        'life_threatening_allergies' => ['Penicillin', 'Latex'],
                        'medical_history_json' => ['hypertension' => false, 'asthma' => true, 'notes' => 'Mild seasonal asthma; uses inhaler PRN.'],
                    ],
                    [
                        'first_name' => 'Mateo',
                        'last_name' => 'Villanueva',
                        'birthdate' => '2016-04-07',
                        'sex' => 'male',
                        'phone' => '+639175003344',
                        'email' => null,
                        'guardian_name' => 'Elena Villanueva (Mother)',
                        'life_threatening_allergies' => [],
                        'medical_history_json' => ['notes' => 'Pediatric walk-in patient for pit-and-fissure sealants.'],
                    ],
                ],
            );

            $this->seedClinic(
                clinicAttributes: [
                    'slug' => 'brighttooth',
                    'name' => 'BrightTooth Family & Braces',
                    'tax_status' => 'vat_registered',
                    'default_tooth_notation' => 'fdi',
                    'plan_tier' => 'solo',
                    'trial_ends_at' => null,
                    'patient_cap' => 500,
                ],
                ownerAttributes: [
                    'name' => 'Dr. Paolo Reyes, DMD',
                    'email' => 'dr.reyes@brighttooth.test',
                    'phone' => '+639189876543',
                ],
                landingAttributes: [
                    'theme_tokens' => [
                        'primary' => '#4338CA',
                        'accent' => '#F59E0B',
                        'font' => 'dm-sans',
                    ],
                    'hero_title' => 'Confident Smiles & Precision Braces for Every Generation',
                    'hero_subtitle' => 'Orthodontics, self-ligating braces, clear aligners, and gentle family dentistry tailored to your budget.',
                    'about_text' => 'BrightTooth Family & Braces helps teens and adults achieve healthy alignment with structured monthly adjustment plans and clear installment ledgers.',
                    'services_json' => [
                        [
                            'name' => 'Self-Ligating & Metal Braces',
                            'description' => 'Comprehensive orthodontic evaluation, digital ceph planning, and monthly adjustments.',
                            'duration_minutes' => 60,
                        ],
                        [
                            'name' => 'Clear Aligner Therapy',
                            'description' => 'Discreet, removable aligners with milestone progress tracking.',
                            'duration_minutes' => 45,
                        ],
                        [
                            'name' => 'Wisdom Tooth Odontectomy',
                            'description' => 'Atraumatic impacted third-molar removal with post-op care.',
                            'duration_minutes' => 60,
                        ],
                    ],
                    'clinic_hours_json' => [
                        ['day' => 'Tuesday – Saturday', 'hours' => '10:00 AM – 07:00 PM'],
                        ['day' => 'Sunday', 'hours' => '10:00 AM – 03:00 PM'],
                        ['day' => 'Monday', 'hours' => 'Closed'],
                    ],
                    'contact_info_json' => [
                        'phone' => '+639189876543',
                        'email' => 'care@brighttooth.test',
                        'address' => '2F Tomas Morato Commercial Center, Quezon City, Metro Manila',
                    ],
                    'show_doctors_section' => true,
                ],
                samplePatients: [
                    [
                        'first_name' => 'Rafael',
                        'last_name' => 'Aquino',
                        'birthdate' => '2004-11-28',
                        'sex' => 'male',
                        'phone' => '+639186007788',
                        'email' => 'rafael.aquino@example.test',
                        'guardian_name' => null,
                        'life_threatening_allergies' => ['Lidocaine (Epinephrine-sensitive)'],
                        'medical_history_json' => ['notes' => 'Self-ligating upper & lower braces adjustment plan.'],
                    ],
                ],
            );
        } finally {
            DB::setDefaultConnection($previousDefault);
        }
    }

    /**
     * @param  array<string, mixed>  $clinicAttributes
     * @param  array{name: string, email: string, phone: string}  $ownerAttributes
     * @param  array<string, mixed>  $landingAttributes
     * @param  list<array<string, mixed>>  $samplePatients
     */
    private function seedClinic(
        array $clinicAttributes,
        array $ownerAttributes,
        array $landingAttributes,
        array $samplePatients = [],
    ): void {
        $clinic = Clinic::query()->updateOrCreate(
            ['slug' => $clinicAttributes['slug']],
            $clinicAttributes,
        );

        $owner = User::query()->updateOrCreate(
            ['email' => $ownerAttributes['email']],
            [
                'name' => $ownerAttributes['name'],
                'phone' => $ownerAttributes['phone'],
                'password' => Hash::make('Password123!'),
                'email_verified_at' => now(),
            ],
        );

        ClinicMembership::query()->updateOrCreate(
            [
                'clinic_id' => $clinic->id,
                'user_id' => $owner->id,
            ],
            [
                'role' => ClinicMembership::ROLE_OWNER,
                'is_active' => true,
            ],
        );

        ClinicLandingConfig::query()->updateOrCreate(
            ['clinic_id' => $clinic->id],
            $landingAttributes,
        );

        $alreadyLogged = AuditLog::query()
            ->where('clinic_id', $clinic->id)
            ->where('action', 'clinic.seeded')
            ->exists();

        if (! $alreadyLogged) {
            AuditLog::query()->create([
                'clinic_id' => $clinic->id,
                'actor_user_id' => $owner->id,
                'action' => 'clinic.seeded',
                'auditable_type' => Clinic::class,
                'auditable_id' => $clinic->id,
                'metadata_json' => ['slug' => $clinic->slug, 'plan_tier' => $clinic->plan_tier],
                'ip_address' => '127.0.0.1',
            ]);
        }

        foreach ($samplePatients as $patientData) {
            Patient::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $clinic->id,
                    'phone' => $patientData['phone'],
                    'first_name' => $patientData['first_name'],
                ],
                array_merge($patientData, ['clinic_id' => $clinic->id]),
            );
        }
    }
}
