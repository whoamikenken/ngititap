<?php

declare(strict_types=1);

namespace App\Support;

use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Http\Request;

final class PaginationHelper
{
    public const DEFAULT_PER_PAGE = 100;

    public const MAX_PER_PAGE = 100;

    /**
     * @return array{0: int, 1: int}
     */
    public static function resolveParams(
        Request $request,
        int $defaultPerPage = self::DEFAULT_PER_PAGE,
        int $maxPerPage = self::MAX_PER_PAGE,
    ): array {
        $rawPerPage = $request->query('per_page');
        $perPage = is_numeric($rawPerPage) ? (int) $rawPerPage : $defaultPerPage;
        $perPage = max(1, min($maxPerPage, $perPage));

        $rawPage = $request->query('page');
        $page = is_numeric($rawPage) ? (int) $rawPage : 1;
        $page = max(1, $page);

        return [$perPage, $page];
    }

    /**
     * @param  LengthAwarePaginator<int, mixed>  $paginator
     * @return array{current_page: int, per_page: int, total: int, last_page: int}
     */
    public static function meta(LengthAwarePaginator $paginator): array
    {
        return [
            'current_page' => $paginator->currentPage(),
            'per_page' => $paginator->perPage(),
            'total' => $paginator->total(),
            'last_page' => $paginator->lastPage(),
        ];
    }
}
