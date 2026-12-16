<?php

use App\Enums\Courier;
use App\Enums\OrderCancelReason;
use App\Enums\OrderConfirmationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderReturnReason;
use App\Enums\UserRole;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Http;

uses(RefreshDatabase::class);

function makeShippedOrder(int $businessId, DeliveryAccount $account, array $overrides = []): Order
{
    return makeOrder($businessId, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'in_transit',
        'is_delivery_active' => true,
        'delivery_account_id' => $account->id,
        'courier_tracking_number' => 'TRACK-'.uniqid(),
        ...$overrides,
    ]);
}

test('the command updates delivery_status and clears is_delivery_active once a Sendit parcel is delivered', function () {
    Http::fake([
        'app.sendit.ma/api/v1/deliveries/*' => Http::response([
            'data' => ['status' => 'DELIVERED'],
        ], 200),
    ]);

    $admin = makeBusinessUser();
    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);
    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $order = makeShippedOrder($admin->business_id, $account);

    Artisan::call('orders:sync-delivery-statuses');

    $order->refresh();
    expect($order->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED);
    expect($order->is_delivery_active)->toBeFalse();
});

test('the command leaves an order untouched when the courier reports no new status', function () {
    Http::fake([
        'app.sendit.ma/api/v1/deliveries/*' => Http::response([
            'data' => ['status' => 'TRANSIT'],
        ], 200),
    ]);

    $admin = makeBusinessUser();
    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);
    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $order = makeShippedOrder($admin->business_id, $account, ['delivery_status' => 'in_transit']);

    Artisan::call('orders:sync-delivery-statuses');

    $order->refresh();
    expect($order->delivery_status)->toBe(OrderDeliveryStatus::IN_TRANSIT);
    expect($order->is_delivery_active)->toBeTrue();
});

test('the command only checks orders still flagged as delivery-active', function () {
    Http::fake([
        'app.sendit.ma/api/v1/deliveries/*' => Http::response([
            'data' => ['status' => 'DELIVERED'],
        ], 200),
    ]);

    $admin = makeBusinessUser();
    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);
    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $alreadyDelivered = makeShippedOrder($admin->business_id, $account, [
        'delivery_status' => 'delivered',
        'is_delivery_active' => false,
    ]);

    Artisan::call('orders:sync-delivery-statuses');

    Http::assertNothingSent();
    expect($alreadyDelivered->fresh()->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED);
});

test('a courier failure for one order does not stop the rest of the batch from being checked', function () {
    Http::fakeSequence('app.sendit.ma/api/v1/deliveries/*')
        ->push(['message' => 'server error'], 500)
        ->push(['data' => ['status' => 'DELIVERED']], 200);

    $admin = makeBusinessUser();
    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);
    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $failingOrder = makeShippedOrder($admin->business_id, $account);
    $succeedingOrder = makeShippedOrder($admin->business_id, $account);

    $exitCode = Artisan::call('orders:sync-delivery-statuses');

    expect($exitCode)->toBe(1);
    expect($failingOrder->fresh()->delivery_status)->toBe(OrderDeliveryStatus::IN_TRANSIT);
    expect($succeedingOrder->fresh()->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED);
});

