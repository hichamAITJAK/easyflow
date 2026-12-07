<?php

use App\Enums\UserRole;
use App\Http\Controllers\Auth\AccountStatusController;
use App\Http\Controllers\Auth\GoogleLoginController;
use App\Http\Controllers\Commissions\CommissionEntryController;
use App\Http\Controllers\Creatives\ContentRequestController;
use App\Http\Controllers\Creatives\CreativeCommissionController;
use App\Http\Controllers\Creatives\CreativeController;
use App\Http\Controllers\Creatives\CreativeProductController;
use App\Http\Controllers\Customers\CustomerController;
use App\Http\Controllers\Dashboard\DashboardController;
use App\Http\Controllers\DeliveryCouriers\DeliveryAccountController;
use App\Http\Controllers\DeliveryCouriers\DeliveryCourrierConnectionController;
use App\Http\Controllers\Finance\CashTrackingController;
use App\Http\Controllers\Fulfillment\FulfillmentWebController;
use App\Http\Controllers\FulfilmentManager\DashboardController as FulfilmentManagerDashboardController;
use App\Http\Controllers\LocaleController;
use App\Http\Controllers\Manager\DashboardController as ManagerDashboardController;
use App\Http\Controllers\Manager\PortfolioController as ManagerPortfolioController;
use App\Http\Controllers\Messages\MessageController;
use App\Http\Controllers\Orders\OrderController;
use App\Http\Controllers\Orders\ParcelController;
use App\Http\Controllers\Products\ProductController;
use App\Http\Controllers\Products\ProductInventoryController;
use App\Http\Controllers\Reports\ReportController;
use App\Http\Controllers\Research\ResearchController;
use App\Http\Controllers\Reviews\ReviewController;
use App\Http\Controllers\Settlements\CourierSettlementController;
use App\Http\Controllers\Stores\LightfunnelsConnectionController;
use App\Http\Controllers\Stores\ShopifyConnectionController;
use App\Http\Controllers\Stores\StoreConnectionController;
use App\Http\Controllers\Stores\StoreController;
use App\Http\Controllers\Stores\StoreepConnectionController;
use App\Http\Controllers\Stores\WooCommerceConnectionController;
use App\Http\Controllers\Stores\YouCanConnectionController;
use App\Http\Controllers\SuperAdmin\AccountManagerController as SuperAdminAccountManagerController;
use App\Http\Controllers\SuperAdmin\BusinessAccessController;
use App\Http\Controllers\SuperAdmin\BusinessController as SuperAdminBusinessController;
use App\Http\Controllers\SuperAdmin\CashTrackingController as SuperAdminCashTrackingController;
use App\Http\Controllers\SuperAdmin\CourierController;
use App\Http\Controllers\SuperAdmin\CreativeController as SuperAdminCreativeController;
use App\Http\Controllers\SuperAdmin\CreativeEditorController;
use App\Http\Controllers\SuperAdmin\DashboardController as SuperAdminDashboardController;
use App\Http\Controllers\SuperAdmin\FulfilmentManagerController as SuperAdminFulfilmentManagerController;
use App\Http\Controllers\SuperAdmin\PlatformController;
use App\Http\Controllers\SuperAdmin\ProfitCalculatorController;
use App\Http\Controllers\Users\UserController;
use App\Http\Middleware\CloseBusinessOnPlatformPages;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;
use Inertia\Inertia;

Route::get('/', fn () => redirect()->route('dashboard'))->name('home');

// Guests may switch language too (cookie only); signed-in users also save it on their account.
Route::post('locale', [LocaleController::class, 'update'])->name('locale.update');

Route::get('account-status', [AccountStatusController::class, 'show'])->name('account-status');

Route::middleware('guest')->group(function () {
    Route::get('auth/google/redirect', [GoogleLoginController::class, 'redirect'])->name('auth.google.redirect');
    Route::get('auth/google/callback', [GoogleLoginController::class, 'callback'])->name('auth.google.callback');
    Route::get('auth/google/complete', [GoogleLoginController::class, 'showComplete'])->name('auth.google.complete');
    Route::post('auth/google/complete', [GoogleLoginController::class, 'complete'])->name('auth.google.complete.store');
});

