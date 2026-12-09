<?php

use App\Enums\Courier;
use App\Enums\DeliveryAccountStatus;
use App\Enums\OrderDeliveryStatus;
use App\Models\CourierTrackingEvent;
use App\Models\DeleveryCourrierCity;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use App\Services\Connectivity\Olivraison\OlivraisonClient;
use App\Services\Operations\Couriers\OlivraisonService;
use App\Services\Operations\IntegrationManagerService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;

uses(RefreshDatabase::class);

const OLIV = 'https://partners.olivraison.com';

function olivraisonCourier(): DeliveryCourrier
{
    return DeliveryCourrier::firstOrCreate(['slug' => Courier::OLIVRAISON->value], ['name' => 'Olivraison']);
}

/**
 * @return array{0: DeliveryAccount, 1: DeliveryCourrier, 2: int}
 */
function makeOlivraisonAccount(): array
{
    $admin = makeBusinessUser();
    $courier = olivraisonCourier();
    $pickup = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Casablanca']);

    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'collect_city_id' => $pickup->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['api_key' => 'api-key-1', 'secret_key' => 'secret-1']),
        'status' => 'active',
    ]);

    return [$account, $courier, $admin->business_id];
}

function makeOlivraisonOrder(int $businessId, DeliveryAccount $account, array $overrides = []): Order
{
    return makeOrder($businessId, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'awaiting_pickup',
        'is_delivery_active' => true,
        'delivery_account_id' => $account->id,
        'courier_slug' => Courier::OLIVRAISON->value,
        'courier_tracking_number' => 'OLV123456',
        ...$overrides,
    ]);
}

/**
 * @param  array<string, mixed>  $routes  Extra fakes, by URL pattern.
 */
function fakeOlivraison(array $routes = [], bool $loginOk = true): void
{
    Http::fake([
        OLIV.'/auth/login' => $loginOk
            ? Http::response(['token' => 'jwt-1', 'expiration' => '7d'])
            : Http::response(['code' => '002', 'description' => 'Client not authorized'], 401),
        ...$routes,
    ]);
}

test('connecting an Olivraison account checks the keys, saves them and loads the cities', function () {
    fakeOlivraison([OLIV.'/cities' => Http::response([
        ['name' => 'Casablanca', 'price' => 20],
        ['name' => 'Rabat', 'price' => 35],
        ['name' => 'Agadir', 'price' => 35],
    ])]);

    $admin = makeBusinessUser();
    $courier = olivraisonCourier();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Casablanca']);

    $response = $this->actingAs($admin)->post(route('delivery-couriers.store'), [
        'label' => 'Main account',
        'courier_id' => $courier->id,
        'collect_city_id' => $city->id,
        'api_key' => 'api-key-1',
        'secret_key' => 'secret-1',
    ]);

    $account = DeliveryAccount::where('business_id', $admin->business_id)->firstOrFail();
    $response->assertRedirect(route('delivery-couriers.connected', $account));

    expect($account->status)->toBe(DeliveryAccountStatus::ACTIVE)
        ->and(json_decode($account->api_credentials, true))->toBe(['api_key' => 'api-key-1', 'secret_key' => 'secret-1'])
        // Casablanca was already there: it is not added twice.
        ->and(DeleveryCourrierCity::where('courrier_id', $courier->id)->orderBy('name')->pluck('name')->all())
        ->toBe(['Agadir', 'Casablanca', 'Rabat']);

    Http::assertSent(fn (Request $request) => $request->url() === OLIV.'/auth/login'
        && $request['apiKey'] === 'api-key-1'
        && $request['secretKey'] === 'secret-1');
    Http::assertSent(fn (Request $request) => $request->url() === OLIV.'/cities'
        && $request->hasHeader('Authorization', 'Bearer jwt-1'));
});

test('connecting an Olivraison account with rejected keys creates no account', function () {
    fakeOlivraison(loginOk: false);

    $admin = makeBusinessUser();
    $courier = olivraisonCourier();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Casablanca']);

    $this->actingAs($admin)->post(route('delivery-couriers.store'), [
        'label' => 'Main account',
        'courier_id' => $courier->id,
        'collect_city_id' => $city->id,
        'api_key' => 'api-key-1',
        'secret_key' => 'wrong',
    ])->assertSessionHasErrors('secret_key');

    expect(DeliveryAccount::where('business_id', $admin->business_id)->exists())->toBeFalse();
});

test('an Olivraison account needs both keys', function () {
    $admin = makeBusinessUser();
    $courier = olivraisonCourier();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Casablanca']);

    $this->actingAs($admin)->post(route('delivery-couriers.store'), [
        'label' => 'Main account',
        'courier_id' => $courier->id,
        'collect_city_id' => $city->id,
    ])->assertSessionHasErrors(['api_key', 'secret_key']);
});