test('the --business option restricts the sync to that business only', function () {
    Http::fake([
        'app.sendit.ma/api/v1/deliveries/*' => Http::response([
            'data' => ['status' => 'DELIVERED'],
        ], 200),
    ]);

    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);

    $adminA = makeBusinessUser();
    $accountA = DeliveryAccount::create([
        'business_id' => $adminA->business_id,
        'courier_id' => $courier->id,
        'label' => 'A account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $orderA = makeShippedOrder($adminA->business_id, $accountA);

    $adminB = makeBusinessUser();
    $accountB = DeliveryAccount::create([
        'business_id' => $adminB->business_id,
        'courier_id' => $courier->id,
        'label' => 'B account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $orderB = makeShippedOrder($adminB->business_id, $accountB);

    Artisan::call('orders:sync-delivery-statuses', ['--business' => $adminA->business_id]);

    expect($orderA->fresh()->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED);
    expect($orderB->fresh()->delivery_status)->toBe(OrderDeliveryStatus::IN_TRANSIT);
});

/**
 * UC-14: scanning a returned parcel into the warehouse must take the order
 * out of the poll's reach. return_received means the parcel is physically
 * here, not with the courier — the courier's own feed still says "refused"
 * or "returned" and must no longer win.
 */
test('a return scan ends delivery tracking so the poll cannot undo it, and undoing the scan resumes it', function () {
    Http::fake([
        'app.sendit.ma/api/v1/deliveries/*' => Http::response([
            'data' => ['status' => 'REJECTED'],
        ], 200),
    ]);

    $admin = makeBusinessUser();
    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);
    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $order = makeShippedOrder($admin->business_id, $account, ['delivery_status' => 'refused']);

    $service = app(OrderService::class);

    // The fulfilment agent scans the parcel back into the warehouse.
    $service->updateDeliveryStatus($order, OrderDeliveryStatus::RETURN_RECEIVED, $admin);
    expect($order->refresh()->is_delivery_active)->toBeFalse();

    // The courier's feed still reports REJECTED; the poll must skip the order.
    Artisan::call('orders:sync-delivery-statuses');
    expect($order->refresh()->delivery_status)->toBe(OrderDeliveryStatus::RETURN_RECEIVED);

    // Undoing the scan puts the parcel back in the courier's hands, so
    // tracking resumes.
    $service->updateDeliveryStatus($order, OrderDeliveryStatus::REFUSED, $admin);
    expect($order->refresh()->is_delivery_active)->toBeTrue();
});

test('updateDeliveryStatus ends tracking only at the three statuses where the courier is finished with the parcel', function (OrderDeliveryStatus $status) {
    $admin = makeBusinessUser();
    $order = makeOrder($admin->business_id, [
        'confirmation_status' => 'submitted_to_courier',
        // A starting status that differs from every dataset case, so the
        // early return for same-status transitions never kicks in.
        'delivery_status' => $status === OrderDeliveryStatus::AWAITING_PICKUP ? 'in_transit' : 'awaiting_pickup',
        'is_delivery_active' => true,
    ]);

    app(OrderService::class)->updateDeliveryStatus(
        $order,
        $status,
        $admin,
        $status === OrderDeliveryStatus::RETURNED_IN_TRANSIT ? OrderReturnReason::OTHER : null,
    );

    $shouldFinish = in_array($status, [
        OrderDeliveryStatus::DELIVERED,
        OrderDeliveryStatus::CANCELLED_AT_COURIER,
        OrderDeliveryStatus::RETURN_RECEIVED,
    ], true);

    expect($order->refresh()->is_delivery_active)->toBe(! $shouldFinish);
})->with(OrderDeliveryStatus::cases());

/**
 * PRD 7.2: cancelling a shipped order on the confirmation side never
 * touches is_delivery_active — the parcel is still with the courier, so it
 * stays tracked until the courier is actually done with it.
 */
test('cancelling a shipped order keeps it tracked and the poll still finishes it', function (UserRole $role) {
    Http::fake([
        'app.sendit.ma/api/v1/deliveries/*' => Http::response([
            'data' => ['status' => 'DELIVERED'],
        ], 200),
    ]);

    $admin = makeBusinessUser();
    $actor = $role === UserRole::ADMIN
        ? $admin
        : makeBusinessUser(['role' => $role->value, 'business_id' => $admin->business_id]);
    $courier = DeliveryCourrier::create(['name' => 'Sendit', 'slug' => Courier::SENDIT->value]);
    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 'test-token']),
        'status' => 'active',
    ]);
    $order = makeShippedOrder($admin->business_id, $account);

    app(OrderService::class)->updateStatus(
        $order,
        $actor,
        OrderConfirmationStatus::CANCELLED,
        OrderCancelReason::OTHER,
    );
    expect($order->refresh()->is_delivery_active)->toBeTrue();

    Artisan::call('orders:sync-delivery-statuses');

    $order->refresh();
    expect($order->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED);
    expect($order->is_delivery_active)->toBeFalse();
})->with([UserRole::ADMIN, UserRole::ACCOUNT_MANAGER, UserRole::CONFIRMATION_AGENT]);
