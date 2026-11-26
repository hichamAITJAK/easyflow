<?php

use App\Enums\OrderCancelReason;
use App\Enums\OrderConfirmationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Models\CommissionLedgerEntry;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\OrderStatusEvent;
use App\Models\User;
use App\Services\Operations\Dashboard\DashboardMetrics;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

/**
 * The period's figures for a business, summed over its days.
 *
 * @param  array<string, mixed>  $filters
 */
function metricsTotal(int $businessId, string $column, array $filters = [], ?string $dimension = null): float
{
    return (float) app(DashboardMetrics::class)
        ->daily($businessId, today()->subDays(29), today(), $filters, $dimension)
        ->sum($column);
}

test('an order confirmed twice is one confirmed order', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $order = makeOrder($admin->business_id);
    $orders = app(OrderService::class);

    $orders->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);
    $orders->updateStatus($order, $admin, OrderConfirmationStatus::CALLBACK);
    $orders->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(metricsTotal($admin->business_id, 'orders_count'))->toBe(1.0)
        ->and(metricsTotal($admin->business_id, 'confirmed_count'))->toBe(1.0);
});

test('an order confirmed then cancelled counts as cancelled only', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $order = makeOrder($admin->business_id);
    $orders = app(OrderService::class);

    $orders->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);
    $orders->updateStatus($order, $admin, OrderConfirmationStatus::CANCELLED, OrderCancelReason::OUT_OF_STOCK);

    expect(metricsTotal($admin->business_id, 'confirmed_count'))->toBe(0.0)
        ->and(metricsTotal($admin->business_id, 'cancelled_count'))->toBe(1.0);
});

test('an undone refusal is no longer counted', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $order = makeOrder($admin->business_id, ['confirmation_status' => 'submitted_to_courier', 'delivery_status' => 'out_for_delivery']);
    $orders = app(OrderService::class);

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::REFUSED);

    expect(metricsTotal($admin->business_id, 'refused_count'))->toBe(1.0)
        ->and(metricsTotal($admin->business_id, 'returned_count'))->toBe(1.0);

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::OUT_FOR_DELIVERY);

    expect(metricsTotal($admin->business_id, 'refused_count'))->toBe(0.0)
        ->and(metricsTotal($admin->business_id, 'returned_count'))->toBe(0.0);
});

test('test and deleted orders never count', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);

    makeOrder($admin->business_id);
    makeOrder($admin->business_id, ['is_test' => true]);
    makeOrder($admin->business_id)->delete();

    expect(metricsTotal($admin->business_id, 'orders_count'))->toBe(1.0);
});

test('filters and dimensions only keep the matching orders', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $agent = User::factory()->create(['business_id' => $admin->business_id, 'role' => UserRole::CONFIRMATION_AGENT]);
    $store = makeStore($admin->business_id);

    makeOrdersFor(['business_id' => $admin->business_id, 'agent_id' => $agent->id, 'store_id' => $store->id, 'orders_count' => 5, 'confirmed_count' => 3]);
    makeOrdersFor(['business_id' => $admin->business_id, 'orders_count' => 4]);

    expect(metricsTotal($admin->business_id, 'orders_count'))->toBe(9.0)
        ->and(metricsTotal($admin->business_id, 'orders_count', ['agent_id' => $agent->id]))->toBe(5.0)
        ->and(metricsTotal($admin->business_id, 'orders_count', ['store_ids' => [$store->id]]))->toBe(5.0)
        ->and(metricsTotal($admin->business_id, 'confirmed_count', [], 'agent_id'))->toBe(3.0)
        // Unassigned orders sit on no agent row.
        ->and(metricsTotal($admin->business_id, 'orders_count', [], 'agent_id'))->toBe(5.0);
});

test('commissions come from the ledger, by the day they were written', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $agent = User::factory()->create(['business_id' => $admin->business_id, 'role' => UserRole::CONFIRMATION_AGENT]);

    $entry = fn (float $amount, string $type, $at) => CommissionLedgerEntry::create([
        'business_id' => $admin->business_id,
        'user_id' => $agent->id,
        'amount' => $amount,
        'entry_type' => $type,
    ])->forceFill(['created_at' => $at])->save();

    $entry(30, 'earned', now());
    $entry(20, 'earned', now());
    $entry(-20, 'reversal', now());
    $entry(99, 'earned', now()->subDays(60));

    expect(metricsTotal($admin->business_id, 'commission_total'))->toBe(30.0)
        ->and(metricsTotal($admin->business_id, 'commission_total', ['agent_id' => $agent->id]))->toBe(30.0);
});

test('delivery time runs from shipped to the moment the parcel was marked delivered', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $account = DeliveryAccount::factory()->create([
        'business_id' => $admin->business_id,
        'courier_id' => DeliveryCourrier::factory()->create()->id,
    ]);

    $order = makeOrder($admin->business_id, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'delivered',
        'delivery_account_id' => $account->id,
        'shipped_at' => now()->subDays(2),
    ]);

    OrderStatusEvent::create([
        'business_id' => $admin->business_id,
        'order_id' => $order->id,
        'from_status' => 'out_for_delivery',
        'to_status' => 'delivered',
    ])->forceFill(['created_at' => $order->shipped_at->copy()->addDay()])->save();

    expect(metricsTotal($admin->business_id, 'delivery_seconds_total', [], 'delivery_account_id'))->toBe(86400.0);
});

test('a business shows the same numbers on its own dashboard and on the super admin one', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);

    // 20 orders: 12 confirmed, of which 5 delivered and 2 returned; 3 cancelled.
    makeOrdersFor([
        'business_id' => $admin->business_id,
        'orders_count' => 20,
        'confirmed_count' => 12,
        'submitted_to_courier_count' => 9,
        'delivered_count' => 5,
        'returned_count' => 2,
        'cancelled_count' => 3,
    ]);

    $this->actingAs($admin)->get(route('dashboard'))
        ->assertInertia(fn ($page) => $page
            ->where('kpis.received.value', 20)
            ->where('kpis.confirmed.value', 12)
            ->where('kpis.delivered.value', 5)
            ->where('kpis.returned.value', 2)
            ->etc());

    $this->actingAs(superAdmin())->get(route('super-admin.dashboard', ['business' => $admin->business_id]))
        ->assertInertia(fn ($page) => $page
            ->where('businesses.rows.0.orders', 20)
            ->where('businesses.rows.0.confirmed.0', 12)
            ->where('businesses.rows.0.delivered.0', 5)
            ->where('businesses.rows.0.returned.0', 2)
            ->etc());
});
