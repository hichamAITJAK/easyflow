<?php

use App\Enums\Courier;
use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderReturnReason;
use App\Models\CourierCityRate;
use App\Models\DeleveryCourrierCity;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use App\Services\Operations\Couriers\CourierTariffService;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;

uses(RefreshDatabase::class);

function coliixCourier(): DeliveryCourrier
{
    return DeliveryCourrier::firstOrCreate(['slug' => Courier::COLIIX->value], ['name' => 'Coliix']);
}

function coliixCity(string $name): DeleveryCourrierCity
{
    return DeleveryCourrierCity::firstOrCreate(['courrier_id' => coliixCourier()->id, 'name' => $name]);
}

/**
 * A Coliix account collecting from Agadir, with the public prices of four
 * cities loaded and the given deal of its own.
 *
 * @param  array<string, mixed>|null  $tariff
 * @return array{0: DeliveryAccount, 1: int}
 */
function makeColiixAccount(?array $tariff = null): array
{
    $admin = makeBusinessUser();
    $courier = coliixCourier();

    foreach (['Agadir' => 19, 'Casablanca' => 33, 'Ait Ourir' => 40, 'Oued Amlil' => 45] as $city => $fee) {
        coliixCity($city);

        CourierCityRate::create([
            'courier_id' => $courier->id,
            'pickup_key' => 'agadir',
            'city_key' => CourierTariffService::key($city),
            'city_name' => $city,
            'delivery_fee' => $fee,
            'return_fee' => 0,
        ]);
    }

    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'collect_city_id' => coliixCity('Agadir')->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['token' => 't']),
        'tariff' => $tariff,
        'status' => 'active',
    ]);

    return [$account, $admin->business_id];
}

function coliixParcel(int $businessId, DeliveryAccount $account, string $city, array $overrides = []): Order
{
    return makeOrder($businessId, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'out_for_delivery',
        'is_delivery_active' => true,
        'delivery_account_id' => $account->id,
        'courier_slug' => Courier::COLIIX->value,
        'courier_tracking_number' => 'TRK-'.uniqid(),
        'customer_city' => $city,
        'total_amount' => 199,
        ...$overrides,
    ]);
}

test('the delivery price is the public price capped at the account maximum', function (string $city, float $expected) {
    [$account] = makeColiixAccount(['max_delivery' => 35]);

    expect(app(CourierTariffService::class)->deliveryPrice($account, $city))->toBe($expected);
})->with([
    'above the maximum' => ['Oued Amlil', 35.0],
    'above the maximum too' => ['Ait Ourir', 35.0],
    'below the maximum stays' => ['Casablanca', 33.0],
    'well below the maximum stays' => ['Agadir', 19.0],
    'not on the public list' => ['Nowhere', 35.0],
    'written another way' => ['  oued  AMLIL ', 35.0],
]);

test('with no maximum the public price is used, and with nothing at all there is no price', function () {
    [$account] = makeColiixAccount();

    $tariffs = app(CourierTariffService::class);

    expect($tariffs->deliveryPrice($account, 'Ait Ourir'))->toBe(40.0)
        ->and($tariffs->deliveryPrice($account, 'Nowhere'))->toBeNull();
});

test('the cost is written when the parcel is delivered, not before', function () {
    [$account, $businessId] = makeColiixAccount(['max_delivery' => 35, 'refused' => 15]);
    $order = coliixParcel($businessId, $account, 'Oued Amlil', ['delivery_status' => 'in_transit']);
    $orders = app(OrderService::class);

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::OUT_FOR_DELIVERY);

    expect($order->fresh()->delivery_cost)->toBeNull();

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::DELIVERED);

    expect((float) $order->fresh()->delivery_cost)->toBe(35.0)
        ->and((float) $order->fresh()->refused_cost)->toBe(0.0);
});

