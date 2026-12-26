<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * When a request arrives via a trusted proxy (e.g. Cloudflare Tunnel / Cloudflare Edge)
 * and carries a valid CF-Connecting-IP header, normalize X-Forwarded-For so
 * $request->ip() reliably captures the real client IP for RA 10173 consent logs,
 * audit_logs, and rate limiting.
 */
class ResolveCloudflareClientIp
{
    public function handle(Request $request, Closure $next): Response
    {
        if ($request->isFromTrustedProxy()) {
            $cfIp = $request->headers->get('CF-Connecting-IP');

            if (is_string($cfIp)) {
                $trimmed = trim($cfIp);

                if ($trimmed !== '' && filter_var($trimmed, FILTER_VALIDATE_IP) !== false) {
                    $request->headers->set('X-Forwarded-For', $trimmed);
                }
            }
        }

        return $next($request);
    }
}