// Platform-level surface for onboarding and managing tenant businesses.
// Strictly separate from the tenant app: super_admin only, forbidden for
// every other role (owner/admin/agents), and never linked from tenant nav.
// Coming back to a platform page closes the business he had open (see
// CloseBusinessOnPlatformPages): the panel reads across businesses.
Route::prefix('super-admin')->name('super-admin.')->middleware(['auth', 'verified', 'can:manage-platform', CloseBusinessOnPlatformPages::class])->group(function () {
    Route::get('/', function () {
        return to_route('super-admin.dashboard');
    })->name('home');

    Route::get('/dashboard', [SuperAdminDashboardController::class, 'index'])->name('dashboard');
    // His conversations with account managers and business admins.
    Route::get('/messages', [MessageController::class, 'platform'])->name('messages');
    // Every business's courier accounts and the cash they still hold.
    Route::get('/cash-tracking', [SuperAdminCashTrackingController::class, 'index'])->name('cash-tracking');
    Route::get('/profit-calculator', [ProfitCalculatorController::class, 'index'])->name('profit-calculator');

    Route::prefix('businesses')->name('businesses.')->group(function () {
        Route::get('/', [SuperAdminBusinessController::class, 'index'])->name('index');
        Route::get('/create', [SuperAdminBusinessController::class, 'create'])->name('create');
        Route::post('/', [SuperAdminBusinessController::class, 'store'])->name('store');
        Route::get('/{business}', [SuperAdminBusinessController::class, 'show'])->name('show');
        Route::get('/{business}/edit', [SuperAdminBusinessController::class, 'edit'])->name('edit');
        Route::patch('/{business}', [SuperAdminBusinessController::class, 'update'])->name('update');
        Route::patch('/{business}/status', [SuperAdminBusinessController::class, 'updateStatus'])->name('status');
        Route::patch('/{business}/users/{user}/password', [SuperAdminBusinessController::class, 'resetUserPassword'])->name('users.password');

        // The logins of the business (couriers, stores, banks...): his to
        // write, its account manager's to read.
        Route::get('/{business}/accesses', [BusinessAccessController::class, 'index'])->name('accesses.index');
        Route::post('/{business}/accesses', [BusinessAccessController::class, 'store'])->name('accesses.store');
        Route::patch('/{business}/accesses/{access}', [BusinessAccessController::class, 'update'])->name('accesses.update');
        Route::delete('/{business}/accesses/{access}', [BusinessAccessController::class, 'destroy'])->name('accesses.destroy');
    });

    // Open a business: he works in it as its admin. Spared the group's
    // CloseBusinessOnPlatformPages, which would close it again.
    Route::post('/businesses/{business}/open', [SuperAdminBusinessController::class, 'open'])
        ->withoutMiddleware(CloseBusinessOnPlatformPages::class)
        ->name('businesses.open');

    // Account managers: platform staff, each with his businesses and pay.
    Route::prefix('account-managers')->name('account-managers.')->group(function () {
        Route::get('/', [SuperAdminAccountManagerController::class, 'index'])->name('index');
        Route::get('/create', [SuperAdminAccountManagerController::class, 'create'])->name('create');
        Route::post('/', [SuperAdminAccountManagerController::class, 'store'])->name('store');
        Route::get('/{accountManager}/edit', [SuperAdminAccountManagerController::class, 'edit'])->name('edit');
        Route::patch('/{accountManager}', [SuperAdminAccountManagerController::class, 'update'])->name('update');
        Route::post('/{accountManager}/payout', [SuperAdminAccountManagerController::class, 'payOut'])->name('payout');
        Route::post('/{accountManager}/salary', [SuperAdminAccountManagerController::class, 'recordSalary'])->name('salary');
    });

    // Fulfilment managers: the same screens, for the warehouse side.
    Route::prefix('fulfilment-managers')->name('fulfilment-managers.')->group(function () {
        Route::get('/', [SuperAdminFulfilmentManagerController::class, 'index'])->name('index');
        Route::get('/create', [SuperAdminFulfilmentManagerController::class, 'create'])->name('create');
        Route::post('/', [SuperAdminFulfilmentManagerController::class, 'store'])->name('store');
        Route::get('/{accountManager}/edit', [SuperAdminFulfilmentManagerController::class, 'edit'])->name('edit');
        Route::patch('/{accountManager}', [SuperAdminFulfilmentManagerController::class, 'update'])->name('update');
        Route::post('/{accountManager}/payout', [SuperAdminFulfilmentManagerController::class, 'payOut'])->name('payout');
        Route::post('/{accountManager}/salary', [SuperAdminFulfilmentManagerController::class, 'recordSalary'])->name('salary');
    });

    // Creatives: products, the review queue and editor pay. Platform-wide:
    // products and editors belong to no business.
    Route::prefix('creatives')->name('creatives.')->group(function () {
        Route::get('/', [SuperAdminCreativeController::class, 'index'])->name('index');
        Route::post('/products', [CreativeProductController::class, 'store'])->name('products.store');
        Route::put('/products/{product}', [CreativeProductController::class, 'update'])->name('products.update');
        Route::put('/products/{product}/status', [CreativeProductController::class, 'updateStatus'])->name('products.status');
        Route::post('/requests', [ContentRequestController::class, 'store'])->name('requests.store');
        Route::put('/requests/{contentRequest}', [ContentRequestController::class, 'update'])->name('requests.update');
        Route::delete('/requests/{contentRequest}', [ContentRequestController::class, 'destroy'])->name('requests.destroy');
        Route::post('/requests/{contentRequest}/edits', [ContentRequestController::class, 'edits'])->name('requests.edits');
        Route::post('/requests/{contentRequest}/validate', [ContentRequestController::class, 'validateWork'])->name('requests.validate');
        Route::put('/commissions/{entry}/pay', [ContentRequestController::class, 'pay'])->name('commissions.pay');
    });

    // Product research: cards given to fulfilment managers, a product to
    // find for a test or a sample. The shared part is under research.*.
    Route::prefix('research')->name('research.')->group(function () {
        Route::get('/', [ResearchController::class, 'index'])->name('index');
        Route::post('/', [ResearchController::class, 'store'])->middleware('can:manage-research')->name('store');
        Route::get('/{task}', [ResearchController::class, 'show'])->name('show');
        Route::put('/{task}', [ResearchController::class, 'update'])->middleware('can:manage-research')->name('update');
        Route::delete('/{task}', [ResearchController::class, 'destroy'])->middleware('can:manage-research')->name('destroy');
    });

    // Creatives editors: platform people, each with what he is owed.
    Route::prefix('creative-editors')->name('creative-editors.')->group(function () {
        Route::get('/', [CreativeEditorController::class, 'index'])->name('index');
        Route::get('/create', [CreativeEditorController::class, 'create'])->name('create');
        Route::post('/', [CreativeEditorController::class, 'store'])->name('store');
        Route::get('/{editor}/edit', [CreativeEditorController::class, 'edit'])->name('edit');
        Route::patch('/{editor}', [CreativeEditorController::class, 'update'])->name('update');
    });

    // Creatives editors' pay: the commissions and invoices screen a business
    // has for its agents, on the platform's own ledger.
    Route::prefix('creative-commissions')->name('creative-commissions.')->group(function () {
        Route::get('/', [CreativeCommissionController::class, 'index'])->name('index');
        Route::post('/invoices', [CreativeCommissionController::class, 'generateInvoice'])->name('invoices.store');
        Route::post('/invoices/from-filters', [CreativeCommissionController::class, 'generateInvoicesFromFilters'])->name('invoices.from-filters');
        Route::patch('/invoices/{invoice}/paid', [CreativeCommissionController::class, 'markInvoicePaid'])->name('invoices.paid');
        Route::get('/invoices/{invoice}', [CreativeCommissionController::class, 'showInvoice'])->name('invoices.show');
        Route::get('/invoices/{invoice}/download', [CreativeCommissionController::class, 'downloadInvoice'])->name('invoices.download');
    });

    // E-commerce platforms and delivery couriers are edit-only: their slugs
    // key the EcomPlatform/Courier enums that resolve each integration's
    // service class, so rows are created in code, not from the panel.
    Route::prefix('platforms')->name('platforms.')->group(function () {
        Route::get('/', [PlatformController::class, 'index'])->name('index');
        Route::get('/{platform}/edit', [PlatformController::class, 'edit'])->name('edit');
        Route::patch('/{platform}', [PlatformController::class, 'update'])->name('update');
    });

    Route::prefix('couriers')->name('couriers.')->group(function () {
        Route::get('/', [CourierController::class, 'index'])->name('index');
        Route::get('/{courier}/edit', [CourierController::class, 'edit'])->name('edit');
        Route::patch('/{courier}', [CourierController::class, 'update'])->name('update');
        Route::get('/{courier}/cities', [CourierController::class, 'cities'])->name('cities');
        // Flat name, not `cities.sync`: Wayfinder maps a nested route name
        // onto a property of the parent `cities` helper, which collides.
        Route::post('/{courier}/cities/sync', [CourierController::class, 'syncCities'])->name('sync-cities');
    });

});