test('addParcel creates a confirmed package by city name and reads its fees', function () {
    [$account, $courier, $businessId] = makeOlivraisonAccount();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Rabat']);

    $order = makeOrder($businessId, [
        'reference' => 'ORD-OLV1',
        'customer_name' => 'Ahmed Benali',
        'customer_phone' => '+212612345678',
        'customer_address' => '12 Rue Hassan II',
        'total_amount' => 299,
        'parcel_note' => 'Appeler avant',
        'parcel_nature' => 'Robe longue',
        'parcel_open' => false,
    ]);

    fakeOlivraison([
        OLIV.'/package' => Http::response([
            'status' => 'CONFIRMED',
            'trackingID' => 'OLV123456',
            'partnerTrackingID' => 'ORD-OLV1',
            'warehouse' => 'Casablanca',
        ], 201),
        OLIV.'/package/OLV123456' => Http::response([
            'trackingID' => 'OLV123456',
            'status' => 'CONFIRMED',
            'deliveryFees' => 35,
            'returnedFees' => 0,
            'canceledFees' => 10,
        ]),
    ]);

    $parcel = app(IntegrationManagerService::class)->courierForAccount($account)->addParcel($order, $city);

    expect($parcel->trackingNumber)->toBe('OLV123456')
        ->and($parcel->deliveryCost)->toBe(35.0)
        ->and($parcel->returnedCost)->toBe(0.0)
        // A parcel refused at the door is CANCELED at Olivraison.
        ->and($parcel->refusedCost)->toBe(10.0);

    Http::assertSent(function (Request $request) {
        if ($request->method() !== 'POST' || $request->url() !== OLIV.'/package') {
            return false;
        }

        $sent = $request->data();

        return $request->hasHeader('Authorization', 'Bearer jwt-1')
            && $sent['price'] == 299
            && $sent['description'] === 'Robe longue'
            && $sent['comment'] === 'Appeler avant'
            && $sent['partnerTrackingID'] === 'ORD-OLV1'
            && $sent['noOpen'] === true
            && ! array_key_exists('orderId', $sent)
            && $sent['destination'] === [
                'name' => 'Ahmed Benali',
                'phone' => '0612345678',
                'city' => 'Rabat',
                'streetAddress' => '12 Rue Hassan II',
            ];
    });
});

test('a package is created even when its fees cannot be read', function () {
    [$account, $courier, $businessId] = makeOlivraisonAccount();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Rabat']);

    fakeOlivraison([
        OLIV.'/package' => Http::response(['status' => 'CONFIRMED', 'trackingID' => 'OLV9'], 201),
        OLIV.'/package/OLV9' => Http::response(['code' => '500', 'description' => 'Server error'], 500),
    ]);

    $parcel = (new OlivraisonService($account))->addParcel(makeOrder($businessId), $city);

    expect($parcel->trackingNumber)->toBe('OLV9')
        ->and($parcel->deliveryCost)->toBeNull();
});

test('a rejected Olivraison package raises a RequestException with its reason', function () {
    [$account, $courier, $businessId] = makeOlivraisonAccount();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Nowhere']);

    fakeOlivraison([OLIV.'/package' => Http::response(['code' => '004', 'description' => 'Invalid city'], 400)]);

    try {
        (new OlivraisonService($account))->addParcel(makeOrder($businessId), $city);
        $this->fail('The package should have been refused.');
    } catch (RequestException $e) {
        expect(OlivraisonClient::errorMessage($e->response))->toBe('Invalid city');
    }
});

test('the token is reused, and renewed once when Olivraison answers 401', function () {
    [$account] = makeOlivraisonAccount();

    $logins = 0;
    $calls = 0;

    Http::fake(function (Request $request) use (&$logins, &$calls) {
        if (str_ends_with($request->url(), '/auth/login')) {
            $logins++;

            return Http::response(['token' => "jwt-{$logins}"]);
        }

        $calls++;

        // The first token is revoked after its first use.
        return $request->hasHeader('Authorization', 'Bearer jwt-1') && $calls > 1
            ? Http::response(['code' => '002', 'description' => 'Client not authorized'], 401)
            : Http::response(['trackingID' => 'OLV123456', 'status' => 'TRANSIT']);
    });

    $service = new OlivraisonService($account);

    expect($service->getCurrentStatus('OLV123456'))->toBe('TRANSIT')
        ->and($service->getCurrentStatus('OLV123456'))->toBe('TRANSIT')
        ->and($logins)->toBe(2);
});

