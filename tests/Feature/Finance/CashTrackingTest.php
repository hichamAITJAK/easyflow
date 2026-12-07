<?php

use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Models\CourierSettlement;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

test('agents cannot open cash tracking', function () {
    $agent = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT]);

    $this->actingAs($agent)->get(route('finance.cash.index'))->assertForbidden();
});

test('cash tracking lists courier accounts with period figures and the running balance', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $courier = DeliveryCourrier::factory()->create(['name' => 'OzonExpress']);
    $account = DeliveryAccount::factory()->create(['business_id' => $admin->business_id, 'courier_id' => $courier->id, 'label' => 'Casa account']);

    // Courier: 3 parcels shipped this week — one delivered (300 − 30),
    // one returned, one still on its way.
    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => now()->subDays(2), 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 300, 'delivery_cost' => 30]);
    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => now()->subDays(2), 'delivery_status' => OrderDeliveryStatus::RETURN_RECEIVED, 'total_amount' => 150]);
    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => now()->subDay(), 'delivery_status' => OrderDeliveryStatus::IN_TRANSIT, 'total_amount' => 120]);
    // An old delivered parcel outside the 7-day window still counts in the balance.
    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => now()->subDays(40), 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 100, 'delivery_cost' => 10]);
    // A test order never counts.
    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => now()->subDay(), 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 999, 'is_test' => true]);

    $this->actingAs($admin)
        ->get(route('finance.cash.index', ['period' => '7d']))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('finance/cash')
            ->where('couriers.0.name', 'Casa account')
            ->where('couriers.0.subtitle', 'OzonExpress')
            ->where('couriers.0.shipped', 3)
            ->where('couriers.0.delivered', 1)
            ->where('couriers.0.returned', 1)
            ->where('couriers.0.inTransit', 1)
            ->where('couriers.0.deliveryRatePct', 33)
            ->where('couriers.0.collectedMad', 300)
            ->where('couriers.0.deliveryCostMad', 30)
            ->where('couriers.0.stillOwedMad', 360)
            ->where('couriers.0.unsettledParcels', 2)
            ->where('couriers.0.lastSettlement', null)
            ->missing('deliveryGuys')
            ->etc());
});

test('a closed settlement takes its parcels out of the courier balance', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $account = DeliveryAccount::factory()->create(['business_id' => $admin->business_id]);

    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => '2026-09-10 10:00:00', 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 400, 'delivery_cost' => 40]);
    makeOrder($admin->business_id, ['delivery_account_id' => $account->id, 'shipped_at' => now()->subDay(), 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 250, 'delivery_cost' => 25]);

    CourierSettlement::create([
        'business_id' => $admin->business_id,
        'delivery_account_id' => $account->id,
        'period_start' => '2026-09-01',
        'period_end' => '2026-09-30',
        'expected_amount' => 400,
        'actual_amount' => 400,
        'difference_amount' => 0,
        'status' => 'reconciled',
    ]);

    $this->actingAs($admin)
        ->get(route('finance.cash.index'))
        ->assertInertia(fn ($page) => $page
            ->where('couriers.0.stillOwedMad', 225)
            ->where('couriers.0.unsettledParcels', 1)
            ->where('couriers.0.lastSettlement.status', 'matched')
            ->where('couriers.0.lastSettlement.at', '2026-09-30')
            ->etc());
});

test('another business never sees your carriers', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $stranger = makeBusinessUser(['role' => UserRole::ADMIN]);
    DeliveryAccount::factory()->create(['business_id' => $stranger->business_id]);

    $this->actingAs($admin)
        ->get(route('finance.cash.index'))
        ->assertInertia(fn ($page) => $page->has('couriers', 0));
});

// ------------------------------------------------------------ super admin

test('the super admin sees every business courier account, each naming its business', function () {
    $acme = makeBusinessUser(['role' => UserRole::ADMIN]);
    $zeta = makeBusinessUser(['role' => UserRole::ADMIN]);
    $acme->business->update(['name' => 'Acme']);
    $zeta->business->update(['name' => 'Zeta']);
    $courier = DeliveryCourrier::factory()->create(['name' => 'Sendit']);
    $acmeAccount = DeliveryAccount::factory()->create(['business_id' => $acme->business_id, 'courier_id' => $courier->id, 'label' => 'Acme Sendit']);
    $zetaAccount = DeliveryAccount::factory()->create(['business_id' => $zeta->business_id, 'courier_id' => $courier->id, 'label' => 'Zeta Sendit']);

    makeOrder($acme->business_id, ['delivery_account_id' => $acmeAccount->id, 'shipped_at' => now()->subDay(), 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 300, 'delivery_cost' => 30]);
    makeOrder($zeta->business_id, ['delivery_account_id' => $zetaAccount->id, 'shipped_at' => now()->subDay(), 'delivery_status' => OrderDeliveryStatus::DELIVERED, 'total_amount' => 100, 'delivery_cost' => 20]);

    $this->actingAs(superAdmin())
        ->get(route('super-admin.cash-tracking'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/cash-tracking/index')
            ->has('businesses', 2)
            ->has('couriers', 2)
            ->where('couriers.0.name', 'Acme Sendit')
            ->where('couriers.0.business.name', 'Acme')
            ->where('couriers.0.stillOwedMad', 270)
            ->where('couriers.1.business.name', 'Zeta')
            ->where('couriers.1.stillOwedMad', 80)
            ->etc());

    // Narrowed to one business.
    $this->actingAs(superAdmin())
        ->get(route('super-admin.cash-tracking', ['business' => $zeta->business_id]))
        ->assertInertia(fn ($page) => $page
            ->has('couriers', 1)
            ->where('couriers.0.name', 'Zeta Sendit')
            ->where('filters.business', (string) $zeta->business_id)
            ->etc());
});

test('only the super admin opens the platform cash tracking and profit calculator', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);

    $this->actingAs($admin)->get(route('super-admin.cash-tracking'))->assertForbidden();
    $this->actingAs($admin)->get(route('super-admin.profit-calculator'))->assertForbidden();

    $this->actingAs(superAdmin())->get(route('super-admin.profit-calculator'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page->component('super-admin/profit-calculator/index'));
});