// An account manager's own space: the businesses the super admin gave him,
// the dashboard across them, their users' passwords, and what the platform
// owes him. Opening a business sends him into the tenant app as its admin.
Route::prefix('manager')->name('manager.')->middleware(['auth', 'verified', 'can:manage-portfolio'])->group(function () {
    Route::get('/', [ManagerPortfolioController::class, 'index'])->name('home');
    Route::get('/dashboard', [ManagerDashboardController::class, 'index'])->name('dashboard');
    Route::get('/commissions', [ManagerPortfolioController::class, 'commissions'])->name('commissions');
    // His conversations of every business, and with the super admin.
    Route::get('/messages', [MessageController::class, 'portfolio'])->name('messages');
    Route::post('/businesses/{business}/open', [ManagerPortfolioController::class, 'open'])->name('businesses.open');
    Route::get('/businesses/{business}', [ManagerPortfolioController::class, 'show'])->name('businesses.show');
    Route::get('/businesses/{business}/accesses', [ManagerPortfolioController::class, 'accesses'])->name('businesses.accesses');
    Route::post('/businesses/{business}/users/{user}/password', [ManagerPortfolioController::class, 'resetUserPassword'])->name('businesses.users.password');
});

// A fulfilment manager's own space: the dashboard across the businesses
// the super admin gave him and what the platform owes him. Opening a
// business sends him into its scan workspace.
Route::prefix('fulfilment-manager')->name('fulfilment-manager.')->middleware(['auth', 'verified', 'can:run-fulfilment'])->group(function () {
    Route::redirect('/', '/fulfilment-manager/dashboard')->name('home');
    Route::get('/dashboard', [FulfilmentManagerDashboardController::class, 'index'])->name('dashboard');
    Route::get('/commissions', [ManagerPortfolioController::class, 'commissions'])->name('commissions');
    Route::post('/businesses/{business}/open', [ManagerPortfolioController::class, 'open'])->name('businesses.open');
    // The product research cards the super admin gave him.
    Route::get('/research', [ResearchController::class, 'index'])->name('research.index');
    Route::get('/research/{task}', [ResearchController::class, 'show'])->name('research.show');
});

