<?php

declare(strict_types=1);

namespace App\Services;

use App\Models\Clinic;
use App\Models\Patient;
use App\Models\PatientConsent;
use App\Models\PatientFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;

/**
 * Pure-PHP deterministic PDF 1.4 generator for Philippine RA 10173 Data Privacy Act
 * sealed consent records. Requires no external browser or binary dependencies.
 */
class SealedConsentPdfService
{
    public const CONSENT_DECLARATION = 'I hereby voluntarily give my explicit consent under Republic Act No. 10173 (Philippine Data Privacy Act of 2012) for the above-named dental clinic to collect, process, and securely store my personal and sensitive health information for dental care, clinical charting, billing, and statutory 10-year retention under Republic Act No. 9484 (Philippine Dental Act of 2007).';

    /**
     * Generate a deterministic sealed RA 10173 consent PDF, upload it to private S3/MinIO storage,
     * persist the tenant-scoped patient_files record, and link it to patient_consents.sealed_pdf_file_id.
     */
    public function generateAndStore(
        Clinic $clinic,
        Patient $patient,
        PatientConsent $consent,
        ?string $uploadedByUserId = null,
    ): PatientFile {
        $storageKey = sprintf(
            'clinics/%s/patients/%s/consents/%s.pdf',
            $clinic->id,
            $patient->id,
            $consent->id,
        );

        $pdfBytes = $this->renderPdf($clinic, $patient, $consent);
        $sha256Hash = hash('sha256', $pdfBytes);

        $patientFile = PatientFile::query()->create([
            'clinic_id' => $clinic->id,
            'patient_id' => $patient->id,
            'uploaded_by_user_id' => $uploadedByUserId,
            'category' => PatientFile::CATEGORY_SEALED_CONSENT_PDF,
            'original_filename' => sprintf('ra10173-consent-%s.pdf', $consent->id),
            'storage_key' => $storageKey,
            'mime_type' => 'application/pdf',
            'size_bytes' => strlen($pdfBytes),
            'sha256_hash' => $sha256Hash,
            'notes' => sprintf(
                'Sealed RA 10173 privacy consent PDF (version %s).',
                $consent->consent_version,
            ),
        ]);

        $consent->sealed_pdf_file_id = $patientFile->id;
        $consent->save();

        // Execute S3/MinIO object upload strictly after the PostgreSQL transaction commits
        // so external network I/O never holds an open database write lock.
        DB::afterCommit(static function () use ($storageKey, $pdfBytes): void {
            $written = Storage::disk('s3')->put($storageKey, $pdfBytes, [
                'visibility' => 'private',
                'ContentType' => 'application/pdf',
            ]);

            if (! $written) {
                throw new RuntimeException('Unable to persist sealed RA 10173 consent PDF to private object storage.');
            }
        });

        return $patientFile;
    }

    /**
     * Compute a deterministic SHA-256 integrity seal over the canonical consent attributes.
     */
    public function computeConsentSeal(Clinic $clinic, Patient $patient, PatientConsent $consent): string
    {
        $consentedAtIso = ($consent->consented_at ?? Carbon::createFromTimestampUTC(0))
            ->copy()
            ->utc()
            ->format('Y-m-d\TH:i:s\Z');

        $canonicalPayload = implode("\n", [
            'NGITITAP-RA10173-SEAL-V1',
            'clinic_id='.$clinic->id,
            'clinic_name='.$clinic->name,
            'patient_id='.$patient->id,
            'patient_name='.trim($patient->first_name.' '.$patient->last_name),
            'consent_id='.$consent->id,
            'consent_type='.(string) ($consent->consent_type ?? PatientConsent::TYPE_RA10173_PRIVACY),
            'procedure_title='.(string) ($consent->procedure_title ?? ''),
            'signature_file_id='.(string) ($consent->signature_file_id ?? ''),
            'consent_version='.$consent->consent_version,
            'consented_at='.$consentedAtIso,
            'ip_address='.(string) ($consent->ip_address ?? 'unknown'),
            'user_agent='.(string) ($consent->user_agent ?? 'unknown'),
            'declaration='.self::CONSENT_DECLARATION,
        ]);

        return hash('sha256', $canonicalPayload);
    }

