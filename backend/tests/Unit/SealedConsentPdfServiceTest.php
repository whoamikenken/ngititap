<?php

declare(strict_types=1);

namespace Tests\Unit;

use App\Models\Clinic;
use App\Models\Patient;
use App\Models\PatientConsent;
use App\Services\SealedConsentPdfService;
use finfo;
use Illuminate\Support\Carbon;
use Tests\TestCase;

class SealedConsentPdfServiceTest extends TestCase
{
    public function test_renders_deterministic_valid_pdf_1_4_with_ra_10173_metadata_and_sha256_seal(): void
    {
        $clinic = new Clinic;
        $clinic->id = '11111111-1111-4111-8111-111111111111';
        $clinic->name = 'SmileCare Dental Studio (Makati)';

        $patient = new Patient;
        $patient->id = '22222222-2222-4222-8222-222222222222';
        $patient->first_name = 'Maria';
        $patient->last_name = 'Clara';

        $consent = new PatientConsent;
        $consent->id = '33333333-3333-4333-8333-333333333333';
        $consent->consent_version = 'ra10173-v1.0';
        $consent->consented_at = Carbon::parse('2026-12-27T09:30:00Z');
        $consent->ip_address = '203.177.12.34';
        $consent->user_agent = 'Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/131.0';

        $service = new SealedConsentPdfService;

        $pdfFirst = $service->renderPdf($clinic, $patient, $consent);
        $pdfSecond = $service->renderPdf($clinic, $patient, $consent);

        // Byte-for-byte determinism
        $this->assertSame($pdfFirst, $pdfSecond);

        // Valid PDF 1.4 header, xref, trailer, EOF
        $this->assertStringStartsWith('%PDF-1.4', $pdfFirst);
        $this->assertStringContainsString("xref\n0 8\n", $pdfFirst);
        $this->assertStringContainsString("trailer\n<< /Size 8 /Root 1 0 R /Info 7 0 R >>\nstartxref\n", $pdfFirst);
        $this->assertStringEndsWith("%%EOF\n", $pdfFirst);

        // Detected as application/pdf by finfo
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $this->assertSame('application/pdf', $finfo->buffer($pdfFirst));

        // Contains escaped clinic name, patient name, metadata, RA 10173 text, and SHA-256 seal
        $expectedSeal = $service->computeConsentSeal($clinic, $patient, $consent);
        $this->assertSame(64, strlen($expectedSeal));
        $this->assertStringContainsString('SmileCare Dental Studio \\(Makati\\)', $pdfFirst);
        $this->assertStringContainsString('Maria Clara', $pdfFirst);
        $this->assertStringContainsString('ra10173-v1.0', $pdfFirst);
        $this->assertStringContainsString('2026-12-27T09:30:00Z', $pdfFirst);
        $this->assertStringContainsString('203.177.12.34', $pdfFirst);
        $this->assertStringContainsString('Republic Act No. 10173', $pdfFirst);
        $this->assertStringContainsString('SHA-256 Consent Seal: '.$expectedSeal, $pdfFirst);
    }
}