// Product research, both sides of a card: the super admin and the
// fulfilment manager it is given to (the controller checks which card).
Route::prefix('research')->name('research.')->middleware(['auth', 'verified', 'can:use-research'])->group(function () {
    Route::put('/{task}/status', [ResearchController::class, 'status'])->name('status');
    Route::put('/{task}/items/{item}', [ResearchController::class, 'toggleItem'])->name('items.toggle');
    Route::post('/{task}/comments', [ResearchController::class, 'comment'])->middleware('throttle:60,1')->name('comments.store');
    Route::put('/{task}/comments/{comment}', [ResearchController::class, 'updateComment'])->name('comments.update');
    Route::delete('/{task}/comments/{comment}', [ResearchController::class, 'destroyComment'])->name('comments.destroy');
    Route::get('/files/{file}', [ResearchController::class, 'file'])->name('files.show');
});

// Messages, as JSON: the page asks for news every few seconds. Writes are
// POST only (see lib/method-spoofing.ts). Photos are served through the
// controller, never from a public folder. Shared by the three Messages
// pages (a business's, the account manager's, the super admin's), so the
// tenant gate is not asked here: TeamChat decides every call.
Route::prefix('messages')->name('messages.')->middleware(['auth', 'verified', 'can:use-messages'])->group(function () {
    Route::get('/feed', [MessageController::class, 'feed'])->name('feed');
    Route::get('/thread', [MessageController::class, 'thread'])->name('thread');
    Route::get('/unread', [MessageController::class, 'unread'])->name('unread');
    Route::get('/orders', [MessageController::class, 'orders'])->name('orders');
    Route::post('/to/{recipient}', [MessageController::class, 'send'])->middleware('throttle:60,1')->name('send');
    Route::post('/items/{message}/edit', [MessageController::class, 'edit'])->name('items.edit');
    Route::post('/items/{message}/delete', [MessageController::class, 'destroy'])->name('items.delete');
    Route::post('/items/{message}/react', [MessageController::class, 'react'])->middleware('throttle:120,1')->name('items.react');
    Route::get('/items/{message}/image', [MessageController::class, 'image'])->name('items.image');
});

