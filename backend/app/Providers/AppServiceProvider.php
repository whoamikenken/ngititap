<?php

declare(strict_types=1);

namespace App\Providers;

use App\Contracts\SmsTransportInterface;
use App\Services\Sms\LogSmsTransport;
use App\Tenancy\TenantContext;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        $this->app->singleton(TenantContext::class, fn (): TenantContext => new TenantContext);
        $this->app->singleton(SmsTransportInterface::class, LogSmsTransport::class);
    }

    public function boot(): void
    {
        RateLimiter::for('patient-register', function (Request $request): Limit {
            $slug = (string) ($request->route('slug') ?? 'unknown');

            return Limit::perMinute(10)->by($slug.'|'.$request->ip());
        });

        RateLimiter::for('auth-login', function (Request $request): Limit {
            $email = strtolower((string) $request->input('email', ''));

            return Limit::perMinute(10)->by($email.'|'.$request->ip());
        });
    }
}