test('a refused parcel costs the refused price and no delivery price, and keeps it on its way back', function () {
    [$account, $businessId] = makeColiixAccount(['max_delivery' => 35, 'refused' => 15]);
    $order = coliixParcel($businessId, $account, 'Casablanca');
    $orders = app(OrderService::class);

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::REFUSED);

    expect((float) $order->fresh()->refused_cost)->toBe(15.0)
        ->and((float) $order->fresh()->delivery_cost)->toBe(0.0);

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::RETURNED_IN_TRANSIT, returnReasonCode: OrderReturnReason::OTHER);

    expect((float) $order->fresh()->refused_cost)->toBe(15.0)
        ->and((float) $order->fresh()->returned_cost)->toBe(0.0)
        ->and((float) $order->fresh()->delivery_cost)->toBe(0.0);
});

test('a parcel returned without being refused, or cancelled, costs nothing', function () {
    [$account, $businessId] = makeColiixAccount(['max_delivery' => 35, 'refused' => 15]);
    $orders = app(OrderService::class);

    $returned = coliixParcel($businessId, $account, 'Casablanca');
    $orders->updateDeliveryStatus($returned, OrderDeliveryStatus::RETURNED_IN_TRANSIT, returnReasonCode: OrderReturnReason::OTHER);

    $cancelled = coliixParcel($businessId, $account, 'Casablanca');
    $orders->updateDeliveryStatus($cancelled, OrderDeliveryStatus::CANCELLED_AT_COURIER);

    foreach ([$returned, $cancelled] as $order) {
        expect((float) $order->fresh()->delivery_cost)->toBe(0.0)
            ->and((float) $order->fresh()->refused_cost)->toBe(0.0)
            ->and((float) $order->fresh()->returned_cost)->toBe(0.0);
    }
});

test('undoing a delivered status takes the cost back', function () {
    [$account, $businessId] = makeColiixAccount(['max_delivery' => 35]);
    $order = coliixParcel($businessId, $account, 'Ait Ourir');
    $orders = app(OrderService::class);

    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::DELIVERED);
    $orders->updateDeliveryStatus($order, OrderDeliveryStatus::OUT_FOR_DELIVERY);

    expect($order->fresh()->delivery_cost)->toBeNull();
});

test('an account with no prices and no public list keeps the cost its courier quoted', function () {
    $admin = makeBusinessUser();
    $courier = DeliveryCourrier::firstOrCreate(['slug' => Courier::SENDIT->value], ['name' => 'Sendit']);
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Rabat']);

    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'collect_city_id' => $city->id,
        'label' => 'Sendit',
        'api_credentials' => json_encode([]),
        'status' => 'active',
    ]);

    $order = coliixParcel($admin->business_id, $account, 'Rabat', ['courier_slug' => Courier::SENDIT->value, 'delivery_cost' => 27]);

    app(OrderService::class)->updateDeliveryStatus($order, OrderDeliveryStatus::DELIVERED);

    expect((float) $order->fresh()->delivery_cost)->toBe(27.0);
});

test('an admin saves the prices of an account, and an empty form clears them', function () {
    [$account] = makeColiixAccount();
    $admin = $account->business->users()->first();

    $this->actingAs($admin)->put(route('delivery-couriers.tariff.update', $account), [
        'max_delivery' => '35',
        'refused' => '15',
    ])->assertSessionHasNoErrors()->assertRedirect(route('delivery-couriers.index'));

    expect($account->fresh()->tariff)->toBe(['max_delivery' => 35, 'refused' => 15]);

    $this->actingAs($admin)->put(route('delivery-couriers.tariff.update', $account), [
        'max_delivery' => '', 'refused' => '',
    ])->assertSessionHasNoErrors();

    expect($account->fresh()->tariff)->toBeNull();
});

