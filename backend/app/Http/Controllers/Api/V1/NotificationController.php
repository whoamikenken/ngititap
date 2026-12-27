<?php

declare(strict_types=1);

namespace App\Http\Controllers\Api\V1;

use App\Http\Controllers\Controller;
use App\Models\InAppNotification;
use App\Tenancy\TenantContext;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Per-user In-App Notifications (/api/v1/notifications).
 *
 * Strictly scoped to `clinic_id` (PostgreSQL FORCE RLS) AND `user_id = auth()->id()`.
 */
class NotificationController extends Controller
{
    public function __construct(
        private readonly TenantContext $tenantContext,
    ) {}

    /**
     * GET /api/v1/notifications
     */
    public function index(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $query = InAppNotification::query()
            ->where('user_id', $user->id);

        $category = trim((string) $request->query('category', ''));
        if ($category !== '' && in_array($category, InAppNotification::CATEGORIES, true)) {
            $query->where('category', $category);
        }

        if ($request->boolean('unread_only')) {
            $query->whereNull('read_at');
        }

        $notifications = $query
            ->orderByDesc('created_at')
            ->orderByDesc('id')
            ->limit(50)
            ->get();

        $unreadCount = InAppNotification::query()
            ->where('user_id', $user->id)
            ->whereNull('read_at')
            ->count();

        return response()->json([
            'data' => $notifications->map(fn (InAppNotification $n): array => $this->serializeNotification($n))->values(),
            'meta' => [
                'unread_count' => $unreadCount,
                'total' => $notifications->count(),
            ],
        ]);
    }

    /**
     * POST /api/v1/notifications/{notificationId}/read
     */
    public function markRead(Request $request, string $notificationId): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $notification = InAppNotification::query()
            ->where('user_id', $user->id)
            ->find($notificationId);

        if ($notification === null) {
            return response()->json(['message' => 'Notification not found.'], Response::HTTP_NOT_FOUND);
        }

        if ($notification->read_at === null) {
            $notification->read_at = now();
            $notification->save();
        }

        $unreadCount = InAppNotification::query()
            ->where('user_id', $user->id)
            ->whereNull('read_at')
            ->count();

        return response()->json([
            'message' => 'Notification marked as read.',
            'notification' => $this->serializeNotification($notification),
            'meta' => [
                'unread_count' => $unreadCount,
            ],
        ]);
    }

    /**
     * POST /api/v1/notifications/read-all
     */
    public function markAllRead(Request $request): JsonResponse
    {
        $clinic = $this->tenantContext->clinic();
        $user = $request->user();
        abort_if($clinic === null || $user === null, Response::HTTP_UNAUTHORIZED);

        $markedCount = InAppNotification::query()
            ->where('user_id', $user->id)
            ->whereNull('read_at')
            ->update(['read_at' => now()]);

        return response()->json([
            'message' => 'All notifications marked as read.',
            'marked_count' => $markedCount,
            'meta' => [
                'unread_count' => 0,
            ],
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function serializeNotification(InAppNotification $notification): array
    {
        return [
            'id' => $notification->id,
            'clinic_id' => $notification->clinic_id,
            'user_id' => $notification->user_id,
            'title' => $notification->title,
            'body' => $notification->body,
            'category' => $notification->category,
            'action_url' => $notification->action_url,
            'read_at' => $notification->read_at?->toIso8601String(),
            'is_read' => $notification->read_at !== null,
            'created_at' => $notification->created_at?->toIso8601String(),
        ];
    }
}
