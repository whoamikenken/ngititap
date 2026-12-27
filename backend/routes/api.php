<?php

declare(strict_types=1);

use App\Http\Controllers\Api\V1\AppointmentAvailabilityController;
use App\Http\Controllers\Api\V1\AppointmentController;
use App\Http\Controllers\Api\V1\AuditLogController;
use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\AuthVerificationController;
use App\Http\Controllers\Api\V1\BillingController;
use App\Http\Controllers\Api\V1\CarePacketController;
use App\Http\Controllers\Api\V1\ClinicalNoteController;
use App\Http\Controllers\Api\V1\ClinicBlockedTimeController;
use App\Http\Controllers\Api\V1\ClinicLandingController;
use App\Http\Controllers\Api\V1\ClinicProcedureController;
use App\Http\Controllers\Api\V1\ClinicSettingsController;
use App\Http\Controllers\Api\V1\ClinicStaffController;
use App\Http\Controllers\Api\V1\CommissionPayoutController;
use App\Http\Controllers\Api\V1\ConsentIntakeController;
use App\Http\Controllers\Api\V1\DashboardOverviewController;
use App\Http\Controllers\Api\V1\HmoClaimController;
use App\Http\Controllers\Api\V1\InventoryController;
use App\Http\Controllers\Api\V1\LabCaseController;
use App\Http\Controllers\Api\V1\NotificationController;
use App\Http\Controllers\Api\V1\OdontogramController;
use App\Http\Controllers\Api\V1\PatientController;
use App\Http\Controllers\Api\V1\PatientFileController;
use App\Http\Controllers\Api\V1\PatientPortalController;
use App\Http\Controllers\Api\V1\PatientRegistrationController;
use App\Http\Controllers\Api\V1\ReminderController;
use App\Http\Controllers\Api\V1\ReportsController;
use App\Http\Controllers\Api\V1\SterilizationLogController;
use App\Http\Controllers\Api\V1\TreatmentPlanController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function (): void {
    // Public clinic-scoped endpoints (resolved by {slug})
    Route::middleware('tenant')->group(function (): void {
        Route::get('/clinics/{slug}/landing', [ClinicLandingController::class, 'show'])
            ->name('api.v1.clinics.landing');

        Route::get('/clinics/{slug}/logo', [ClinicLandingController::class, 'logo'])
            ->name('api.v1.clinics.logo');

        Route::post('/clinics/{slug}/patients/register', [PatientRegistrationController::class, 'store'])
            ->middleware('throttle:patient-register')
            ->name('api.v1.clinics.patients.register');

        // Zone 2 Patient OTP & Password Reset Verification (tenant-scoped via X-Clinic-Slug or subdomain)
        Route::post('/auth/patient/otp/send', [AuthVerificationController::class, 'sendPatientOtp'])
            ->middleware('throttle:auth-otp-send')
            ->name('api.v1.auth.patient.otp.send');

        Route::post('/auth/patient/register', [PatientRegistrationController::class, 'store'])
            ->middleware('throttle:patient-register')
            ->name('api.v1.auth.patient.register');

        Route::post('/auth/password/send-code', [AuthVerificationController::class, 'sendPasswordResetCode'])
            ->middleware('throttle:auth-password-code')
            ->name('api.v1.auth.password.send-code');

        Route::post('/auth/password/reset', [AuthVerificationController::class, 'resetPassword'])
            ->middleware('throttle:auth-password-reset')
            ->name('api.v1.auth.password.reset');
    });

    // Global authentication endpoints
    Route::post('/auth/login', [AuthController::class, 'login'])
        ->middleware('throttle:auth-login')
        ->name('api.v1.auth.login');

    Route::middleware('auth:sanctum')->group(function (): void {
        Route::get('/auth/me', [AuthController::class, 'me'])
            ->name('api.v1.auth.me');

        Route::post('/auth/logout', [AuthController::class, 'logout'])
            ->name('api.v1.auth.logout');

        // Authenticated tenant-scoped endpoints (resolved by X-Clinic-Slug or subdomain)
        Route::middleware('tenant')->group(function (): void {
            Route::patch('/clinic/landing-config', [ClinicLandingController::class, 'update'])
                ->name('api.v1.clinic.landing-config.update');

            // Owner-only Clinic Profile Settings & Staff Roster Management
            Route::get('/clinic/settings', [ClinicSettingsController::class, 'show'])
                ->name('api.v1.clinic.settings.show');
            Route::patch('/clinic/settings', [ClinicSettingsController::class, 'update'])
                ->name('api.v1.clinic.settings.update');
            Route::post('/clinic/logo', [ClinicSettingsController::class, 'uploadLogo'])
                ->name('api.v1.clinic.logo.upload');
            Route::delete('/clinic/logo', [ClinicSettingsController::class, 'deleteLogo'])
                ->name('api.v1.clinic.logo.delete');
            Route::get('/clinic/staff', [ClinicStaffController::class, 'index'])
                ->name('api.v1.clinic.staff.index');
            Route::post('/clinic/staff/invite', [ClinicStaffController::class, 'invite'])
                ->name('api.v1.clinic.staff.invite');
            Route::patch('/clinic/staff/{membershipId}', [ClinicStaffController::class, 'update'])
                ->whereUuid('membershipId')
                ->name('api.v1.clinic.staff.update');
            Route::post('/clinic/staff/{membershipId}/avatar', [ClinicStaffController::class, 'uploadAvatar'])
                ->whereUuid('membershipId')
                ->name('api.v1.clinic.staff.avatar');

            // Active clinic practitioners roster (all authenticated clinic members; excludes commission_rate_bps)
            Route::get('/clinic/dentists', [ClinicStaffController::class, 'dentists'])
                ->name('api.v1.clinic.dentists.index');

            // Operations Overview & Financial / Commission Reports
            Route::get('/dashboard/overview', [DashboardOverviewController::class, 'show'])
                ->name('api.v1.dashboard.overview');
            Route::get('/reports/summary', [ReportsController::class, 'summary'])
                ->name('api.v1.reports.summary');
            Route::get('/reports/commissions', [ReportsController::class, 'commissions'])
                ->name('api.v1.reports.commissions');
            Route::get('/reports/my-commissions', [ReportsController::class, 'myCommissions'])
                ->name('api.v1.reports.my-commissions');
            Route::get('/reports/bir-or-summary', [ReportsController::class, 'birOrSummary'])
                ->name('api.v1.reports.bir-or-summary');

            // Patient Portal self-service (strictly scoped to auth()->id() via RLS + user_id; NEVER exposes clinical_notes)
            Route::get('/patient/me', [PatientController::class, 'me'])
                ->name('api.v1.patient.me');
            Route::patch('/patient/me', [PatientPortalController::class, 'updateProfile'])
                ->name('api.v1.patient.me.update');
            Route::get('/patient/me/appointments', [PatientPortalController::class, 'appointments'])
                ->name('api.v1.patient.me.appointments.index');
            Route::post('/patient/me/appointments', [PatientPortalController::class, 'storeAppointment'])
                ->name('api.v1.patient.me.appointments.store');
            Route::post('/patient/me/appointments/{appointmentId}/cancel', [PatientPortalController::class, 'cancelAppointment'])
                ->whereUuid('appointmentId')
                ->name('api.v1.patient.me.appointments.cancel');
            Route::get('/patient/me/treatments', [PatientPortalController::class, 'treatments'])
                ->name('api.v1.patient.me.treatments');
            Route::get('/patient/me/files', [PatientPortalController::class, 'files'])
                ->name('api.v1.patient.me.files');
            Route::get('/patient/me/consents', [PatientPortalController::class, 'consents'])
                ->name('api.v1.patient.me.consents.index');
            Route::post('/patient/me/consents', [PatientPortalController::class, 'storeConsent'])
                ->name('api.v1.patient.me.consents.store');
            Route::get('/patient/me/care-packets', [PatientPortalController::class, 'carePackets'])
                ->name('api.v1.patient.me.care-packets.index');
            Route::post('/patient/me/care-packets/{packetId}/acknowledge', [PatientPortalController::class, 'acknowledgeCarePacket'])
                ->whereUuid('packetId')
                ->name('api.v1.patient.me.care-packets.acknowledge');

            // In-App Notifications (scoped to auth()->id() in active clinic)
            Route::get('/notifications', [NotificationController::class, 'index'])
                ->name('api.v1.notifications.index');
            Route::post('/notifications/read-all', [NotificationController::class, 'markAllRead'])
                ->name('api.v1.notifications.read-all');
            Route::post('/notifications/{notificationId}/read', [NotificationController::class, 'markRead'])
                ->whereUuid('notificationId')
                ->name('api.v1.notifications.read');

            // Clinician Post-Procedure Care & Rx Packets (clinical staff RBAC + RA 9484 soft-delete)
            Route::get('/patients/{patientId}/care-packets', [CarePacketController::class, 'index'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.care-packets.index');
            Route::post('/patients/{patientId}/care-packets', [CarePacketController::class, 'store'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.care-packets.store');
            Route::delete('/patients/{patientId}/care-packets/{packetId}', [CarePacketController::class, 'destroy'])
                ->whereUuid(['patientId', 'packetId'])
                ->name('api.v1.patients.care-packets.destroy');

            // Digital Consent & Intake Admin (RA 10173 compliance registry + chairside capture)
            Route::get('/consents', [ConsentIntakeController::class, 'index'])
                ->name('api.v1.consents.index');
            Route::get('/consents/{consentId}/signed-url', [ConsentIntakeController::class, 'signedUrl'])
                ->whereUuid('consentId')
                ->name('api.v1.consents.signed-url');
            Route::post('/patients/{patientId}/consents', [ConsentIntakeController::class, 'store'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.consents.store');

            // Staff Patient Directory & Clinical Chart CRUD (soft-delete only; RA 9484)
            Route::get('/patients', [PatientController::class, 'index'])
                ->name('api.v1.patients.index');
            Route::post('/patients', [PatientController::class, 'store'])
                ->middleware('idempotent')
                ->name('api.v1.patients.store');
            Route::get('/patients/{patientId}', [PatientController::class, 'show'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.show');
            Route::patch('/patients/{patientId}', [PatientController::class, 'update'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.update');
            Route::delete('/patients/{patientId}', [PatientController::class, 'destroy'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.destroy');
            Route::post('/patients/{patientId}/restore', [PatientController::class, 'restore'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.restore');

            // Staff Schedule & Walk-In Queue (soft-delete only; RA 9484)
            Route::get('/appointments', [AppointmentController::class, 'index'])
                ->name('api.v1.appointments.index');
            Route::post('/appointments', [AppointmentController::class, 'store'])
                ->middleware('idempotent')
                ->name('api.v1.appointments.store');
            Route::get('/appointments/{appointmentId}', [AppointmentController::class, 'show'])
                ->whereUuid('appointmentId')
                ->name('api.v1.appointments.show');
            Route::patch('/appointments/{appointmentId}', [AppointmentController::class, 'update'])
                ->whereUuid('appointmentId')
                ->name('api.v1.appointments.update');
            Route::patch('/appointments/{appointmentId}/status', [AppointmentController::class, 'transitionStatus'])
                ->whereUuid('appointmentId')
                ->middleware('idempotent')
                ->name('api.v1.appointments.status');
            Route::post('/appointments/{appointmentId}/approve', [AppointmentController::class, 'approve'])
                ->whereUuid('appointmentId')
                ->name('api.v1.appointments.approve');
            Route::post('/appointments/{appointmentId}/decline', [AppointmentController::class, 'decline'])
                ->whereUuid('appointmentId')
                ->name('api.v1.appointments.decline');
            Route::delete('/appointments/{appointmentId}', [AppointmentController::class, 'destroy'])
                ->whereUuid('appointmentId')
                ->name('api.v1.appointments.destroy');

            // 5-Surface FDI Odontogram (clinical mutations restricted to dentists & hygienists; RA 9484 soft-delete)
            Route::get('/patients/{patientId}/odontogram', [OdontogramController::class, 'index'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.odontogram.index');
            Route::post('/patients/{patientId}/odontogram', [OdontogramController::class, 'store'])
                ->whereUuid('patientId')
                ->middleware('idempotent')
                ->name('api.v1.patients.odontogram.store');
            Route::delete('/patients/{patientId}/odontogram/{entryId}', [OdontogramController::class, 'destroy'])
                ->whereUuid(['patientId', 'entryId'])
                ->name('api.v1.patients.odontogram.destroy');
            Route::get('/patients/{patientId}/odontogram/snapshots', [OdontogramController::class, 'snapshots'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.odontogram.snapshots.index');
            Route::post('/patients/{patientId}/odontogram/snapshots', [OdontogramController::class, 'storeSnapshot'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.odontogram.snapshots.store');

            // Phased Treatment Plans (staff read; clinical mutations restricted to dentists & hygienists; RA 9484 soft-delete)
            Route::get('/patients/{patientId}/treatment-plans', [TreatmentPlanController::class, 'index'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.treatment-plans.index');
            Route::post('/patients/{patientId}/treatment-plans', [TreatmentPlanController::class, 'store'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.treatment-plans.store');
            Route::get('/patients/{patientId}/treatment-plans/{planId}', [TreatmentPlanController::class, 'show'])
                ->whereUuid(['patientId', 'planId'])
                ->name('api.v1.patients.treatment-plans.show');
            Route::patch('/patients/{patientId}/treatment-plans/{planId}', [TreatmentPlanController::class, 'update'])
                ->whereUuid(['patientId', 'planId'])
                ->name('api.v1.patients.treatment-plans.update');
            Route::post('/patients/{patientId}/treatment-plans/{planId}/approve', [TreatmentPlanController::class, 'approve'])
                ->whereUuid(['patientId', 'planId'])
                ->name('api.v1.patients.treatment-plans.approve');
            Route::delete('/patients/{patientId}/treatment-plans/{planId}', [TreatmentPlanController::class, 'destroy'])
                ->whereUuid(['patientId', 'planId'])
                ->name('api.v1.patients.treatment-plans.destroy');
            Route::post('/patients/{patientId}/treatment-plans/{planId}/items', [TreatmentPlanController::class, 'storeItem'])
                ->whereUuid(['patientId', 'planId'])
                ->name('api.v1.patients.treatment-plans.items.store');
            Route::patch('/patients/{patientId}/treatment-plans/{planId}/items/{itemId}', [TreatmentPlanController::class, 'updateItem'])
                ->whereUuid(['patientId', 'planId', 'itemId'])
                ->name('api.v1.patients.treatment-plans.items.update');
            Route::delete('/patients/{patientId}/treatment-plans/{planId}/items/{itemId}', [TreatmentPlanController::class, 'destroyItem'])
                ->whereUuid(['patientId', 'planId', 'itemId'])
                ->name('api.v1.patients.treatment-plans.items.destroy');

            // Private Clinical SOAP Notes (STRICT RBAC: clinical roles only; receptionist & patient blocked on read & write)
            Route::get('/patients/{patientId}/clinical-notes', [ClinicalNoteController::class, 'index'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.clinical-notes.index');
            Route::post('/patients/{patientId}/clinical-notes', [ClinicalNoteController::class, 'store'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.clinical-notes.store');
            Route::get('/patients/{patientId}/clinical-notes/{noteId}', [ClinicalNoteController::class, 'show'])
                ->whereUuid(['patientId', 'noteId'])
                ->name('api.v1.patients.clinical-notes.show');
            Route::patch('/patients/{patientId}/clinical-notes/{noteId}', [ClinicalNoteController::class, 'update'])
                ->whereUuid(['patientId', 'noteId'])
                ->name('api.v1.patients.clinical-notes.update');
            Route::delete('/patients/{patientId}/clinical-notes/{noteId}', [ClinicalNoteController::class, 'destroy'])
                ->whereUuid(['patientId', 'noteId'])
                ->name('api.v1.patients.clinical-notes.destroy');

            // Private Clinical Media & Sealed RA 10173 Consent PDFs (short-lived signed URLs; RA 9484 soft-delete)
            Route::get('/patients/{patientId}/files', [PatientFileController::class, 'index'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.files.index');
            Route::post('/patients/{patientId}/files', [PatientFileController::class, 'store'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.files.store');
            Route::get('/patients/{patientId}/files/{fileId}/signed-url', [PatientFileController::class, 'signedUrl'])
                ->whereUuid(['patientId', 'fileId'])
                ->name('api.v1.patients.files.signed-url');
            Route::delete('/patients/{patientId}/files/{fileId}', [PatientFileController::class, 'destroy'])
                ->whereUuid(['patientId', 'fileId'])
                ->name('api.v1.patients.files.destroy');

            // Billing Ledger, Philippine BIR / SC-PWD Math & Installments (no hard deletes)
            Route::get('/invoices', [BillingController::class, 'index'])
                ->name('api.v1.invoices.index');
            Route::post('/invoices', [BillingController::class, 'store'])
                ->middleware('idempotent')
                ->name('api.v1.invoices.store');
            Route::get('/invoices/{invoiceId}', [BillingController::class, 'show'])
                ->whereUuid('invoiceId')
                ->name('api.v1.invoices.show');
            Route::post('/invoices/{invoiceId}/payments', [BillingController::class, 'storePayment'])
                ->whereUuid('invoiceId')
                ->middleware('idempotent')
                ->name('api.v1.invoices.payments.store');
            Route::post('/invoices/{invoiceId}/void', [BillingController::class, 'void'])
                ->whereUuid('invoiceId')
                ->name('api.v1.invoices.void');
            Route::post('/invoices/{invoiceId}/official-receipt', [BillingController::class, 'issueOfficialReceipt'])
                ->whereUuid('invoiceId')
                ->middleware('idempotent')
                ->name('api.v1.invoices.official-receipt');

            // Patient Reminders & Background Delivery Queue (Redis Queues + Mail/SMS adapters)
            Route::get('/reminders', [ReminderController::class, 'index'])
                ->name('api.v1.reminders.index');
            Route::post('/reminders', [ReminderController::class, 'store'])
                ->name('api.v1.reminders.store');
            Route::post('/reminders/dispatch-pending', [ReminderController::class, 'dispatchPending'])
                ->name('api.v1.reminders.dispatch-pending');
            Route::post('/reminders/{reminderId}/send-now', [ReminderController::class, 'sendNow'])
                ->whereUuid('reminderId')
                ->name('api.v1.reminders.send-now');
            Route::post('/reminders/{reminderId}/cancel', [ReminderController::class, 'cancel'])
                ->whereUuid('reminderId')
                ->name('api.v1.reminders.cancel');

            // Clinic Inventory & Dental Lab Case Tracking (soft-delete only; RA 9484 retention & audit logs)
            Route::get('/inventory', [InventoryController::class, 'index'])
                ->name('api.v1.inventory.index');
            Route::post('/inventory', [InventoryController::class, 'store'])
                ->name('api.v1.inventory.store');
            Route::get('/inventory/{itemId}', [InventoryController::class, 'show'])
                ->whereUuid('itemId')
                ->name('api.v1.inventory.show');
            Route::patch('/inventory/{itemId}', [InventoryController::class, 'update'])
                ->whereUuid('itemId')
                ->name('api.v1.inventory.update');
            Route::post('/inventory/{itemId}/adjust', [InventoryController::class, 'adjust'])
                ->whereUuid('itemId')
                ->name('api.v1.inventory.adjust');
            Route::delete('/inventory/{itemId}', [InventoryController::class, 'destroy'])
                ->whereUuid('itemId')
                ->name('api.v1.inventory.destroy');

            Route::get('/lab-cases', [LabCaseController::class, 'index'])
                ->name('api.v1.lab-cases.index');
            Route::post('/lab-cases', [LabCaseController::class, 'store'])
                ->name('api.v1.lab-cases.store');
            Route::get('/lab-cases/{caseId}', [LabCaseController::class, 'show'])
                ->whereUuid('caseId')
                ->name('api.v1.lab-cases.show');
            Route::patch('/lab-cases/{caseId}', [LabCaseController::class, 'update'])
                ->whereUuid('caseId')
                ->name('api.v1.lab-cases.update');
            Route::patch('/lab-cases/{caseId}/status', [LabCaseController::class, 'transitionStatus'])
                ->whereUuid('caseId')
                ->name('api.v1.lab-cases.status');
            Route::delete('/lab-cases/{caseId}', [LabCaseController::class, 'destroy'])
                ->whereUuid('caseId')
                ->name('api.v1.lab-cases.destroy');

            // Autoclave Sterilization Logs (RLS + RA 9484 soft-delete + audit logs)
            Route::get('/sterilization-logs', [SterilizationLogController::class, 'index'])
                ->name('api.v1.sterilization-logs.index');
            Route::post('/sterilization-logs', [SterilizationLogController::class, 'store'])
                ->name('api.v1.sterilization-logs.store');
            Route::patch('/sterilization-logs/{logId}', [SterilizationLogController::class, 'update'])
                ->whereUuid('logId')
                ->name('api.v1.sterilization-logs.update');
            Route::delete('/sterilization-logs/{logId}', [SterilizationLogController::class, 'destroy'])
                ->whereUuid('logId')
                ->name('api.v1.sterilization-logs.destroy');

            // HMO & Insurance Claims Tracker (RLS + soft-delete + audit logs)
            Route::get('/hmo-claims', [HmoClaimController::class, 'index'])
                ->name('api.v1.hmo-claims.index');
            Route::post('/hmo-claims', [HmoClaimController::class, 'store'])
                ->name('api.v1.hmo-claims.store');
            Route::patch('/hmo-claims/{claimId}', [HmoClaimController::class, 'update'])
                ->whereUuid('claimId')
                ->name('api.v1.hmo-claims.update');
            Route::delete('/hmo-claims/{claimId}', [HmoClaimController::class, 'destroy'])
                ->whereUuid('claimId')
                ->name('api.v1.hmo-claims.destroy');

            // --- Feature 1 & 5: Clinic Procedure Catalog, Treatment Plan -> Invoice Bridge, & Commission Payout Settlements ---
            Route::get('/clinic/procedures', [ClinicProcedureController::class, 'index'])
                ->name('api.v1.clinic.procedures.index');
            Route::post('/clinic/procedures', [ClinicProcedureController::class, 'store'])
                ->name('api.v1.clinic.procedures.store');
            Route::patch('/clinic/procedures/{procedureId}', [ClinicProcedureController::class, 'update'])
                ->whereUuid('procedureId')
                ->name('api.v1.clinic.procedures.update');
            Route::delete('/clinic/procedures/{procedureId}', [ClinicProcedureController::class, 'destroy'])
                ->whereUuid('procedureId')
                ->name('api.v1.clinic.procedures.destroy');

            Route::post('/patients/{patientId}/treatment-plans/{planId}/create-invoice', [TreatmentPlanController::class, 'createInvoice'])
                ->whereUuid(['patientId', 'planId'])
                ->middleware('idempotent')
                ->name('api.v1.patients.treatment-plans.create-invoice');

            Route::get('/reports/commission-payouts', [CommissionPayoutController::class, 'index'])
                ->name('api.v1.reports.commission-payouts.index');
            Route::post('/reports/commission-payouts', [CommissionPayoutController::class, 'store'])
                ->name('api.v1.reports.commission-payouts.store');
            Route::get('/reports/commission-payouts/{payoutId}', [CommissionPayoutController::class, 'show'])
                ->whereUuid('payoutId')
                ->name('api.v1.reports.commission-payouts.show');
            Route::post('/reports/commission-payouts/{payoutId}/finalize', [CommissionPayoutController::class, 'finalize'])
                ->whereUuid('payoutId')
                ->name('api.v1.reports.commission-payouts.finalize');
            Route::post('/reports/commission-payouts/{payoutId}/mark-paid', [CommissionPayoutController::class, 'markPaid'])
                ->whereUuid('payoutId')
                ->name('api.v1.reports.commission-payouts.mark-paid');
            Route::delete('/reports/commission-payouts/{payoutId}', [CommissionPayoutController::class, 'destroy'])
                ->whereUuid('payoutId')
                ->name('api.v1.reports.commission-payouts.destroy');

            // --- Feature 2 & 6 ---
            Route::get('/appointments/available-slots', [AppointmentAvailabilityController::class, 'availableSlots'])
                ->name('api.v1.appointments.available-slots');
            Route::post('/appointments/series', [AppointmentAvailabilityController::class, 'storeSeries'])
                ->middleware('idempotent')
                ->name('api.v1.appointments.series.store');
            Route::delete('/appointments/series/{seriesId}', [AppointmentAvailabilityController::class, 'cancelSeries'])
                ->whereUuid('seriesId')
                ->name('api.v1.appointments.series.cancel');
            Route::get('/clinic/blocked-times', [ClinicBlockedTimeController::class, 'index'])
                ->name('api.v1.clinic.blocked-times.index');
            Route::post('/clinic/blocked-times', [ClinicBlockedTimeController::class, 'store'])
                ->name('api.v1.clinic.blocked-times.store');
            Route::delete('/clinic/blocked-times/{id}', [ClinicBlockedTimeController::class, 'destroy'])
                ->whereUuid('id')
                ->name('api.v1.clinic.blocked-times.destroy');

            // --- Feature 3 & 7 ---
            Route::get('/audit-logs', [AuditLogController::class, 'index'])
                ->name('api.v1.audit-logs.index');
            Route::get('/audit-logs/export', [AuditLogController::class, 'export'])
                ->name('api.v1.audit-logs.export');
            Route::get('/patients/duplicates', [PatientController::class, 'duplicates'])
                ->name('api.v1.patients.duplicates');
            Route::post('/patients/{patientId}/portal-invite', [PatientController::class, 'portalInvite'])
                ->whereUuid('patientId')
                ->name('api.v1.patients.portal-invite');
        });
    });
});