// The dashboard is the app's default landing spot — it is what "/", a stale
// bookmark, a shared link and Fortify's own fallback redirect all land on.
// So it sits outside the tenant gate and forwards by role instead of
// refusing: a 403 here reads as a broken account, while a redirect simply
// puts each role where they were going. Super admins have no business and
// belong in the platform panel; fulfilment agents belong in their scan
// workspace; everyone else gets the tenant dashboard itself.
Route::middleware(['auth', 'verified'])->get('dashboard', function (Request $request, DashboardController $controller) {
    return match ($request->user()->role) {
        // With a business open he works in it as its admin.
        UserRole::SUPER_ADMIN => $request->user()->business_id === null
            ? redirect()->route('super-admin.home')
            : $controller->index($request),
        // With no business open there is no tenant dashboard to show.
        UserRole::ACCOUNT_MANAGER => $request->user()->business_id === null
            ? redirect()->route('manager.home')
            : $controller->index($request),
        UserRole::FULFILMENT_MANAGER => $request->user()->business_id === null
            ? redirect()->route('fulfilment-manager.dashboard')
            : redirect()->route('fulfillment.index'),
        UserRole::FULFILMENT_AGENT => redirect()->route('fulfillment.index'),
        UserRole::CREATIVES_EDITOR => redirect()->route('creatives.index'),
        default => $controller->index($request),
    };
})->name('dashboard');