    /**
     * Render a valid, deterministic, self-contained PDF 1.4 document binary.
     */
    public function renderPdf(Clinic $clinic, Patient $patient, PatientConsent $consent): string
    {
        $consentedAt = ($consent->consented_at ?? Carbon::createFromTimestampUTC(0))
            ->copy()
            ->utc();
        $consentedAtIso = $consentedAt->format('Y-m-d\TH:i:s\Z');
        $pdfDate = 'D:'.$consentedAt->format('YmdHis').'Z';

        $patientFullName = trim($patient->first_name.' '.$patient->last_name);
        $sealHash = $this->computeConsentSeal($clinic, $patient, $consent);

        /** @var list<array{font: string, size: int, text: string, gap?: int}> $lines */
        $lines = [
            ['font' => 'F2', 'size' => 15, 'text' => 'NGITITAP - SEALED RA 10173 CONSENT RECORD', 'gap' => 20],
            ['font' => 'F1', 'size' => 9, 'text' => 'Philippine Data Privacy Act of 2012 (RA 10173) & Philippine Dental Act of 2007 (RA 9484)', 'gap' => 18],
            ['font' => 'F2', 'size' => 11, 'text' => '1. Clinic & Patient Identity', 'gap' => 16],
            ['font' => 'F1', 'size' => 10, 'text' => 'Clinic Name: '.$clinic->name],
            ['font' => 'F1', 'size' => 10, 'text' => 'Clinic ID: '.$clinic->id],
            ['font' => 'F1', 'size' => 10, 'text' => 'Patient Name: '.$patientFullName],
            ['font' => 'F1', 'size' => 10, 'text' => 'Patient ID: '.$patient->id, 'gap' => 18],
            ['font' => 'F2', 'size' => 11, 'text' => '2. Consent Capture Metadata', 'gap' => 16],
            ['font' => 'F1', 'size' => 10, 'text' => 'Consent ID: '.$consent->id],
            ['font' => 'F1', 'size' => 10, 'text' => 'Consent Type: '.((string) ($consent->consent_type ?? PatientConsent::TYPE_RA10173_PRIVACY))],
            ...($consent->procedure_title !== null && trim($consent->procedure_title) !== ''
                ? [['font' => 'F1', 'size' => 10, 'text' => 'Procedure Title: '.trim($consent->procedure_title)]]
                : []),
            ...($consent->signature_file_id !== null
                ? [['font' => 'F1', 'size' => 10, 'text' => 'E-Signature File ID: '.$consent->signature_file_id.' (Captured & Verified PNG)']]
                : []),
            ['font' => 'F1', 'size' => 10, 'text' => 'Consent Version: '.$consent->consent_version],
            ['font' => 'F1', 'size' => 10, 'text' => 'Consented At (UTC): '.$consentedAtIso],
            ['font' => 'F1', 'size' => 10, 'text' => 'Client IP Address: '.((string) ($consent->ip_address ?? 'unknown'))],
        ];

        $userAgentWrapped = $this->wrapText('Client User-Agent: '.((string) ($consent->user_agent ?? 'unknown')), 82);
        foreach ($userAgentWrapped as $index => $uaLine) {
            $lines[] = [
                'font' => 'F1',
                'size' => 9,
                'text' => $uaLine,
                'gap' => $index === count($userAgentWrapped) - 1 ? 18 : 13,
            ];
        }

        $lines[] = ['font' => 'F2', 'size' => 11, 'text' => '3. Explicit RA 10173 Consent Declaration', 'gap' => 16];

        $declarationWrapped = $this->wrapText(self::CONSENT_DECLARATION, 84);
        foreach ($declarationWrapped as $index => $declLine) {
            $lines[] = [
                'font' => 'F1',
                'size' => 10,
                'text' => $declLine,
                'gap' => $index === count($declarationWrapped) - 1 ? 18 : 14,
            ];
        }

        $lines[] = ['font' => 'F2', 'size' => 11, 'text' => '4. Cryptographic Tamper-Evidence Seal', 'gap' => 16];
        $lines[] = ['font' => 'F1', 'size' => 9, 'text' => 'SHA-256 Consent Seal: '.$sealHash];
        $lines[] = ['font' => 'F1', 'size' => 9, 'text' => 'Storage Policy: Private S3/MinIO object; short-lived signed URL access only.'];
        $lines[] = ['font' => 'F1', 'size' => 9, 'text' => 'Retention Policy: RA 9484 mandatory 10-year clinical record retention (never hard-deleted).'];

        $contentStream = $this->buildPageContentStream($lines);

        $objects = [
            1 => '<< /Type /Catalog /Pages 2 0 R >>',
            2 => '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            3 => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>',
            4 => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
            5 => '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
            6 => sprintf("<< /Length %d >>\nstream\n%s\nendstream", strlen($contentStream), $contentStream),
            7 => sprintf(
                '<< /Title (%s) /Author (NgitiTap Compliance Engine) /Subject (RA 10173 Data Privacy Consent) /Creator (NgitiTap SealedConsentPdfService) /CreationDate (%s) /ModDate (%s) >>',
                $this->escapePdfText('RA 10173 Sealed Consent - '.$patientFullName),
                $pdfDate,
                $pdfDate,
            ),
        ];

        $pdf = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
        /** @var array<int, int> $offsets */
        $offsets = [0 => 0];

        foreach ($objects as $number => $body) {
            $offsets[$number] = strlen($pdf);
            $pdf .= sprintf("%d 0 obj\n%s\nendobj\n", $number, $body);
        }

        $xrefOffset = strlen($pdf);
        $objectCount = count($objects) + 1;

        $pdf .= "xref\n";
        $pdf .= sprintf("0 %d\n", $objectCount);
        $pdf .= "0000000000 65535 f \n";

        for ($i = 1; $i < $objectCount; $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }

        $pdf .= sprintf(
            "trailer\n<< /Size %d /Root 1 0 R /Info 7 0 R >>\nstartxref\n%d\n%%%%EOF\n",
            $objectCount,
            $xrefOffset,
        );

        return $pdf;
    }

