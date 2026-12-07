# CLAUDE.md

EasyFlow: multi-tenant COD (cash-on-delivery) order platform for Moroccan e-commerce sellers. Laravel 13 + Inertia 3 + React 19 + TypeScript + Tailwind 4 + shadcn/ui. Working rules are in [.claude/CLAUDE.md](.claude/CLAUDE.md). Product spec is [PRD.md](PRD.md) (read it first); UI/product context is in [PRODUCT.md](PRODUCT.md).

`Microsoft/` is an untracked leftover, not part of the app. Do not edit it.

## Commands

```bash
composer dev               # php artisan dev (server, queue, vite)
composer test              # pint --test + phpstan + php artisan test
php artisan test --filter=MessagesTest      # one test file / test name
php artisan test tests/Feature/Orders/CreateShipmentTest.php
composer lint              # pint (PHP format)
composer types:check       # phpstan / larastan
npm run lint               # eslint --fix
npm run format             # prettier on resources/
npm run types:check        # tsc --noEmit
npm run build              # vite build (also regenerates Wayfinder files)
```

Tests: Pest 4, SQLite in-memory, `QUEUE_CONNECTION=sync`, `APP_LOCALE=en` (see [phpunit.xml](phpunit.xml)). Product default locale is French.

## Roles and access

`App\Enums\UserRole`: `super_admin`, `admin`, `confirmation_agent`, `fulfilment_agent`, `creatives_editor`, `account_manager`, `fulfilment_manager`. There is no own delivery: every parcel goes out with a courier account.

- Access is by Gates in [app/Providers/AppServiceProvider.php](app/Providers/AppServiceProvider.php) (`manage-users`, `manage-platform`, `manage-portfolio`, `use-messages`, `use-operations-app`, `handle-fulfilment`, ...). Routes use `can:` middleware in [routes/web.php](routes/web.php).
- `UserRole::runsBusiness()` = admin or account manager. Use it for every "admins only" rule.
- Platform people (`UserRole::isPlatform()`): platform staff plus creatives editors. They never have a `business_id` (forced in `User::booted`).
- Platform staff (`UserRole::isStaff()`): account manager, fulfilment manager and super admin. No `business_id` column value; `$user->business_id` returns the business they have open (`active_business_id`), picked in the header switcher. So tenant code works for them unchanged. To check real membership of a looked-up user use `getRawOriginal('business_id')`, and refuse staff in tenant user management.
- Super admin: visiting any `/super-admin/*` page closes his open business (`CloseBusinessOnPlatformPages`), because BusinessScope would narrow platform queries.
- Business admin has no Reviews (`manage-reviews`): the super admin and account manager have them inside a business, and confirmation agents keep them.
- Creatives is platform-wide, not tenant: the super admin runs it at `/super-admin/creatives` (products, queue, pay) and manages editors at `/super-admin/creative-editors`. Editors use `/creatives` (outside the tenant group, gate `use-creatives`). Creatives products (`creative_products`) are not the business's `products` (store/manual catalogue) and have no `business_id`; editor pay is `creative_commissions` + `creative_invoices` (`CreativePayService`, screen `/super-admin/creative-commissions`, editor's own `/creatives/commissions`, same `CommissionsBoard` UI as tenant Commissions), never `commission_ledger_entries`.
- Fulfilment manager: holds businesses like the account manager (`businesses.fulfilment_manager_id`, `UserRole::portfolioColumns()`, `User::portfolio()`) and shares `AccountManagerService`, its profile and ledger. Own space `/fulfilment-manager/*` (gate `run-fulfilment`); inside a business only the fulfilment screens, plus Members limited to fulfilment agents (gate `manage-team`).
- Accesses (business logins, encrypted, `BusinessAccess`): super admin writes, account manager reads, business never sees.
- Shared Inertia `auth.can` carries gate flags the UI needs (`manageReviews`).
- Route areas: `/super-admin/*` (platform), `/manager/*` (account manager portfolio), everything else is the tenant app.

## Tenant isolation

- Tenant = `Business`. Tenant models carry `#[ScopedBy([BusinessScope::class])]` ([app/Models/Scopes/BusinessScope.php](app/Models/Scopes/BusinessScope.php)). Controllers still check `business_id` explicitly; the scope is defense in depth.
- Customer PII (`customer_name`, `customer_phone`, `customer_address`, ...) uses the `encrypted` cast. Never log PII.

## Orders (core domain)