Route::middleware(['auth', 'verified', 'can:access-tenant-app'])->group(function () {
    // A fulfilment manager reaches it too, for his fulfilment agents only.
    Route::resource('users', UserController::class)
        ->except(['show'])
        ->middleware('can:manage-team');

    Route::middleware('can:manage-users')->group(function () {
        Route::prefix('stores')->name('stores.')->group(function () {
            Route::get('/', [StoreController::class, 'index'])->name('index');
            Route::get('/create', [StoreController::class, 'create'])->name('create');
            // A store with no online shop, for WhatsApp / Instagram / phone brands.
            Route::post('/manual', [StoreController::class, 'storeManual'])->name('manual.store');

            Route::get('/connect/youcan/callback', [YouCanConnectionController::class, 'callback'])->name('connect.youcan.callback');
            // Shopify: the merchant saves their own app keys first, then
            // finishes in Shopify; both the authorize redirect and the
            // app's install link land on the same callback.
            Route::post('/connect/shopify', [ShopifyConnectionController::class, 'store'])->name('connect.shopify.store');
            Route::get('/connect/shopify/finish/{pending}', [ShopifyConnectionController::class, 'finish'])->name('connect.shopify.finish');
            Route::get('/connect/shopify/callback', [ShopifyConnectionController::class, 'callback'])->name('connect.shopify.callback');
            Route::get('/connect/lightfunnels/callback', [LightfunnelsConnectionController::class, 'callback'])->name('connect.lightfunnels.callback');

            // Storeep has no OAuth: the merchant pastes an access token, so
            // this POSTs the credentials straight in rather than redirecting
            // out to the platform and waiting for a callback.
            Route::post('/connect/storeep', [StoreepConnectionController::class, 'store'])->name('connect.storeep.store');

            // WooCommerce is self-hosted and has no third-party OAuth flow:
            // the merchant pastes their site URL and an API key pair, so
            // this POSTs straight in as well.
            Route::post('/connect/woocommerce', [WooCommerceConnectionController::class, 'store'])->name('connect.woocommerce.store');

            Route::get('/connect/{platform}', [StoreConnectionController::class, 'redirect'])->name('connect.redirect');

            Route::get('/{store}/connected', [StoreController::class, 'connected'])->name('connected');

            // Optional onboarding step after a store connects: pick a
            // delivery courier and the pickup city. Separate from the
            // account-wide delivery-couriers screen, which manages the same
            // accounts outside any one store's connect flow.
            Route::get('/{store}/courier', [DeliveryAccountController::class, 'create'])->name('courier');
            Route::post('/{store}/courier', [DeliveryAccountController::class, 'store'])->name('courier.store');

            // Declared before the {store} delete so the literal segment is
            // matched first. Re-enters the platform's own auth flow for a
            // store whose credentials stopped working.
            Route::get('/{store}/reconnect', [StoreController::class, 'reconnect'])->name('reconnect');

            Route::delete('/{store}', [StoreController::class, 'destroy'])->name('destroy');
        });

        Route::prefix('delivery-couriers')->name('delivery-couriers.')->group(function () {
            Route::get('/', [DeliveryCourrierConnectionController::class, 'index'])->name('index');
            Route::get('/create', [DeliveryCourrierConnectionController::class, 'create'])->name('create');
            Route::post('/', [DeliveryCourrierConnectionController::class, 'store'])->name('store');
            Route::get('/{deliveryAccount}/connected', [DeliveryCourrierConnectionController::class, 'connected'])->name('connected');
            Route::put('/{deliveryAccount}/tariff', [DeliveryCourrierConnectionController::class, 'updateTariff'])->name('tariff.update');
            Route::delete('/{deliveryAccount}', [DeliveryCourrierConnectionController::class, 'destroy'])->name('destroy');
        });
    });

    // The scan-driven warehouse workspace (UC-16/UC-17). Sits outside the
    // 'can:manage-users' admin block above because a fulfilment agent has
    // no admin rights; 'handle-fulfilment' is its own gate.
    //
    // The data actions are XHR, not Inertia visits: a warehouse agent scans
    // a parcel every few seconds, and a full page reload per scan would
    // tear down the live camera stream between each one.
    Route::prefix('fulfillment')->name('fulfillment.')->middleware('can:handle-fulfilment')->group(function () {
        Route::get('/', [FulfillmentWebController::class, 'index'])->name('index');
        Route::get('/summary', [FulfillmentWebController::class, 'summary'])->name('summary');
        Route::get('/pending', [FulfillmentWebController::class, 'pending'])->name('pending');
        Route::post('/scan', [FulfillmentWebController::class, 'scan'])->name('scan');
        Route::post('/confirm', [FulfillmentWebController::class, 'confirm'])->name('confirm');
        Route::get('/activity', [FulfillmentWebController::class, 'activity'])->name('activity');
        Route::post('/undo', [FulfillmentWebController::class, 'undo'])->name('undo');
    });

    Route::prefix('orders')->name('orders.')->middleware('can:use-operations-app')->group(function () {
        Route::get('/', [OrderController::class, 'index'])->name('index');
        Route::post('/sync', [OrderController::class, 'sync'])->name('sync');
        Route::post('/', [OrderController::class, 'store'])->name('store');
        Route::get('/delivery-accounts/{deliveryAccount}/cities', [OrderController::class, 'citiesForDeliveryAccount'])->name('delivery-accounts.cities');
        Route::get('/delivery-accounts/{deliveryAccount}/price', [OrderController::class, 'priceForDeliveryAccount'])->name('delivery-accounts.price');
        Route::get('/products', [OrderController::class, 'products'])->name('products');
        // Bulk routes come before the /{order} ones: matching follows
        // registration order, so /orders/bulk/status would otherwise hit
        // /orders/{order}/status with $order bound to the literal "bulk"
        // and 404 on model binding.
        Route::middleware('can:manage-users')->group(function () {
            Route::patch('/bulk/assign', [OrderController::class, 'bulkAssign'])->name('bulk-assign');
            Route::patch('/bulk/status', [OrderController::class, 'bulkStatus'])->name('bulk-status');
            Route::delete('/bulk', [OrderController::class, 'bulkDestroy'])->name('bulk-destroy');
        });

        // Fulfilment agents open a parcel's history from the parcels page,
        // so this one read is let through the use-operations-app gate; the
        // controller scopes who sees which order.
        Route::get('/{order}', [OrderController::class, 'show'])
            ->withoutMiddleware('can:use-operations-app')
            ->name('show');
        Route::patch('/{order}', [OrderController::class, 'update'])->name('update');
        Route::patch('/{order}/status', [OrderController::class, 'updateStatus'])->name('status');
        Route::post('/{order}/details', [OrderController::class, 'updateDetails'])->name('details');
        Route::post('/{order}/shipment', [OrderController::class, 'createShipment'])->name('shipment');
        Route::post('/{order}/recipient', [OrderController::class, 'changeRecipient'])->name('recipient');

        // Confirmation agents blacklist a caller mid-call, so this sits on
        // its own gate rather than in the admin block below.
        Route::post('/{order}/blacklist', [OrderController::class, 'blacklist'])
            ->middleware('can:blacklist-customers')
            ->name('blacklist');

        Route::middleware('can:manage-users')->group(function () {
            Route::patch('/{order}/assign', [OrderController::class, 'assign'])->name('assign');
            Route::delete('/{order}', [OrderController::class, 'destroy'])->name('destroy');
        });
    });

    // No use-operations-app gate: fulfilment agents track parcels too.
    // The controller scopes what each role sees.
    Route::prefix('parcels')->name('parcels.')->middleware('can:use-logistics')->group(function () {
        Route::get('/', [ParcelController::class, 'index'])->name('index');
    });

    // No use-operations-app gate: fulfilment agents read the catalogue
    // too, to keep stock counts right. The controller scopes what each
    // role sees.
    Route::prefix('products')->name('products.')->middleware('can:use-logistics')->group(function () {
        // Read-only: agents see the catalogue, scoped to their AgentScope
        // grants by the controller. Everything that writes sits behind
        // `manage-products` / `manage-inventory` below.
        Route::get('/', [ProductController::class, 'index'])->name('index');
        Route::get('/{product}/variants', [ProductController::class, 'variants'])->name('variants');

        Route::patch('/{product}/inventory', [ProductInventoryController::class, 'update'])
            ->middleware('can:manage-inventory')
            ->name('inventory');

        Route::middleware('can:manage-products')->group(function () {
            Route::get('/create', [ProductController::class, 'create'])->name('create');
            Route::get('/load-products', [ProductController::class, 'loadProducts'])->name('load-products');
            Route::post('/sync', [ProductController::class, 'sync'])->name('sync');
            Route::post('/', [ProductController::class, 'store'])->name('store');
            Route::get('/{product}/edit', [ProductController::class, 'edit'])->name('edit');
            Route::patch('/{product}', [ProductController::class, 'update'])->name('update');
            Route::patch('/{product}/test', [ProductController::class, 'markTest'])->name('test');
            Route::post('/variant-image', [ProductController::class, 'uploadVariantImage'])->name('variant-image');
            Route::post('/image', [ProductController::class, 'uploadImage'])->name('image');
            Route::delete('/{product}', [ProductController::class, 'destroy'])->name('destroy');
        });
    });

    // Customer reviews: what happy customers sent, kept against each
    // product as proof and as material for ads. Files are served through
    // the controller, never from a public folder.
    Route::prefix('reviews')->name('reviews.')->middleware('can:manage-reviews')->group(function () {
        Route::get('/', [ReviewController::class, 'index'])->name('index');
        Route::post('/', [ReviewController::class, 'store'])->name('store');
        Route::get('/files/{reviewFile}', [ReviewController::class, 'file'])->name('files.show');
        Route::patch('/{review}', [ReviewController::class, 'update'])->name('update');
        Route::delete('/{review}', [ReviewController::class, 'destroy'])->name('destroy');
    });

    // The Messages page of a business. Its JSON calls are below, outside
    // this group: the super admin and an account manager with no business
    // open use them too.
    Route::get('messages', [MessageController::class, 'index'])->middleware('can:use-messages')->name('messages.index');

    Route::prefix('customers')->name('customers.')->middleware('can:use-operations-app')->group(function () {
        Route::get('/', [CustomerController::class, 'index'])->name('index');
        Route::get('/blacklist', [CustomerController::class, 'blacklist'])->name('blacklist');

        // Bulk-writing client PII across the whole business is an owner's
        // action, not an agent's — same bar as the other admin-only writes.
        // The template carries no customer data, but sits behind the same
        // gate so the feature is visible only to those who can use it.
        Route::middleware('can:manage-users')->group(function () {
            Route::get('/import/template', [CustomerController::class, 'importTemplate'])->name('import.template');
            Route::post('/import', [CustomerController::class, 'import'])->name('import');
        });
    });

    Route::prefix('commission-entries')->name('commission-entries.')->group(function () {
        Route::get('/', [CommissionEntryController::class, 'index'])->name('index');
        Route::post('/invoices', [CommissionEntryController::class, 'generateInvoice'])->name('invoices.store');
        Route::post('/invoices/from-filters', [CommissionEntryController::class, 'generateInvoicesFromFilters'])->name('invoices.from-filters');
        Route::patch('/invoices/{invoice}/paid', [CommissionEntryController::class, 'markInvoicePaid'])->name('invoices.paid');
        Route::get('/invoices/{invoice}/download', [CommissionEntryController::class, 'downloadInvoice'])->name('invoices.download');
        Route::get('/invoices/{invoice}', [CommissionEntryController::class, 'showInvoice'])->name('invoices.show');
    });

    // Finance › Cash tracking: read-only view of the cash each courier
    // account is holding. Settling happens elsewhere.
    Route::middleware('can:manage-users')->get('finance/cash', [CashTrackingController::class, 'index'])->name('finance.cash.index');

    Route::prefix('settlements')->name('settlements.')->middleware('can:manage-users')->group(function () {
        Route::get('/', [CourierSettlementController::class, 'index'])->name('index');
        Route::get('/expected', [CourierSettlementController::class, 'expected'])->name('expected');
        Route::post('/', [CourierSettlementController::class, 'reconcile'])->name('reconcile');
        Route::patch('/{settlement}/dispute', [CourierSettlementController::class, 'dispute'])->name('dispute');
    });

    Route::middleware('can:manage-users')->prefix('reports')->name('reports.')->group(function () {
        Route::get('/', [ReportController::class, 'index'])->name('index');
        Route::post('/generate', [ReportController::class, 'generate'])->name('generate');
    });

});