test('Olivraison statuses map to our delivery statuses', function (string $status, ?OrderDeliveryStatus $expected) {
    expect((new OlivraisonService)->mapDeliveryStatus($status))->toBe($expected);
})->with([
    ['CREATED', null],
    ['CONFIRMED', null],
    ['PICKUP', null],
    ['ARCHIVED', null],
    ['PICKEDUP', OrderDeliveryStatus::IN_TRANSIT],
    ['RECIVED', OrderDeliveryStatus::IN_TRANSIT],
    ['INTERESTED', OrderDeliveryStatus::IN_TRANSIT],
    ['TRANSIT', OrderDeliveryStatus::OUT_FOR_DELIVERY],
    ['transit', OrderDeliveryStatus::OUT_FOR_DELIVERY],
    ['REPORTED', OrderDeliveryStatus::POSTPONED],
    ['SCHEDULED', OrderDeliveryStatus::POSTPONED],
    ['CITY_CHANGED', OrderDeliveryStatus::CHANGED],
    ['DELIVERED', OrderDeliveryStatus::DELIVERED],
    ['CANCELED', OrderDeliveryStatus::REFUSED],
    ['RETURNED', OrderDeliveryStatus::RETURNED_IN_TRANSIT],
    ['CUSTOMER_CANCELED', OrderDeliveryStatus::CANCELLED_AT_COURIER],
    ['DELETED', OrderDeliveryStatus::CANCELLED_AT_COURIER],
]);

test('an unknown Olivraison status throws', function () {
    expect(fn () => (new OlivraisonService)->mapDeliveryStatus('TELEPORTED'))->toThrow(InvalidArgumentException::class);
});

test('the status sync moves an Olivraison parcel and keeps its steps in the history', function () {
    [$account, , $businessId] = makeOlivraisonAccount();
    $order = makeOlivraisonOrder($businessId, $account);

    fakeOlivraison([OLIV.'/package/OLV123456' => Http::response([
        'trackingID' => 'OLV123456',
        'status' => 'DELIVERED',
        // Given newest first: the sync reads them oldest first.
        'history' => [
            ['updateAt' => '2026-12-08T15:30:00Z', 'status' => 'DELIVERED', 'msg' => ''],
            ['updateAt' => '2026-12-08T09:00:00Z', 'status' => 'TRANSIT', 'msg' => ''],
            ['updateAt' => '2026-12-07T18:00:00Z', 'status' => 'PICKEDUP', 'msg' => ''],
        ],
    ])]);

    $this->artisan('orders:sync-delivery-statuses')->assertSuccessful();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED);

    $steps = CourierTrackingEvent::withoutGlobalScopes()->where('order_id', $order->id)->orderBy('happened_at')->pluck('status')->all();

    expect($steps)->toBe(['PICKEDUP', 'TRANSIT', 'DELIVERED']);

    // A second run adds nothing.
    $this->artisan('orders:sync-delivery-statuses')->assertSuccessful();

    expect(CourierTrackingEvent::withoutGlobalScopes()->where('order_id', $order->id)->count())->toBe(3);
});

test('a parcel Olivraison does not know keeps its status', function () {
    [$account, , $businessId] = makeOlivraisonAccount();
    $order = makeOlivraisonOrder($businessId, $account);

    fakeOlivraison([OLIV.'/package/OLV123456' => Http::response(['code' => '404', 'description' => 'Package not found'], 404)]);

    $this->artisan('orders:sync-delivery-statuses')->assertSuccessful();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::AWAITING_PICKUP);
});

test('the city sync uses the configured keys, or a connected account', function () {
    olivraisonCourier();
    // Whatever keys the local .env holds, the test starts with none.
    config(['services.olivraison.api_key' => null, 'services.olivraison.secret_key' => null]);
    fakeOlivraison([OLIV.'/cities' => Http::response([['name' => 'Rabat', 'price' => 35], ['name' => 'Fès', 'price' => 35]])]);

    $this->artisan('couriers:sync-cities', ['--courier' => Courier::OLIVRAISON->value])
        ->expectsOutputToContain('skipped')
        ->assertSuccessful();

    config(['services.olivraison.api_key' => 'api-key-env', 'services.olivraison.secret_key' => 'secret-env']);

    $this->artisan('couriers:sync-cities', ['--courier' => Courier::OLIVRAISON->value])->assertSuccessful();
    $this->artisan('couriers:sync-cities', ['--courier' => Courier::OLIVRAISON->value])->assertSuccessful();

    expect(DeleveryCourrierCity::where('courrier_id', olivraisonCourier()->id)->pluck('name')->sort()->values()->all())
        ->toBe(['Fès', 'Rabat']);

    Http::assertSent(fn (Request $request) => $request->url() === OLIV.'/auth/login' && $request['apiKey'] === 'api-key-env');
});