    /**
     * @param  list<array{font: string, size: int, text: string, gap?: int}>  $lines
     */
    private function buildPageContentStream(array $lines): string
    {
        $commands = [
            // Horizontal rule under header
            '0.85 w 50 725 m 562 725 l S',
            'BT',
        ];

        $y = 748;
        foreach ($lines as $line) {
            if ($y < 54) {
                break;
            }

            $commands[] = sprintf(
                '/%s %d Tf 1 0 0 1 50 %d Tm (%s) Tj',
                $line['font'],
                $line['size'],
                $y,
                $this->escapePdfText($line['text']),
            );

            $y -= $line['gap'] ?? 14;
        }

        $commands[] = 'ET';

        return implode("\n", $commands);
    }

    /**
     * @return list<string>
     */
    private function wrapText(string $text, int $maxLength): array
    {
        $normalized = preg_replace('/\s+/', ' ', trim($text)) ?? '';
        if ($normalized === '') {
            return [''];
        }

        $wrapped = wordwrap($normalized, $maxLength, "\n", true);

        return array_values(explode("\n", $wrapped));
    }

    private function escapePdfText(string $text): string
    {
        // Keep printable ASCII so standard Type1 Helvetica renders deterministically across viewers
        $sanitized = preg_replace('/[^\x20-\x7E]/', '?', $text) ?? '';

        return str_replace(
            ['\\', '(', ')'],
            ['\\\\', '\\(', '\\)'],
            $sanitized,
        );
    }
}
