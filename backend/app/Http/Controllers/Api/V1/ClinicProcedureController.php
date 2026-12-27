<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Http\Requests\Api\V1\StoreClinicProcedureRequest;
use App\Http\Requests\Api\V1\UpdateClinicProcedureRequest;
use App\Models\AuditLog;
use App\Models\ClinicProcedure;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Gate;
use Symfony\Component\HttpFoundation\Response;

class ClinicProcedureController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/clinic/procedures
     * Staff-readable clinic fee & procedure catalog.
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('viewAny', ClinicProcedure::class)) {
            return response()->json([
                'message' => 'Only clinic staff may view the clinic procedure catalog.',
            ], Response::HTTP_FORBIDDEN);
        }

        $query = ClinicProcedure::query();

        $activeParam = strtolower(trim((string) $request->query('active', 'all')));
        if (in_array($activeParam, ['true', '1', 'yes'], true)) {
            $query->where('is_active', true);
        } elseif (in_array($activeParam, ['false', '0', 'no'], true)) {
            $query->where('is_active', false);
        }

        $publicOnly = filter_var($request->query('public_only', false), FILTER_VALIDATE_BOOLEAN);
        if ($publicOnly) {
            $query->where('is_public_on_landing', true);
        }

        $category = trim((string) $request->query('category', ''));
        if ($category !== '' && strtolower($category) !== 'all') {
            $query->where('category', $category);
        }

        $search = trim((string) $request->query('q', ''));
        if ($search !== '') {
            $like = '%'.$search.'%';
            $query->where(function ($q) use ($like): void {
                $q->where('name', 'ilike', $like)
                    ->orWhere('code', 'ilike', $like)
                    ->orWhere('category', 'ilike', $like)
                    ->orWhere('description', 'ilike', $like);
            });
        }

        $procedures = $query
            ->orderBy('category')
            ->orderBy('name')
            ->get();

        $categories = ClinicProcedure::query()
            ->distinct()
            ->orderBy('category')
            ->pluck('category')
            ->values()
            ->all();

        return response()->json([
            'data' => $procedures->map(fn (ClinicProcedure $proc): array => $this->serialize($proc))->values(),
            'meta' => [
                'total' => $procedures->count(),
                'active_count' => $procedures->where('is_active', true)->count(),
                'public_count' => $procedures->where('is_public_on_landing', true)->count(),
                'categories' => $categories,
            ],
        ]);
    }

    /**
     * POST /api/v1/clinic/procedures
     * Owner-only creation of a procedure & standard fee entry.
     */
    public function store(StoreClinicProcedureRequest $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        if (! Gate::forUser($user)->allows('create', ClinicProcedure::class)) {
            return response()->json([
                'message' => 'Only clinic owners may manage the procedure & fee catalog.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        if (! empty($data['code'])) {
            $duplicate = ClinicProcedure::query()
                ->whereRaw('UPPER(code) = ?', [strtoupper((string) $data['code'])])
                ->exists();

            if ($duplicate) {
                return response()->json([
                    'message' => 'A procedure with this code already exists in your clinic catalog.',
                    'errors' => [
                        'code' => ['This procedure code is already in use for this clinic.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $procedure = ClinicProcedure::query()->create([
            'clinic_id' => $clinic->id,
            'code' => $data['code'] ?? null,
            'name' => $data['name'],
            'category' => $data['category'] ?? 'General Dentistry',
            'description' => $data['description'] ?? null,
            'default_price_centavos' => (int) $data['default_price_centavos'],
            'default_duration_minutes' => (int) ($data['default_duration_minutes'] ?? 30),
            'is_vat_exempt_eligible' => (bool) ($data['is_vat_exempt_eligible'] ?? false),
            'is_public_on_landing' => (bool) ($data['is_public_on_landing'] ?? false),
            'is_active' => (bool) ($data['is_active'] ?? true),
        ]);

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic_procedure.created',
            'auditable_type' => ClinicProcedure::class,
            'auditable_id' => $procedure->id,
            'metadata_json' => [
                'code' => $procedure->code,
                'name' => $procedure->name,
                'category' => $procedure->category,
                'default_price_centavos' => $procedure->default_price_centavos,
                'is_public_on_landing' => $procedure->is_public_on_landing,
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Procedure added to clinic catalog.',
            'procedure' => $this->serialize($procedure),
        ], Response::HTTP_CREATED);
    }

    /**
     * PATCH /api/v1/clinic/procedures/{procedureId}
     * Owner-only update of a procedure & standard fee entry.
     */
    public function update(UpdateClinicProcedureRequest $request, string $procedureId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $procedure = ClinicProcedure::query()->find($procedureId);
        if ($procedure === null) {
            return response()->json(['message' => 'Procedure not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('update', $procedure)) {
            return response()->json([
                'message' => 'Only clinic owners may manage the procedure & fee catalog.',
            ], Response::HTTP_FORBIDDEN);
        }

        $data = $request->validated();

        if (array_key_exists('code', $data) && $data['code'] !== null) {
            $duplicate = ClinicProcedure::query()
                ->where('id', '!=', $procedure->id)
                ->whereRaw('UPPER(code) = ?', [strtoupper((string) $data['code'])])
                ->exists();

            if ($duplicate) {
                return response()->json([
                    'message' => 'A procedure with this code already exists in your clinic catalog.',
                    'errors' => [
                        'code' => ['This procedure code is already in use for this clinic.'],
                    ],
                ], Response::HTTP_UNPROCESSABLE_ENTITY);
            }
        }

        $procedure->fill($data);
        $procedure->save();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic_procedure.updated',
            'auditable_type' => ClinicProcedure::class,
            'auditable_id' => $procedure->id,
            'metadata_json' => [
                'updated_fields' => array_keys($data),
                'default_price_centavos' => $procedure->default_price_centavos,
                'is_active' => $procedure->is_active,
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Procedure updated.',
            'procedure' => $this->serialize($procedure),
        ]);
    }

    /**
     * DELETE /api/v1/clinic/procedures/{procedureId}
     * Owner-only soft-delete (NEVER hard-delete).
     */
    public function destroy(Request $request, string $procedureId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $procedure = ClinicProcedure::query()->find($procedureId);
        if ($procedure === null) {
            return response()->json(['message' => 'Procedure not found.'], Response::HTTP_NOT_FOUND);
        }

        if (! Gate::forUser($user)->allows('delete', $procedure)) {
            return response()->json([
                'message' => 'Only clinic owners may manage the procedure & fee catalog.',
            ], Response::HTTP_FORBIDDEN);
        }

        $procedure->delete();

        AuditLog::query()->create([
            'clinic_id' => $clinic->id,
            'actor_user_id' => $user->id,
            'action' => 'clinic_procedure.archived',
            'auditable_type' => ClinicProcedure::class,
            'auditable_id' => $procedure->id,
            'metadata_json' => [
                'code' => $procedure->code,
                'name' => $procedure->name,
            ],
            'ip_address' => $request->ip(),
        ]);

        Cache::forget($clinic->landingCacheKey());

        return response()->json([
            'message' => 'Procedure archived from catalog.',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serialize(ClinicProcedure $procedure): array
    {
        return [
            'id' => $procedure->id,
            'clinic_id' => $procedure->clinic_id,
            'code' => $procedure->code,
            'name' => $procedure->name,
            'category' => $procedure->category,
            'description' => $procedure->description,
            'default_price_centavos' => $procedure->default_price_centavos,
            'default_duration_minutes' => $procedure->default_duration_minutes,
            'is_vat_exempt_eligible' => $procedure->is_vat_exempt_eligible,
            'is_public_on_landing' => $procedure->is_public_on_landing,
            'is_active' => $procedure->is_active,
            'created_at' => $procedure->created_at?->toIso8601String(),
            'updated_at' => $procedure->updated_at?->toIso8601String(),
        ];
    }
}