test('prices are refused for another business account or a negative price', function () {
    [$account] = makeColiixAccount();
    $admin = $account->business->users()->first();

    $this->actingAs(makeBusinessUser())
        ->put(route('delivery-couriers.tariff.update', $account), ['max_delivery' => 35])
        ->assertNotFound();

    $this->actingAs($admin)
        ->put(route('delivery-couriers.tariff.update', $account), ['max_delivery' => -5])
        ->assertSessionHasErrors('max_delivery');

    expect($account->fresh()->tariff)->toBeNull();
});

test('a Coliix account can be connected with its prices', function () {
    $admin = makeBusinessUser();
    $city = coliixCity('Agadir');

    Http::fake(['my.coliix.com/*' => Http::response(['status' => true, 'msg' => []])]);

    $this->actingAs($admin)->post(route('delivery-couriers.store'), [
        'courier_id' => coliixCourier()->id,
        'collect_city_id' => $city->id,
        'label' => 'Coliix main',
        'client_id' => 'c-1',
        'api_key' => 'k-1',
        'max_delivery' => '35',
        'refused' => '15',
    ])->assertSessionHasNoErrors();

    $account = DeliveryAccount::withoutGlobalScopes()->where('business_id', $admin->business_id)->sole();

    expect($account->tariff)->toBe(['max_delivery' => 35, 'refused' => 15]);
});

test('couriers:apply-tariffs fills finished parcels that have no cost and leaves the others', function () {
    [$account, $businessId] = makeColiixAccount(['max_delivery' => 35, 'refused' => 15]);

    $delivered = coliixParcel($businessId, $account, 'Oued Amlil', ['delivery_status' => 'delivered', 'is_delivery_active' => false]);
    $agadir = coliixParcel($businessId, $account, 'Agadir', ['delivery_status' => 'delivered', 'is_delivery_active' => false]);
    $refused = coliixParcel($businessId, $account, 'Casablanca', ['delivery_status' => 'refused']);
    $typed = coliixParcel($businessId, $account, 'Casablanca', ['delivery_status' => 'delivered', 'is_delivery_active' => false, 'delivery_cost' => 99]);
    $moving = coliixParcel($businessId, $account, 'Casablanca');

    $this->artisan('couriers:apply-tariffs', ['--dry-run' => true])->assertSuccessful();

    expect($delivered->fresh()->delivery_cost)->toBeNull();

    $this->artisan('couriers:apply-tariffs')->assertSuccessful();

    expect((float) $delivered->fresh()->delivery_cost)->toBe(35.0)
        ->and((float) $agadir->fresh()->delivery_cost)->toBe(19.0)
        ->and((float) $refused->fresh()->refused_cost)->toBe(15.0)
        ->and((float) $typed->fresh()->delivery_cost)->toBe(99.0)
        ->and($moving->fresh()->delivery_cost)->toBeNull();

    $this->artisan('couriers:apply-tariffs', ['--all' => true])->assertSuccessful();

    expect((float) $typed->fresh()->delivery_cost)->toBe(33.0);
});

test('the Coliix city sync also loads its public prices, per pickup city', function () {
    coliixCourier();

    $this->artisan('couriers:sync-cities', ['--courier' => Courier::COLIIX->value])->assertSuccessful();
    $this->artisan('couriers:sync-cities', ['--courier' => Courier::COLIIX->value])->assertSuccessful();

    $price = fn (string $pickup, string $city) => (float) CourierCityRate::where('pickup_key', $pickup)
        ->where('city_key', CourierTariffService::key($city))
        ->value('delivery_fee');

    expect($price('agadir', 'Agadir'))->toBe(19.0)
        ->and($price('agadir', 'Casablanca'))->toBe(33.0)
        ->and($price('casablanca', 'Casablanca'))->toBe(20.0)
        ->and($price('casablanca', 'Agadir'))->toBe(35.0)
        ->and((float) CourierCityRate::where('pickup_key', 'agadir')->where('city_key', 'agadir')->value('return_fee'))->toBe(0.0)
        ->and(CourierCityRate::where('pickup_key', 'agadir')->where('city_key', 'agadir')->count())->toBe(1);
});
