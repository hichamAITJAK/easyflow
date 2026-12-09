<?php

namespace App\Http\Middleware;

use App\Enums\UserRole;
use App\Models\Business;
use App\Services\Operations\Messages\TeamChat;
use App\Services\Operations\Research\ResearchService;
use Illuminate\Http\Request;
use Inertia\Inertia;
use Inertia\Middleware;

class HandleInertiaRequests extends Middleware
{
    /**
     * The root template that's loaded on the first page visit.
     *
     * @see https://inertiajs.com/server-side-setup#root-template
     *
     * @var string
     */
    protected $rootView = 'app';

    /**
     * Determines the current asset version.
     *
     * @see https://inertiajs.com/asset-versioning
     */
    public function version(Request $request): ?string
    {
        return parent::version($request);
    }

    /**
     * Define the props that are shared by default.
     *
     * @see https://inertiajs.com/shared-data
     *
     * @return array<string, mixed>
     */
    public function share(Request $request): array
    {
        return [
            ...parent::share($request),
            'name' => config('app.name'),
            'auth' => [
                'user' => $request->user(),
                // The businesses platform staff can open (an account manager's
                // own, every business for the super admin), for the switcher
                // shown on every screen. Null for everyone else.
                'managedBusinesses' => fn () => $this->managedBusinesses($request),
                // Gates the UI needs to hide what the server would refuse.
                'can' => fn () => $request->user() === null ? null : [
                    'manageReviews' => $request->user()->can('manage-reviews'),
                ],
            ],
            // Messages waiting for this person, for the count in the menu.
            'messagesUnread' => fn () => $this->messagesUnread($request),
            // The same across every business, for the account manager's
            // own menu and the super admin's. Null for everyone else.
            'messagesUnreadAll' => fn () => $this->messagesUnreadAll($request),
            // Product research cards with something new, for the super admin
            // and fulfilment managers. Null for everyone else.
            'researchWaiting' => fn () => $this->researchWaiting($request),
            'sidebarOpen' => ! $request->hasCookie('sidebar_state') || $request->cookie('sidebar_state') === 'true',
            'toast' => fn () => Inertia::getFlashed($request)['toast'] ?? null,
            'locale' => app()->getLocale(),
            'translations' => fn () => $this->translations(app()->getLocale()),
        ];
    }

    /**
     * @return array<int, array{id: int, name: string, logo: string|null, open: bool, unread: int}>|null
     */
    protected function managedBusinesses(Request $request): ?array
    {
        $user = $request->user();

        if ($user === null || ! $user->role->isStaff()) {
            return null;
        }

        // His admins write to him from each business: show where.
        $chat = app(TeamChat::class);
        $unread = $chat->uses($user) ? $chat->unreadByBusiness($user) : collect();

        $businesses = $user->role === UserRole::SUPER_ADMIN
            ? Business::query()
            : $user->portfolio();

        return $businesses
            ->orderBy('name')
            ->get(['id', 'name', 'logo'])
            ->map(fn (Business $business) => [
                'id' => $business->id,
                'name' => $business->name,
                'logo' => $business->logo,
                'open' => $user->active_business_id === $business->id,
                'unread' => (int) ($unread[$business->id] ?? 0),
            ])
            ->all();
    }

    protected function messagesUnread(Request $request): int
    {
        $user = $request->user();
        $chat = app(TeamChat::class);

        return $user !== null && $chat->uses($user) ? $chat->unread($user) : 0;
    }

    protected function researchWaiting(Request $request): ?int
    {
        $user = $request->user();

        if ($user === null || ! $user->can('use-research')) {
            return null;
        }

        return app(ResearchService::class)->waitingFor($user);
    }

    protected function messagesUnreadAll(Request $request): ?int
    {
        $user = $request->user();

        if ($user === null || ! in_array($user->role, TeamChat::STAFF_ROLES, true)) {
            return null;
        }

        return app(TeamChat::class)->unread($user, wide: true);
    }

    /**
     * The current language's strings for the React side, keyed by the
     * English source text — the same lang/{locale}.json Laravel's own
     * __() reads, so PHP and the UI can never disagree on a translation.
     * English has no file: a missing key renders as itself.
     *
     * @return array<string, string>
     */
    protected function translations(string $locale): array
    {
        $path = lang_path("{$locale}.json");

        if (! is_file($path)) {
            return [];
        }

        $decoded = json_decode((string) file_get_contents($path), true);

        return is_array($decoded) ? $decoded : [];
    }
}
