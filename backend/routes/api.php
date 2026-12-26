<?php

declare(strict_types=1);

use App\Http\Controllers\Api\V1\AuthController;
use App\Http\Controllers\Api\V1\ClinicLandingController;
use App\Http\Controllers\Api\V1\PatientRegistrationController;
use Illuminate\Support\Facades\Route;

Route::prefix('v1')->group(function (): void {
    // Public clinic-scoped endpoints (resolved by {slug})
    Route::middleware('tenant')->group(function (): void {
        Route::get('/clinics/{slug}/landing', [ClinicLandingController::class, 'show'])
            ->name('api.v1.clinics.landing');

        Route::post('/clinics/{slug}/patients/register', [PatientRegistrationController::class, 'store'])
            ->middleware('throttle:patient-register')
            ->name('api.v1.clinics.patients.register');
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
        });
    });
});
