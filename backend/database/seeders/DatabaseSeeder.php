<?php

declare(strict_types=1);

namespace Database\Seeders;

use App\Models\Appointment;
use App\Models\AuditLog;
use App\Models\Clinic;
use App\Models\ClinicLandingConfig;
use App\Models\ClinicMembership;
use App\Models\HmoClaim;
use App\Models\InAppNotification;
use App\Models\InventoryItem;
use App\Models\Invoice;
use App\Models\InvoiceItem;
use App\Models\LabCase;
use App\Models\Patient;
use App\Models\PatientCarePacket;
use App\Models\PatientConsent;
use App\Models\Payment;
use App\Models\SterilizationLog;
use App\Models\User;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Schema;

class DatabaseSeeder extends Seeder
{
    /**
     * Seed four distinct demo clinics (`smilecare`, `brighttooth`, `lumina`, and
     * `littlesmiles`) using the privileged `pgsql_migrations` connection so
     * multi-tenancy and all four customizable landing templates can be tested
     * side-by-side immediately.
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
                    'email' => 'admin@smilecare.com',
                    'phone' => '+639171234567',
                    'prc_license_number' => 'PRC-0045128',
                    'specialty' => 'General & Family Dentistry',
                    'commission_rate_bps' => 4000,
                    'chair_assignment' => 'Chair 1',
                    'availability_json' => [
                        ['day' => 'Mon', 'start' => '09:00', 'end' => '18:00'],
                        ['day' => 'Tue', 'start' => '09:00', 'end' => '18:00'],
                        ['day' => 'Wed', 'start' => '09:00', 'end' => '18:00'],
                        ['day' => 'Thu', 'start' => '09:00', 'end' => '18:00'],
                        ['day' => 'Fri', 'start' => '09:00', 'end' => '18:00'],
                    ],
                ],
                landingAttributes: [
                    'theme_tokens' => [
                        'primary' => '#005454',
                        'accent' => '#14B8A6',
                        'font' => 'alata-instrument',
                        'template' => 'family_general',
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
                sampleInventoryItems: [
                    [
                        'sku' => 'COMP-A2-SYR',
                        'name' => '3M Filtek Z350 XT Composite Syringe (Shade A2)',
                        'category' => InventoryItem::CATEGORY_CONSUMABLE,
                        'unit' => 'syringe',
                        'quantity_on_hand' => 2,
                        'reorder_level' => 5,
                        'unit_cost_centavos' => 185000,
                        'supplier_name' => 'Manila Dental Supply Corp.',
                        'expires_at' => '2027-08-31',
                        'notes' => 'Primary restorative composite syringe — below reorder level.',
                    ],
                    [
                        'sku' => 'GLV-NIT-M',
                        'name' => 'Powder-Free Nitrile Exam Gloves (Medium, Box of 100)',
                        'category' => InventoryItem::CATEGORY_CONSUMABLE,
                        'unit' => 'box',
                        'quantity_on_hand' => 18,
                        'reorder_level' => 6,
                        'unit_cost_centavos' => 32000,
                        'supplier_name' => 'MedCare PH Distributors',
                        'expires_at' => '2028-03-31',
                        'notes' => 'Latex-free examination gloves for allergy-safe operatories.',
                    ],
                    [
                        'sku' => 'MED-ART-4P',
                        'name' => 'Articaine 4% w/ Epinephrine 1:100,000 Cartridges (Box of 50)',
                        'category' => InventoryItem::CATEGORY_MEDICATION,
                        'unit' => 'box',
                        'quantity_on_hand' => 8,
                        'reorder_level' => 3,
                        'unit_cost_centavos' => 245000,
                        'supplier_name' => 'PharmaDent Philippines Inc.',
                        'expires_at' => '2027-06-30',
                        'notes' => 'Store below 25°C away from direct light.',
                    ],
                ],
                sampleLabCases: [
                    [
                        'patient_first_name' => 'Clarissa',
                        'lab_name' => 'Precision Dental Lab Makati',
                        'case_type' => 'Zirconia Crown',
                        'tooth_fdi' => 16,
                        'shade' => 'A2',
                        'status' => LabCase::STATUS_IN_PRODUCTION,
                        'sent_at' => now()->subDays(3),
                        'due_at' => now()->addDays(4),
                        'received_at' => null,
                        'delivered_at' => null,
                        'lab_fee_centavos' => 650000,
                        'notes' => 'Monolithic zirconia crown #16; verify occlusal clearance on stone cast.',
                    ],
                    [
                        'patient_first_name' => 'Clarissa',
                        'lab_name' => 'SmileCraft Ortho Lab BGC',
                        'case_type' => 'Clear Aligner',
                        'tooth_fdi' => null,
                        'shade' => null,
                        'status' => LabCase::STATUS_ORDERED,
                        'sent_at' => now()->subDay(),
                        'due_at' => now()->addDays(10),
                        'received_at' => null,
                        'delivered_at' => null,
                        'lab_fee_centavos' => 1200000,
                        'notes' => 'Upper & lower Stage 1–4 clear aligner tray set.',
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
                    'email' => 'admin@brighttooth.com',
                    'phone' => '+639189876543',
                ],
                landingAttributes: [
                    'theme_tokens' => [
                        'primary' => '#4338CA',
                        'accent' => '#F59E0B',
                        'font' => 'alata-instrument',
                        'template' => 'orthodontics_implants',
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

            $this->seedClinic(
                clinicAttributes: [
                    'slug' => 'lumina',
                    'name' => 'Lumina Aesthetic & Cosmetic Dentistry',
                    'tax_status' => 'vat_registered',
                    'default_tooth_notation' => 'fdi',
                    'plan_tier' => 'clinic',
                    'trial_ends_at' => null,
                    'patient_cap' => 2500,
                ],
                ownerAttributes: [
                    'name' => 'Dr. Sofia Araneta, DMD',
                    'email' => 'admin@lumina.com',
                    'phone' => '+639178204455',
                ],
                landingAttributes: [
                    'theme_tokens' => [
                        'primary' => '#1E293B',
                        'accent' => '#C2854C',
                        'font' => 'alata-instrument',
                        'template' => 'cosmetic_aesthetic',
                    ],
                    'hero_title' => 'Bespoke Smile Design & Aesthetic Dentistry in BGC',
                    'hero_subtitle' => 'Handcrafted porcelain veneers, laser teeth whitening, and digital smile planning tailored to your facial harmony.',
                    'about_text' => 'Lumina Aesthetic & Cosmetic Dentistry pairs minimally invasive restorative artistry with 3D digital smile simulation in the heart of Bonifacio Global City.',
                    'services_json' => [
                        [
                            'name' => 'Porcelain Veneers',
                            'description' => 'Ultra-thin E-max ceramic veneers custom-shaded for natural translucency and durability.',
                            'duration_minutes' => 90,
                        ],
                        [
                            'name' => 'Laser Teeth Whitening',
                            'description' => 'Chairside diode-laser brightening with desensitizing enamel protection.',
                            'duration_minutes' => 60,
                        ],
                        [
                            'name' => 'Digital Smile Design',
                            'description' => '3D intraoral scanning and mock-up preview before any tooth preparation begins.',
                            'duration_minutes' => 45,
                        ],
                        [
                            'name' => 'Gum Contouring',
                            'description' => 'Precision laser gingival sculpting to balance asymmetrical or gummy smile lines.',
                            'duration_minutes' => 45,
                        ],
                    ],
                    'clinic_hours_json' => [
                        ['day' => 'Monday – Friday', 'hours' => '10:00 AM – 07:00 PM'],
                        ['day' => 'Saturday', 'hours' => '09:00 AM – 05:00 PM'],
                        ['day' => 'Sunday', 'hours' => 'By Private Appointment'],
                    ],
                    'contact_info_json' => [
                        'phone' => '+639178204455',
                        'email' => 'concierge@lumina.test',
                        'address' => 'Unit 1804, High Street South Corporate Plaza, BGC, Taguig City, Metro Manila',
                    ],
                    'show_doctors_section' => true,
                ],
                samplePatients: [
                    [
                        'first_name' => 'Camille',
                        'last_name' => 'Dizon',
                        'birthdate' => '1992-05-14',
                        'sex' => 'female',
                        'phone' => '+639178201100',
                        'email' => 'camille.dizon@example.test',
                        'guardian_name' => null,
                        'life_threatening_allergies' => ['Amoxicillin', 'Sulfa drugs'],
                        'medical_history_json' => ['hypertension' => false, 'notes' => 'Scheduled for Digital Smile Design mock-up and upper porcelain veneers.'],
                    ],
                    [
                        'first_name' => 'Miguel',
                        'last_name' => 'Soriano',
                        'birthdate' => '1988-10-03',
                        'sex' => 'male',
                        'phone' => '+639178202200',
                        'email' => 'miguel.soriano@example.test',
                        'guardian_name' => null,
                        'life_threatening_allergies' => [],
                        'medical_history_json' => ['notes' => 'In-office laser teeth whitening follow-up and enamel sensitivity check.'],
                    ],
                ],
            );

            $this->seedClinic(
                clinicAttributes: [
                    'slug' => 'littlesmiles',
                    'name' => 'LittleSmiles Pediatric Dental Clinic',
                    'tax_status' => 'non_vat',
                    'default_tooth_notation' => 'fdi',
                    'plan_tier' => 'solo',
                    'trial_ends_at' => null,
                    'patient_cap' => 500,
                ],
                ownerAttributes: [
                    'name' => 'Dr. Bianca Navarro, DMD',
                    'email' => 'admin@littlesmiles.com',
                    'phone' => '+639176309988',
                ],
                landingAttributes: [
                    'theme_tokens' => [
                        'primary' => '#0F6E6E',
                        'accent' => '#D97757',
                        'font' => 'alata-instrument',
                        'template' => 'pediatric_care',
                    ],
                    'hero_title' => 'Happy, Fear-Free Dental Visits for Growing Smiles',
                    'hero_subtitle' => 'Gentle pediatric specialists creating positive first dental memories with tell-show-do care in Alabang.',
                    'about_text' => 'LittleSmiles Pediatric Dental Clinic is designed from the ground up for infants, toddlers, and kids—combining child-friendly rooms with preventive cavity protection.',
                    'services_json' => [
                        [
                            'name' => 'First Dental Checkup',
                            'description' => 'Gentle knee-to-knee infant and toddler oral assessment with parent brushing coaching.',
                            'duration_minutes' => 30,
                        ],
                        [
                            'name' => 'Fluoride Varnish',
                            'description' => 'Quick, painless remineralizing varnish to strengthen developing primary and permanent teeth.',
                            'duration_minutes' => 20,
                        ],
                        [
                            'name' => 'Pit-and-Fissure Sealants',
                            'description' => 'Protective tooth-colored shields placed over back molars to block cavity-causing bacteria.',
                            'duration_minutes' => 30,
                        ],
                        [
                            'name' => 'Pediatric Space Maintainers',
                            'description' => 'Custom appliances that hold space for incoming permanent teeth after early baby-tooth loss.',
                            'duration_minutes' => 45,
                        ],
                    ],
                    'clinic_hours_json' => [
                        ['day' => 'Tuesday – Saturday', 'hours' => '09:00 AM – 05:30 PM'],
                        ['day' => 'Sunday', 'hours' => '10:00 AM – 03:00 PM'],
                        ['day' => 'Monday', 'hours' => 'Closed'],
                    ],
                    'contact_info_json' => [
                        'phone' => '+639176309988',
                        'email' => 'hello@littlesmiles.test',
                        'address' => '2F Molito Lifestyle Center, Madrigal Ave, Alabang, Muntinlupa City',
                    ],
                    'show_doctors_section' => true,
                ],
                samplePatients: [
                    [
                        'first_name' => 'Lucas',
                        'last_name' => 'Bautista',
                        'birthdate' => '2019-07-22',
                        'sex' => 'male',
                        'phone' => '+639176301122',
                        'email' => 'patricia.bautista@example.test',
                        'guardian_name' => 'Patricia Bautista (Mother)',
                        'life_threatening_allergies' => ['Peanuts', 'Penicillin'],
                        'medical_history_json' => ['asthma' => false, 'notes' => 'Pediatric recall patient; guardian carries epinephrine auto-injector.'],
                    ],
                    [
                        'first_name' => 'Chloe',
                        'last_name' => 'Ramos',
                        'birthdate' => '2021-02-11',
                        'sex' => 'female',
                        'phone' => '+639176303344',
                        'email' => null,
                        'guardian_name' => 'Marco Ramos (Father)',
                        'life_threatening_allergies' => ['Latex'],
                        'medical_history_json' => ['notes' => 'First dental checkup and fluoride varnish scheduled; latex-free gloves required.'],
                    ],
                ],
            );

            $this->seedSmileCareDemoOperations();
        } finally {
            DB::setDefaultConnection($previousDefault);
        }
    }

    /**
     * @param  array<string, mixed>  $clinicAttributes
     * @param  array<string, mixed>  $ownerAttributes
     * @param  array<string, mixed>  $landingAttributes
     * @param  list<array<string, mixed>>  $samplePatients
     * @param  list<array<string, mixed>>  $sampleInventoryItems
     * @param  list<array<string, mixed>>  $sampleLabCases
     */
    private function seedClinic(
        array $clinicAttributes,
        array $ownerAttributes,
        array $landingAttributes,
        array $samplePatients = [],
        array $sampleInventoryItems = [],
        array $sampleLabCases = [],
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
                'password' => Hash::make('password'),
                'email_verified_at' => now(),
            ],
        );

        $membershipAttributes = [
            'role' => ClinicMembership::ROLE_OWNER,
            'is_active' => true,
        ];

        if (Schema::hasColumn('clinic_memberships', 'prc_license_number')) {
            $membershipAttributes['prc_license_number'] = $ownerAttributes['prc_license_number'] ?? null;
            $membershipAttributes['specialty'] = $ownerAttributes['specialty'] ?? null;
            $membershipAttributes['commission_rate_bps'] = $ownerAttributes['commission_rate_bps'] ?? 0;
            $membershipAttributes['chair_assignment'] = $ownerAttributes['chair_assignment'] ?? null;
            $membershipAttributes['availability_json'] = $ownerAttributes['availability_json'] ?? null;
        }

        ClinicMembership::query()->updateOrCreate(
            [
                'clinic_id' => $clinic->id,
                'user_id' => $owner->id,
            ],
            $membershipAttributes,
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

        /** @var array<string, Patient> $patientsByFirstName */
        $patientsByFirstName = [];
        foreach ($samplePatients as $patientData) {
            $patient = Patient::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $clinic->id,
                    'phone' => $patientData['phone'],
                    'first_name' => $patientData['first_name'],
                ],
                array_merge($patientData, ['clinic_id' => $clinic->id]),
            );
            $patientsByFirstName[$patient->first_name] = $patient;
        }

        foreach ($sampleInventoryItems as $itemData) {
            $item = InventoryItem::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $clinic->id,
                    'sku' => $itemData['sku'],
                ],
                array_merge($itemData, [
                    'clinic_id' => $clinic->id,
                ]),
            );

            if ($item->trashed()) {
                $item->restore();
            }
        }

        foreach ($sampleLabCases as $caseData) {
            $patientFirstName = (string) $caseData['patient_first_name'];
            $patient = $patientsByFirstName[$patientFirstName] ?? null;
            if ($patient === null) {
                continue;
            }

            $attributes = $caseData;
            unset($attributes['patient_first_name']);

            $labCase = LabCase::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $clinic->id,
                    'patient_id' => $patient->id,
                    'lab_name' => $attributes['lab_name'],
                    'case_type' => $attributes['case_type'],
                ],
                array_merge($attributes, [
                    'clinic_id' => $clinic->id,
                    'patient_id' => $patient->id,
                    'dentist_user_id' => $owner->id,
                ]),
            );

            if ($labCase->trashed()) {
                $labCase->restore();
            }
        }
    }

    /**
     * Enrich SmileCare Dental Studio with an associate dentist, linked patient portal account
     * with RA 10173 consent, today's appointments, and sample invoices/payments so the
     * Operations Overview, Dentist Portal, Patient Portal, and Reports work out of the box.
     */
    private function seedSmileCareDemoOperations(): void
    {
        $smilecare = Clinic::query()->where('slug', 'smilecare')->first();
        $owner = User::query()->where('email', 'admin@smilecare.com')->first();

        if ($smilecare === null || $owner === null) {
            return;
        }

        // 1. Seed associate dentist: dentist@smilecare.com / password
        $associate = User::query()->updateOrCreate(
            ['email' => 'dentist@smilecare.com'],
            [
                'name' => 'Dr. Marco Alvarez, DMD',
                'phone' => '+639171234568',
                'password' => Hash::make('password'),
                'email_verified_at' => now(),
            ],
        );

        $associateMembershipData = [
            'role' => ClinicMembership::ROLE_ASSOCIATE_DENTIST,
            'is_active' => true,
        ];

        if (Schema::hasColumn('clinic_memberships', 'prc_license_number')) {
            $associateMembershipData['prc_license_number'] = 'PRC-0068241';
            $associateMembershipData['specialty'] = 'Restorative & Endodontics';
            $associateMembershipData['commission_rate_bps'] = 3000;
            $associateMembershipData['chair_assignment'] = 'Chair 2';
            $associateMembershipData['availability_json'] = [
                ['day' => 'Tue', 'start' => '09:00', 'end' => '17:00'],
                ['day' => 'Wed', 'start' => '09:00', 'end' => '17:00'],
                ['day' => 'Thu', 'start' => '09:00', 'end' => '17:00'],
                ['day' => 'Fri', 'start' => '09:00', 'end' => '17:00'],
                ['day' => 'Sat', 'start' => '09:00', 'end' => '16:00'],
            ];
        }

        ClinicMembership::query()->updateOrCreate(
            [
                'clinic_id' => $smilecare->id,
                'user_id' => $associate->id,
            ],
            $associateMembershipData,
        );

        // 2. Seed linked patient portal user: patient@smilecare.com / password -> Clarissa Mendoza
        $patientUser = User::query()->updateOrCreate(
            ['email' => 'patient@smilecare.com'],
            [
                'name' => 'Clarissa Mendoza',
                'phone' => '+639175001122',
                'password' => Hash::make('password'),
                'email_verified_at' => now(),
            ],
        );

        ClinicMembership::query()->updateOrCreate(
            [
                'clinic_id' => $smilecare->id,
                'user_id' => $patientUser->id,
            ],
            [
                'role' => ClinicMembership::ROLE_PATIENT,
                'is_active' => true,
            ],
        );

        $clarissa = Patient::withTrashed()
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Clarissa')
            ->where('last_name', 'Mendoza')
            ->first();

        $mateo = Patient::withTrashed()
            ->where('clinic_id', $smilecare->id)
            ->where('first_name', 'Mateo')
            ->where('last_name', 'Villanueva')
            ->first();

        if ($clarissa !== null) {
            if ($clarissa->user_id !== $patientUser->id) {
                $clarissa->user_id = $patientUser->id;
                $clarissa->save();
            }

            PatientConsent::query()->firstOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'patient_id' => $clarissa->id,
                    'consent_version' => 'ra10173-v1.0',
                ],
                [
                    'consented_at' => now()->subDays(5),
                    'ip_address' => '127.0.0.1',
                    'user_agent' => 'NgitiTap Demo Seeder',
                ],
            );
        }

        $todayStart = now($smilecare->resolvedTimezone())->startOfDay()->utc();

        // 3. Seed 2 realistic today appointments (09:00 PHT, 10:00 PHT in clinic timezone)
        if (Schema::hasTable('appointments') && $mateo !== null && $clarissa !== null) {
            Appointment::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'patient_id' => $mateo->id,
                    'visit_type' => Appointment::VISIT_TYPE_WALK_IN,
                    'notes' => 'Walk-in pediatric fluoride & sealant check',
                ],
                [
                    'dentist_user_id' => $owner->id,
                    'chair_label' => 'Chair 1',
                    'scheduled_start' => $todayStart->copy()->addHours(9),
                    'scheduled_end' => $todayStart->copy()->addHours(9)->addMinutes(30),
                    'status' => Appointment::STATUS_CHECKED_IN,
                    'deleted_at' => null,
                ],
            );

            Appointment::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'patient_id' => $clarissa->id,
                    'visit_type' => Appointment::VISIT_TYPE_APPOINTMENT,
                    'notes' => 'Composite restoration #16 occlusal & polishing',
                ],
                [
                    'dentist_user_id' => $associate->id,
                    'chair_label' => 'Chair 2',
                    'scheduled_start' => $todayStart->copy()->addHours(10),
                    'scheduled_end' => $todayStart->copy()->addHours(10)->addMinutes(45),
                    'status' => Appointment::STATUS_SCHEDULED,
                    'deleted_at' => null,
                ],
            );
        }

        // 4. Seed 2 realistic invoices (1 paid, 1 partially_paid with SC/PWD discount)
        if (Schema::hasTable('invoices') && Schema::hasTable('invoice_items') && Schema::hasTable('payments') && $clarissa !== null && $mateo !== null) {
            $paidInvoice = Invoice::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_number' => 'INV-DEMO-0001',
                ],
                [
                    'patient_id' => $clarissa->id,
                    'tax_status_snapshot' => Invoice::TAX_STATUS_NON_VAT,
                    'is_senior_or_pwd' => false,
                    'senior_pwd_id_number' => null,
                    'subtotal_centavos' => 400_000,
                    'vat_centavos' => 0,
                    'discount_centavos' => 0,
                    'total_centavos' => 400_000,
                    'status' => Invoice::STATUS_PAID,
                    'issued_at' => $todayStart->copy()->addHours(1),
                ],
            );

            InvoiceItem::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_id' => $paidInvoice->id,
                    'description' => 'Oral Prophylaxis & Wellness Check',
                ],
                [
                    'quantity' => 1,
                    'unit_price_centavos' => 150_000,
                    'line_total_centavos' => 150_000,
                ],
            );

            InvoiceItem::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_id' => $paidInvoice->id,
                    'description' => 'Composite Restoration #16 Occlusal',
                ],
                [
                    'quantity' => 1,
                    'unit_price_centavos' => 250_000,
                    'line_total_centavos' => 250_000,
                ],
            );

            Payment::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_id' => $paidInvoice->id,
                    'reference_number' => 'GCASH-DEMO-0001',
                ],
                [
                    'recorded_by_user_id' => $owner->id,
                    'amount_centavos' => 400_000,
                    'method' => Payment::METHOD_GCASH,
                    'paid_at' => $todayStart->copy()->addHours(1)->addMinutes(15),
                    'notes' => 'Full settlement via GCash',
                ],
            );

            $partialScPwdInvoice = Invoice::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_number' => 'INV-DEMO-0002',
                ],
                [
                    'patient_id' => $mateo->id,
                    'tax_status_snapshot' => Invoice::TAX_STATUS_NON_VAT,
                    'is_senior_or_pwd' => true,
                    'senior_pwd_id_number' => 'PWD-MKT-2026-0118',
                    'subtotal_centavos' => 250_000,
                    'vat_centavos' => 0,
                    'discount_centavos' => 50_000,
                    'total_centavos' => 200_000,
                    'status' => Invoice::STATUS_PARTIALLY_PAID,
                    'issued_at' => $todayStart->copy()->addHours(2),
                ],
            );

            InvoiceItem::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_id' => $partialScPwdInvoice->id,
                    'description' => 'Pit-and-Fissure Sealants',
                ],
                [
                    'quantity' => 2,
                    'unit_price_centavos' => 100_000,
                    'line_total_centavos' => 200_000,
                ],
            );

            InvoiceItem::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_id' => $partialScPwdInvoice->id,
                    'description' => 'Fluoride Varnish Application',
                ],
                [
                    'quantity' => 1,
                    'unit_price_centavos' => 50_000,
                    'line_total_centavos' => 50_000,
                ],
            );

            Payment::query()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'invoice_id' => $partialScPwdInvoice->id,
                    'reference_number' => 'CASH-DEMO-0002',
                ],
                [
                    'recorded_by_user_id' => $owner->id,
                    'amount_centavos' => 100_000,
                    'method' => Payment::METHOD_CASH,
                    'paid_at' => $todayStart->copy()->addHours(2)->addMinutes(10),
                    'notes' => 'Initial installment payment (SC/PWD discounted)',
                ],
            );

            // 5. Seed sample HMO claims for SmileCare
            if (Schema::hasTable('hmo_claims')) {
                HmoClaim::withTrashed()->updateOrCreate(
                    [
                        'clinic_id' => $smilecare->id,
                        'loa_number' => 'LOA-MAXI-2026-0041',
                    ],
                    [
                        'patient_id' => $clarissa->id,
                        'invoice_id' => $paidInvoice->id,
                        'hmo_provider' => 'Maxicare',
                        'claim_amount_centavos' => 250_000,
                        'approved_amount_centavos' => 250_000,
                        'status' => HmoClaim::STATUS_APPROVED,
                        'submitted_at' => now()->subDays(2),
                        'settled_at' => null,
                        'notes' => 'Approved composite restoration #16 LOA.',
                        'deleted_at' => null,
                    ],
                );

                HmoClaim::withTrashed()->updateOrCreate(
                    [
                        'clinic_id' => $smilecare->id,
                        'loa_number' => 'LOA-INTL-2026-0088',
                    ],
                    [
                        'patient_id' => $mateo->id,
                        'invoice_id' => $partialScPwdInvoice->id,
                        'hmo_provider' => 'Intellicare',
                        'claim_amount_centavos' => 150_000,
                        'approved_amount_centavos' => 0,
                        'status' => HmoClaim::STATUS_SUBMITTED,
                        'submitted_at' => now()->subDay(),
                        'settled_at' => null,
                        'notes' => 'Pediatric sealant claim awaiting adjudication.',
                        'deleted_at' => null,
                    ],
                );
            }
        }

        // 6. Seed sample autoclave sterilization logs for SmileCare
        if (Schema::hasTable('sterilization_logs')) {
            SterilizationLog::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'cycle_number' => 'AC-2026-0142',
                ],
                [
                    'autoclave_unit' => 'Midmark M11 UltraClave #1',
                    'temperature_c' => 134.0,
                    'pressure_psi' => 30.0,
                    'duration_minutes' => 18,
                    'spore_test_result' => SterilizationLog::SPORE_PASS,
                    'operator_user_id' => $owner->id,
                    'completed_at' => now()->subHours(3),
                    'notes' => 'Morning handpiece & surgical cassette load — biological indicator passed.',
                    'deleted_at' => null,
                ],
            );

            SterilizationLog::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'cycle_number' => 'AC-2026-0143',
                ],
                [
                    'autoclave_unit' => 'Midmark M11 UltraClave #1',
                    'temperature_c' => 121.0,
                    'pressure_psi' => 15.0,
                    'duration_minutes' => 30,
                    'spore_test_result' => SterilizationLog::SPORE_PENDING,
                    'operator_user_id' => $associate->id,
                    'completed_at' => now()->subHour(),
                    'notes' => 'Afternoon orthodontic pliers & mirror pouches — spore strip incubating.',
                    'deleted_at' => null,
                ],
            );
        }

        // 7. Seed sample Post-Procedure Care & Rx packet for Clarissa Mendoza (patient@smilecare.com)
        if ($clarissa !== null && Schema::hasTable('patient_care_packets')) {
            PatientCarePacket::withTrashed()->updateOrCreate(
                [
                    'clinic_id' => $smilecare->id,
                    'patient_id' => $clarissa->id,
                    'procedure_title' => 'Crown Prep & Temp Crown (#16)',
                ],
                [
                    'dentist_user_id' => $associate->id,
                    'tooth_fdi' => 16,
                    'medications_json' => [
                        [
                            'name' => 'Amoxicillin 500mg',
                            'dosage' => '500mg Capsule',
                            'frequency' => 'Every 8 hours (3x daily)',
                            'duration' => '7 days',
                            'notes' => 'Complete the full course even if symptoms improve. Alert clinic immediately if rash occurs.',
                        ],
                        [
                            'name' => 'Ibuprofen 400mg',
                            'dosage' => '400mg Tablet',
                            'frequency' => 'Every 6–8 hours as needed for pain',
                            'duration' => '3 days (PRN)',
                            'notes' => 'Take after meals to avoid gastric irritation.',
                        ],
                    ],
                    'care_instructions_json' => [
                        [
                            'title' => 'Protect the Temporary Crown',
                            'detail' => 'Chew on the opposite side and avoid sticky, chewy, or hard foods (caramel, gum, chicharon, nuts) until the permanent zirconia crown is cemented.',
                            'is_warning' => false,
                        ],
                        [
                            'title' => 'Gentle Brushing & Flossing Technique',
                            'detail' => 'Brush gently around Tooth #16. When flossing, slide the floss out sideways rather than pulling upward so you do not dislodge the temporary crown.',
                            'is_warning' => false,
                        ],
                        [
                            'title' => 'Warm Saltwater Rinses',
                            'detail' => 'Rinse gently with warm saltwater (1/2 tsp salt in 1 glass warm water) 2–3 times daily to soothe the gums around the margin.',
                            'is_warning' => false,
                        ],
                        [
                            'title' => 'When to Contact the Clinic Immediately',
                            'detail' => 'Call SmileCare Dental Studio if the temporary crown loosens or comes off, if your bite feels uneven, or if you experience severe swelling or fever.',
                            'is_warning' => true,
                        ],
                    ],
                    'acknowledged_at' => null,
                    'notes' => 'Permanent zirconia crown #16 scheduled for cementation in 7 days.',
                    'deleted_at' => null,
                ],
            );
        }

        // 8. Seed sample In-App Notifications for patient@smilecare.com (2 unread) & dentist@smilecare.com (3 unread)
        if (Schema::hasTable('in_app_notifications')) {
            $patientNotifications = [
                [
                    'title' => 'Post-Procedure Care & Rx Ready',
                    'body' => 'Dr. Marco Alvarez shared your Crown Prep & Temp Crown (#16) care checklist and prescriptions.',
                    'category' => InAppNotification::CATEGORY_CARE_RX,
                ],
                [
                    'title' => 'Upcoming Dental Visit Reminder',
                    'body' => 'Your follow-up visit at SmileCare Dental Studio is confirmed. Please arrive 10 minutes early.',
                    'category' => InAppNotification::CATEGORY_APPOINTMENT,
                ],
            ];

            foreach ($patientNotifications as $item) {
                InAppNotification::query()->updateOrCreate(
                    [
                        'clinic_id' => $smilecare->id,
                        'user_id' => $patientUser->id,
                        'title' => $item['title'],
                    ],
                    [
                        'body' => $item['body'],
                        'category' => $item['category'],
                        'read_at' => null,
                    ],
                );
            }

            $dentistNotifications = [
                [
                    'title' => 'Patient Checked In — Chair 2',
                    'body' => 'Clarissa Mendoza has checked in at reception for her scheduled restorative visit.',
                    'category' => InAppNotification::CATEGORY_QUEUE,
                ],
                [
                    'title' => 'RA 10173 Digital Consent Signed',
                    'body' => 'Clarissa Mendoza completed and sealed her updated Data Privacy & Treatment Consent form.',
                    'category' => InAppNotification::CATEGORY_CONSENT,
                ],
                [
                    'title' => 'Lab Case Update — Zirconia Crown #16',
                    'body' => 'Precision Dental Lab Makati marked Zirconia Crown #16 (Shade A2) as in production.',
                    'category' => InAppNotification::CATEGORY_SYSTEM,
                ],
            ];

            foreach ($dentistNotifications as $item) {
                InAppNotification::query()->updateOrCreate(
                    [
                        'clinic_id' => $smilecare->id,
                        'user_id' => $associate->id,
                        'title' => $item['title'],
                    ],
                    [
                        'body' => $item['body'],
                        'category' => $item['category'],
                        'read_at' => null,
                    ],
                );
            }
        }
    }
}
