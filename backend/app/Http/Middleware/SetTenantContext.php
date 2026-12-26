<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Tenancy\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class SetTenantContext
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        $clinic = $this->tenantContext->resolveFromRequest($request);

        if ($clinic === null) {
            return response()->json([
                'message' => 'Clinic tenant could not be resolved. Provide a valid clinic slug via route, X-Clinic-Slug header, or subdomain.',
            ], Response::HTTP_NOT_FOUND);
        }

        return $this->tenantContext->runInTransaction($clinic, fn (): Response => $next($request));
    }
}