// A creatives editor's own Creatives screen: his requests, his pay and
// his invoices.
// Outside the tenant app: he belongs to no business. The super admin runs
// the module from the platform (super-admin.creatives.*).
Route::prefix('creatives')->name('creatives.')->middleware(['auth', 'verified', 'can:use-creatives'])->group(function () {
    Route::get('/', [CreativeController::class, 'index'])->name('index');
    Route::post('/requests/{contentRequest}/push', [ContentRequestController::class, 'push'])->name('requests.push');
    Route::put('/requests/{contentRequest}/push', [ContentRequestController::class, 'pushUpdate'])->name('requests.pushUpdate');
    Route::post('/pushes', [ContentRequestController::class, 'selfPush'])->name('pushes.store');
    Route::get('/commissions', [CreativeCommissionController::class, 'index'])->name('commissions.index');
    Route::get('/commissions/invoices/{invoice}', [CreativeCommissionController::class, 'showInvoice'])->name('commissions.invoices.show');
    Route::get('/commissions/invoices/{invoice}/download', [CreativeCommissionController::class, 'downloadInvoice'])->name('commissions.invoices.download');
});

require __DIR__.'/settings.php';

// routes/webhooks.php is deliberately NOT required here — it is registered
// in bootstrap/app.php with no middleware, so inbound platform webhooks skip
// the session/cookie/Inertia stack entirely.
