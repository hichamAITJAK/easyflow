<?php

namespace App\Providers;

use App\Enums\UserRole;
use App\Interfaces\PushNotifierInterface;
use App\Models\User;
use App\Services\Connectivity\Expo\ExpoPushNotifier;
use App\Services\Connectivity\Expo\NullPushNotifier;
use Carbon\CarbonImmutable;
use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Client\Factory as HttpFactory;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Date;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        $this->registerPushNotifier();
    }

    /**
     * Resolve the push transport once, here, so every consumer (channels,
     * listeners, commands) type-hints PushNotifierInterface and stays
     * unaware of Expo.
     *
     * Singleton because the underlying HTTP factory is reusable and a
     * single request can fan a notification out to several devices —
     * rebuilding the client per resolution would buy nothing.
     */
    private function registerPushNotifier(): void
    {
        $this->app->singleton(PushNotifierInterface::class, function ($app): PushNotifierInterface {
            /** @var array{enabled: bool, endpoint: string, timeout: int, access_token: ?string} $config */
            $config = config('services.expo');

            if (! $config['enabled']) {
                return new NullPushNotifier;
            }

            return new ExpoPushNotifier(
                $app->make(HttpFactory::class),
                $config['endpoint'],
                $config['timeout'],
                $config['access_token'] ?? null,
            );
        });
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->configureDefaults();
        $this->configureGates();
        $this->configureWebhookRateLimiting();
    }

    /**
     * Rate limits for inbound platform webhooks (PRD: "Inbound webhooks and
     * the platform's own API are rate-limited per tenant/per store, not just
     * per IP").
     *
     * Per store, not per IP: every delivery from one platform arrives from
     * that platform's own egress addresses, so an IP limit would either be
     * loose enough to be useless or would let one noisy store throttle every
     * other store sharing those addresses.
     *
     * The ceiling is deliberately far above real traffic. A 429 is not data
     * loss — Shopify, YouCan and WooCommerce all retry on non-2xx — but a
     * retry storm is still worse than absorbing the burst, so the limit is
     * set to catch runaway loops and abuse rather than to shape legitimate
     * volume. 300/minute is 5 orders per second sustained for a single
     * store, which no real COD store reaches.
     */
    protected function configureWebhookRateLimiting(): void
    {
        RateLimiter::for('webhook-store', function (Request $request) {
            /*
             * The raw {store} path segment, NOT a resolved Store model.
             *
             * Laravel runs group middleware before route middleware, so
             * ThrottleRequests is invoked ahead of SubstituteBindings no
             * matter how the two are ordered at the call site — the binding
             * has not happened yet. Reading $request->route('store') and
             * testing it with `instanceof Store` therefore never matches,
             * and every request would quietly fall through to a per-IP key,
             * which is the exact behaviour the PRD rules out.
             *
             * Casting through (int) normalises the segment so "7", "07" and
             * "7 " all land in one bucket rather than three, and a
             * non-numeric segment collapses to 0 — a single shared bucket
             * for junk ids, which is correct: they can never resolve to a
             * store, and giving each its own bucket would let one sender
             * mint unlimited buckets by varying the path.
             */
            $storeId = (int) $request->route('store');

            // A junk id gets keyed by IP instead, so one sender spraying
            // unresolvable ids can't consume the shared 0-bucket that other
            // senders' typos would also land in.
            $key = $storeId > 0
                ? 'store:'.$storeId
                : 'ip:'.$request->ip();

            return Limit::perMinute(300)->by($key);
        });

        /*
         * Shopify's mandatory compliance webhooks carry no {store} — they are
         * shop-scoped and resolved from a header — so there is no tenant to
         * key on and this falls back to the IP.
         *
         * Kept generous on purpose: Shopify's automated app-review checks POST
         * to these endpoints, and answering one of those with a 429 fails the
         * review. They are low-volume by nature, so this only has to stop
         * someone hammering them.
         */
        RateLimiter::for('webhook-compliance', fn (Request $request) => Limit::perMinute(60)->by($request->ip()));

        /*
         * Courier status webhooks (Onessta) come from one partner webhook for
         * every tenant, so there is no tenant to key on either. A courier
         * flushes many parcels at once (a whole distribution run), hence the
         * higher ceiling.
         */
        RateLimiter::for('webhook-courier', fn (Request $request) => Limit::perMinute(600)->by($request->ip()));
    }

    /**
     * Define the application's authorization gates.
     */
    protected function configureGates(): void
    {
        Gate::define('manage-users', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ADMIN, UserRole::ACCOUNT_MANAGER],
            true,
        ));

        // The Members screen: whoever manages users, plus a fulfilment
        // manager for the fulfilment agents of the business he has open
        // (UserController keeps him to that role).
        Gate::define('manage-team', fn (User $user): bool => $user->can('manage-users')
            || $user->role === UserRole::FULFILMENT_MANAGER);

        // A fulfilment manager's own space: the dashboard across his
        // businesses and what the platform owes him.
        Gate::define('run-fulfilment', fn (User $user): bool => $user->role === UserRole::FULFILMENT_MANAGER);

        // Blacklisting is separated from `manage-users` so a confirmation
        // agent can block a prank caller during the call itself, without also
        // inheriting bulk delete, bulk status and assignment — the rest of
        // what `manage-users` guards on the orders routes.
        Gate::define('blacklist-customers', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ADMIN, UserRole::ACCOUNT_MANAGER, UserRole::CONFIRMATION_AGENT],
            true,
        ));

        // Agents read the catalogue (scoped to their AgentScope grants, see
        // ScopesAgentAccess) so they can look a product up mid-call, but the
        // catalogue itself is the admin's to shape — no create, edit or
        // delete, and no syncing from a connected store.
        Gate::define('manage-products', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ADMIN, UserRole::ACCOUNT_MANAGER],
            true,
        ));

        Gate::define('manage-platform', fn (User $user): bool => $user->role === UserRole::SUPER_ADMIN);

        // A business's own identity (name, legal details, logo). Its admin's
        // alone: an account manager works in the business without owning it.
        Gate::define('manage-business-profile', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ADMIN],
            true,
        ));

        // Customer reviews: the confirmation agents who talk to customers,
        // and the platform staff (super admin, account manager) working in
        // the business. The business's own admin does not see the section.
        Gate::define('manage-reviews', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ACCOUNT_MANAGER, UserRole::CONFIRMATION_AGENT],
            true,
        ));

        // Messages: the business's own people, the account manager and the
        // super admin. Creatives editors are not in. Who talks to whom is
        // TeamChat's to say.
        Gate::define('use-messages', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ACCOUNT_MANAGER, UserRole::CONFIRMATION_AGENT, UserRole::FULFILMENT_AGENT],
            true,
        ));

        // An account manager's own space: his businesses, the dashboard
        // across them and what the platform owes him.
        Gate::define('manage-portfolio', fn (User $user): bool => $user->role === UserRole::ACCOUNT_MANAGER);

        // Stock counts are warehouse facts, so the fulfilment agent who
        // handles the shelves can correct them, as can the admin.
        Gate::define('manage-inventory', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ADMIN, UserRole::ACCOUNT_MANAGER, UserRole::FULFILMENT_MANAGER, UserRole::FULFILMENT_AGENT],
            true,
        ));

        // The scan-driven fulfilment workspace (UC-16/UC-17). Admins get it
        // too so they can cover the warehouse or verify a scan without
        // borrowing an agent's account.
        Gate::define('handle-fulfilment', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::ADMIN, UserRole::ACCOUNT_MANAGER, UserRole::FULFILMENT_MANAGER, UserRole::FULFILMENT_AGENT],
            true,
        ));

        // Platform staff (super admin, account manager) enter the tenant
        // app only through a business they have open: with none open,
        // business_id is null and every tenant query would read across
        // businesses. A creatives editor belongs to no business and never
        // enters it: his Creatives screen sits outside the tenant app.
        Gate::define('access-tenant-app', fn (User $user): bool => ! $user->role->isPlatform()
            || ($user->role->isStaff() && $user->business_id !== null));

        // The ordinary operational screens — dashboard, orders, products,
        // customers. A fulfilment agent works a single scan workspace and
        // has no business browsing these: their order visibility is scoped
        // to assignments they never receive, so without this they would get
        // an empty list rather than a refusal, which reads as a bug. They
        // keep their own commission entries, which are gated separately.
        Gate::define('use-operations-app', fn (User $user): bool => ! in_array(
            $user->role,
            [UserRole::FULFILMENT_AGENT, UserRole::FULFILMENT_MANAGER, UserRole::CREATIVES_EDITOR],
            true,
        ));

        // Parcels, the catalogue and agent commissions: every operations
        // role, but not a creatives editor, whose work never touches them.
        Gate::define('use-logistics', fn (User $user): bool => $user->role !== UserRole::CREATIVES_EDITOR);

        // The editor's own Creatives screen: his requests and his pay. The
        // super admin runs the module from the platform (manage-platform).
        Gate::define('use-creatives', fn (User $user): bool => $user->role === UserRole::CREATIVES_EDITOR);

        // The logins of a business (courier accounts, stores, banks...):
        // the super admin writes them, the account manager of the business
        // reads them. The business's own people never see them.
        // Product research: the super admin writes the cards, a fulfilment
        // manager works those given to him (ResearchService::canSee).
        Gate::define('manage-research', fn (User $user): bool => $user->role === UserRole::SUPER_ADMIN);
        Gate::define('use-research', fn (User $user): bool => in_array(
            $user->role,
            [UserRole::SUPER_ADMIN, UserRole::FULFILMENT_MANAGER],
            true,
        ));

        Gate::define('manage-accesses', fn (User $user): bool => $user->role === UserRole::SUPER_ADMIN);
    }

    /**
     * Configure default behaviors for production-ready applications.
     */
    protected function configureDefaults(): void
    {
        Date::use(CarbonImmutable::class);

        DB::prohibitDestructiveCommands(
            app()->isProduction(),
        );

        Password::defaults(fn (): ?Password => app()->isProduction()
            ? Password::min(12)
                ->mixedCase()
                ->letters()
                ->numbers()
                ->symbols()
                ->uncompromised()
            : null,
        );
    }
}