- Two independent statuses: `confirmation_status` (`OrderConfirmationStatus`) and `delivery_status` (`OrderDeliveryStatus`). See PRD §7.
- Only `OrderService::updateStatus` changes `confirmation_status`, only `OrderService::updateDeliveryStatus` changes `delivery_status` ([app/Services/Operations/Orders/OrderService.php](app/Services/Operations/Orders/OrderService.php)). Never set them directly in controllers/jobs/webhooks.
- Status changes fire events in `app/Events/Order` (`ConfirmationStatusChanged`, `OrderConfirmed`, `OrderDelivered`, ...). Side effects (audit log, commission, blacklist, assignment, stats) are listeners in `app/Listeners`. `LogOrderStatusEvent` is the only writer of `order_status_events`.
- Test orders (`is_test`) must no-op in commission, stats, delivery and blacklist logic.
- Cancel/return reasons are enums (`OrderCancelReason`, `OrderReturnReason`), not free text.
- Dashboards read from `App\Services\Operations\Dashboard\DashboardMetrics` (live from `orders`). `daily_stats_summary` + its listeners + `stats:rebuild` are legacy and still run.

## Integrations (stores and couriers)

Layered pattern (PRD §8):

```
Controller → Operation Service (app/Services/Operations/{EcomPlatforms,Couriers})
           → IntegrationManagerService (only place that branches on provider)
           → Connection client (app/Services/Connectivity/<Provider>) → DTOs (app/DTOs/<Provider>)
```

- Stores: Shopify, YouCan, WooCommerce, Lightfunnels, Storeep. Implement `App\Interfaces\EcomPlatformInterface`.
- Couriers: Sendit, OzonExpress, Coliix, ForceLog, Ameex, Onessta, Havana. Implement `App\Interfaces\DeliveryCourierInterface` (`addParcel`, `mapDeliveryStatus`, `getCurrentStatus`, `syncCities`).
- Adding a provider: new connectivity client + DTOs + operation service, register it in [IntegrationManagerService](app/Services/Operations/IntegrationManagerService.php) and the `EcomPlatform`/`Courier` enum. Nothing else should branch on the provider.
- Clients return DTOs, never raw arrays.
- Inbound webhooks: [routes/webhooks.php](routes/webhooks.php) → `app/Http/Controllers/Webhooks` → queued `Process*OrderWebhookJob` → `OrderSyncService`.
- Courier costs without an API quote: `CourierTariffService`.

## Background work

Database queue (never Redis for queues). Scheduler in [routes/console.php](routes/console.php) runs `queue:work --stop-when-empty` every minute (shared-hosting safe), plus `orders:sync-delivery-statuses` (30 min), `agents:check-performance`, `agents:award-bonuses`, `stats:rebuild`, `messages:prune`.

## Other modules

- Messages: 1-to-1 conversations. The business admin has none. All rules in [TeamChat](app/Services/Operations/Messages/TeamChat.php) (who can talk to whom, who can read). "Wide" view (`?wide=1`) for account manager / super admin; in it the super admin (no business open) also has "Everyone": every conversation of the platform, read-only (`TeamChat::overseesPlatform`). PRD §3 item 15.
- Reviews: files on the private disk, served only via `ReviewController::file`.
- Product research: platform-wide cards (`research_tasks`, no `business_id`) the super admin gives a fulfilment manager (test or sample). All writes in `ResearchService`; who sees a card is `ResearchService::canSee`; images via `ResearchController::file`. PRD §3.
- Commissions: append-only ledger (`commission_ledger_entries`). Account manager pay goes to `account_manager_ledger_entries`, never into tenant finance pages.
- Mobile API (Sanctum, Expo app lives elsewhere): [routes/api-mobile.php](routes/api-mobile.php), `app/Http/Controllers/Api/Mobile`.

## Frontend

- Pages: `resources/js/pages/<area>/*.tsx`, rendered with `Inertia::render('<area>/<page>')`. Layout is chosen by page name prefix in [resources/js/app.tsx](resources/js/app.tsx) (`super-admin/` and `manager/` bring their own shell).
- Routes in TS: Laravel Wayfinder. Import from `@/routes/...` and `@/actions/...` (generated; do not edit `resources/js/{routes,actions,wayfinder}` by hand).
- UI: shadcn components in `resources/js/components/ui` (style `radix-nova`). Use them first. Feature components in `resources/js/components/<feature>`. Types in `resources/js/types`.
- i18n: `const { t } = useTranslation()`; keys are the English text, French in [lang/fr.json](lang/fr.json) (shared with PHP `__()`, `:name` placeholders). Add every new UI string to `lang/fr.json`.
- Shared Inertia props (auth user, managed businesses, unread messages, toast, locale, translations): [HandleInertiaRequests.php](app/Http/Middleware/HandleInertiaRequests.php).
- React Compiler is on; strict mode on.

## Conventions

- Business logic in `app/Services/Operations/*`, not controllers. Shared controller helpers in `app/Http/Controllers/Concerns`.
- Validation in `app/Http/Requests`. Enums in `app/Enums`.
- Every behavior change gets a Pest feature test in `tests/Feature/<Area>`.
- Keep PRD.md in sync when a rule changes.
