<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use App\Tenancy\TenantContext;
use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use JsonException;
use Symfony\Component\HttpFoundation\Response;

class EnsureIdempotency
{
    public const HEADER_KEY = 'X-Idempotency-Key';

    public const HEADER_REPLAYED = 'X-Idempotency-Replayed';

    private const MAX_KEY_LENGTH = 128;

    private const TTL_SECONDS = 86400; // 24 hours

    private const LOCK_SECONDS = 15;

    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        if (! $request->headers->has(self::HEADER_KEY)) {
            return $next($request);
        }

        $rawKey = $request->header(self::HEADER_KEY);
        if (! is_string($rawKey) || ! $this->isValidKey($rawKey)) {
            return response()->json([
                'message' => 'Invalid X-Idempotency-Key header. Provide 1 to 128 printable ASCII characters with no whitespace.',
            ], Response::HTTP_BAD_REQUEST);
        }

        $clinicId = $this->tenantContext->clinicId();
        $userId = $request->user()?->getAuthIdentifier();

        // Fail closed if tenant or authenticated actor context is missing so keys are never unscoped.
        if ($clinicId === null || $userId === null) {
            return response()->json([
                'message' => 'Idempotency requires an active clinic tenant and authenticated user context.',
            ], Response::HTTP_FORBIDDEN);
        }

        $method = strtoupper($request->getMethod());
        $path = ltrim($request->getPathInfo(), '/');
        $scopeHash = hash('sha256', implode('|', [
            $clinicId,
            (string) $userId,
            $method,
            $path,
            $rawKey,
        ]));

        // Strictly tenant-prefixed cache keys (`clinic:{clinic_id}:...`)
        $cacheKey = "clinic:{$clinicId}:idempotency:{$scopeHash}";
        $lockKey = "clinic:{$clinicId}:idempotency:lock:{$scopeHash}";
        $requestHash = $this->computePayloadHash($request);

        $cachedResponse = $this->resolveCachedResponse($cacheKey, $requestHash);
        if ($cachedResponse !== null) {
            return $cachedResponse;
        }

        $lock = Cache::lock($lockKey, self::LOCK_SECONDS);
        if (! $lock->get()) {
            return response()->json([
                'message' => 'A request with this X-Idempotency-Key is currently being processed. Please retry shortly.',
            ], Response::HTTP_CONFLICT);
        }

        try {
            // Double-check cache after acquiring lock to prevent race-condition duplicates
            $cachedResponse = $this->resolveCachedResponse($cacheKey, $requestHash);
            if ($cachedResponse !== null) {
                return $cachedResponse;
            }

            /** @var Response $response */
            $response = $next($request);

            // Cache only successful 2xx responses so transient 5xx or validation errors remain safely retryable
            $status = $response->getStatusCode();
            if ($status >= 200 && $status < 300) {
                $body = $response->getContent();
                Cache::put($cacheKey, [
                    'request_hash' => $requestHash,
                    'status' => $status,
                    'content_type' => $response->headers->get('Content-Type', 'application/json'),
                    'body' => is_string($body) ? $body : '',
                ], now()->addSeconds(self::TTL_SECONDS));
            }

            return $response;
        } finally {
            $lock->release();
        }
    }

    private function isValidKey(string $key): bool
    {
        $length = strlen($key);
        if ($length < 1 || $length > self::MAX_KEY_LENGTH) {
            return false;
        }

        // Visible printable ASCII characters only (0x21..0x7E)
        return preg_match('/^[\x21-\x7E]{1,128}$/', $key) === 1;
    }

    private function resolveCachedResponse(string $cacheKey, string $requestHash): ?Response
    {
        $cached = Cache::get($cacheKey);
        if (! is_array($cached)) {
            return null;
        }

        if (($cached['request_hash'] ?? null) !== $requestHash) {
            return response()->json([
                'message' => 'X-Idempotency-Key has already been used with a different request payload.',
            ], Response::HTTP_CONFLICT);
        }

        $status = is_int($cached['status'] ?? null) ? $cached['status'] : Response::HTTP_OK;
        $body = is_string($cached['body'] ?? null) ? $cached['body'] : '';
        $contentType = is_string($cached['content_type'] ?? null)
            ? $cached['content_type']
            : 'application/json';

        return response($body, $status, [
            'Content-Type' => $contentType,
            self::HEADER_REPLAYED => 'true',
        ]);
    }

    private function computePayloadHash(Request $request): string
    {
        $rawContent = (string) $request->getContent();

        if ($rawContent !== '') {
            try {
                $decoded = json_decode($rawContent, true, 512, JSON_THROW_ON_ERROR);
                if (is_array($decoded)) {
                    $normalized = $this->canonicalizeArray($decoded);
                    $encoded = json_encode($normalized, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

                    return hash('sha256', $encoded);
                }
            } catch (JsonException) {
                return hash('sha256', $rawContent);
            }
        }

        $all = $request->request->all();
        if ($all !== []) {
            $normalized = $this->canonicalizeArray($all);

            return hash('sha256', (string) json_encode($normalized, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES));
        }

        return hash('sha256', $rawContent);
    }

    /**
     * Recursively sort associative array keys for deterministic payload hashing
     * while preserving element order of sequential lists.
     *
     * @param  array<array-key, mixed>  $data
     * @return array<array-key, mixed>
     */
    private function canonicalizeArray(array $data): array
    {
        if (! array_is_list($data)) {
            ksort($data);
        }

        foreach ($data as $key => $value) {
            if (is_array($value)) {
                $data[$key] = $this->canonicalizeArray($value);
            }
        }

        return $data;
    }
}
