<?php

use App\Enums\Courier;
use App\Enums\DeliveryAccountStatus;
use App\Enums\OrderDeliveryStatus;
use App\Models\Business;
use App\Models\CourierTrackingEvent;
use App\Models\DeleveryCourrierCity;
use App\Models\DeliveryAccount;
use App\Models\DeliveryCourrier;
use App\Models\Order;
use App\Services\Operations\Couriers\HavanaService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request;
use Illuminate\Http\Client\RequestException;
use Illuminate\Support\Facades\Http;

uses(RefreshDatabase::class);

function havanaCourier(): DeliveryCourrier
{
    return DeliveryCourrier::firstOrCreate(['slug' => Courier::HAVANA->value], ['name' => 'Havana Express']);
}

/**
 * @return array{0: DeliveryAccount, 1: DeliveryCourrier, 2: int}
 */
function makeHavanaAccount(?string $webhookSecret = 'webhook-secret'): array
{
    $admin = makeBusinessUser();
    $courier = havanaCourier();
    $pickup = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'casablanca', 'external_courrier_id' => '1']);

    $account = DeliveryAccount::create([
        'business_id' => $admin->business_id,
        'courier_id' => $courier->id,
        'collect_city_id' => $pickup->id,
        'label' => 'Main account',
        'api_credentials' => json_encode(['api_key' => 'key-1']),
        'webhook_secret' => $webhookSecret,
        'status' => 'active',
    ]);

    return [$account, $courier, $admin->business_id];
}

function makeHavanaOrder(int $businessId, DeliveryAccount $account, array $overrides = []): Order
{
    return makeOrder($businessId, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'awaiting_pickup',
        'is_delivery_active' => true,
        'delivery_account_id' => $account->id,
        'courier_slug' => Courier::HAVANA->value,
        'courier_tracking_number' => 'WSL-1',
        ...$overrides,
    ]);
}

/**
 * @param  array<string, mixed>  $data
 * @return array{0: string, 1: array<string, string>}
 */
function havanaEvent(array $data, string $type = 'order.status_changed', string $secret = 'webhook-secret', ?int $timestamp = null): array
{
    $timestamp ??= time();
    $body = json_encode(['id' => 'evt_1', 'type' => $type, 'created_at' => now()->toIso8601String(), 'data' => $data]);

    return [$body, [
        'CONTENT_TYPE' => 'application/json',
        'HTTP_X_HAVANA_TIMESTAMP' => (string) $timestamp,
        'HTTP_X_HAVANA_SIGNATURE' => 'sha256='.hash_hmac('sha256', $timestamp.'.'.$body, $secret),
    ]];
}

function postHavanaEvent($test, int $businessId, string $body, array $headers)
{
    return $test->call('POST', route('webhooks.havana.receive', Business::find($businessId)->slug), [], [], [], $headers, $body);
}

test('connecting a Havana account with a valid key creates an active account', function () {
    $admin = makeBusinessUser();
    $courier = havanaCourier();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'casablanca', 'external_courrier_id' => '1']);

    Http::fake(['havanaexpress.site/*' => Http::response(['success' => true, 'meta' => ['total' => 0], 'orders' => []])]);

    $this->actingAs($admin)->post(route('delivery-couriers.store'), [
        'courier_id' => $courier->id,
        'collect_city_id' => $city->id,
        'label' => 'Havana main',
        'api_key' => 'key-1',
        'webhook_secret' => ' whsec-1 ',
    ])->assertSessionHasNoErrors();

    $account = DeliveryAccount::withoutGlobalScopes()->where('business_id', $admin->business_id)->sole();

    expect($account->status)->toBe(DeliveryAccountStatus::ACTIVE)
        ->and(json_decode($account->api_credentials, true))->toBe(['api_key' => 'key-1'])
        ->and($account->webhook_secret)->toBe('whsec-1');

    Http::assertSent(fn (Request $request) => $request->hasHeader('X-Api-Key', 'key-1')
        && str_starts_with($request->url(), 'https://havanaexpress.site/api/vendor/v1/orders/status'));
});

test('connecting a Havana account with a rejected key creates no account', function () {
    $admin = makeBusinessUser();
    $courier = havanaCourier();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'casablanca', 'external_courrier_id' => '1']);

    Http::fake(['havanaexpress.site/*' => Http::response(['success' => false, 'error' => 'Clé API invalide'], 401)]);

    $this->actingAs($admin)->post(route('delivery-couriers.store'), [
        'courier_id' => $courier->id,
        'collect_city_id' => $city->id,
        'label' => 'Havana main',
        'api_key' => 'wrong',
    ])->assertSessionHasErrors('api_key');

    expect(DeliveryAccount::withoutGlobalScopes()->count())->toBe(0);
});

test('addParcel sends the order to Havana by city id and takes its delivery fee', function () {
    [$account, $courier, $businessId] = makeHavanaAccount();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Rabat', 'external_courrier_id' => '6']);

    $order = makeOrder($businessId, [
        'reference' => 'ORD-HAV1',
        'customer_name' => 'Ahmed Benali',
        'customer_phone' => '+212612345678',
        'customer_address' => '12 Rue Hassan II',
        'total_amount' => 299,
        'parcel_note' => 'Appeler avant',
        'parcel_open' => true,
    ]);

    Http::fake(['havanaexpress.site/*' => Http::response(['success' => true, 'created_count' => 1, 'orders' => [[
        'order_id' => 15234,
        'tracking_code' => 'WSL-20260612143015XYZ4',
        'external_ref' => 'ORD-HAV1',
        'status' => 'EN_ATTENTE_RAMASSAGE',
        'city' => 'Rabat',
        'delivery_fee' => 25.00,
    ]]], 201)]);

    $parcel = (new HavanaService($account))->addParcel($order, $city);

    expect($parcel->trackingNumber)->toBe('WSL-20260612143015XYZ4')
        ->and($parcel->deliveryCost)->toBe(25.0)
        // From the price list: Havana charges nothing for a refusal.
        ->and($parcel->refusedCost)->toBe(0.0);

    Http::assertSent(function (Request $request) {
        $sent = $request->data()['orders'][0];

        return $request->method() === 'POST'
            && $request->url() === 'https://havanaexpress.site/api/vendor/v1/orders'
            && $request->hasHeader('X-Api-Key', 'key-1')
            && $sent['client_name'] === 'Ahmed Benali'
            && $sent['client_phone'] === '0612345678'
            && $sent['city_id'] === 6
            && $sent['price'] == 299
            && $sent['can_open'] === true
            && $sent['has_change'] === false
            && $sent['notes'] === 'Appeler avant'
            && $sent['external_ref'] === 'ORD-HAV1'
            && ! array_key_exists('quantity', $sent)
            && $sent['product_name'] !== '';
    });
});

test('addParcel refuses a city without a Havana id', function () {
    [$account, $courier, $businessId] = makeHavanaAccount();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Nowhere']);

    expect(fn () => (new HavanaService($account))->addParcel(makeOrder($businessId), $city))
        ->toThrow(InvalidArgumentException::class);
});

test('a rejected Havana order raises a RequestException', function () {
    [$account, $courier, $businessId] = makeHavanaAccount();
    $city = DeleveryCourrierCity::create(['courrier_id' => $courier->id, 'name' => 'Rabat', 'external_courrier_id' => '6']);

    Http::fake(['havanaexpress.site/*' => Http::response([
        'success' => false,
        'error' => 'Validation échouée — aucune commande créée.',
        'errors' => ['orders[0].client_phone doit contenir exactement 10 chiffres'],
    ], 422)]);

    expect(fn () => (new HavanaService($account))->addParcel(makeOrder($businessId), $city))
        ->toThrow(RequestException::class);
});

test('Havana codes and French labels map to our delivery statuses', function (string $status, ?OrderDeliveryStatus $expected) {
    expect((new HavanaService)->mapDeliveryStatus($status))->toBe($expected);
})->with([
    ['EN_ATTENTE_RAMASSAGE', null],
    ['CLIENT_INTERESSE', null],
    ['RAMASSE', OrderDeliveryStatus::IN_TRANSIT],
    ['AU_HUB', OrderDeliveryStatus::IN_TRANSIT],
    ['MISE_EN_DISTRIBUTION', OrderDeliveryStatus::OUT_FOR_DELIVERY],
    ['Mise en distribution', OrderDeliveryStatus::OUT_FOR_DELIVERY],
    ['LIVRE', OrderDeliveryStatus::DELIVERED],
    ['Livré', OrderDeliveryStatus::DELIVERED],
    ['livre', OrderDeliveryStatus::DELIVERED],
    ['REFUSE', OrderDeliveryStatus::REFUSED],
    ['PAS_INTERESSE', OrderDeliveryStatus::DELIVERY_ATTEMPT_FAILED],
    ['NO_RESPONSE_JOUR_2', OrderDeliveryStatus::DELIVERY_ATTEMPT_FAILED],
    ['PROGRAMME', OrderDeliveryStatus::POSTPONED],
    ['ECHANGE', OrderDeliveryStatus::CHANGED],
    ['RETOUR_RECU_STOCK', OrderDeliveryStatus::RETURNED_IN_TRANSIT],
    ['ANNULE_FACTURE', OrderDeliveryStatus::CANCELLED_AT_COURIER],
]);

test('an unknown Havana status throws', function () {
    expect(fn () => (new HavanaService)->mapDeliveryStatus('TELEPORTED'))->toThrow(InvalidArgumentException::class);
});

test('the status sync moves a Havana parcel and keeps the step in its history', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);

    Http::fake(['havanaexpress.site/*' => Http::response(['success' => true, 'orders' => [[
        'tracking_code' => 'WSL-1',
        'status' => 'MISE_EN_DISTRIBUTION',
        'status_label' => 'Mise en distribution',
        'updated_at' => '2026-06-13 09:12:44',
        'payment' => ['status' => 'unpaid'],
    ]]])]);

    $this->artisan('orders:sync-delivery-statuses')->assertSuccessful();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::OUT_FOR_DELIVERY);

    $event = CourierTrackingEvent::withoutGlobalScopes()->where('order_id', $order->id)->sole();

    expect($event->status)->toBe('Mise en distribution')
        ->and($event->payment_state)->toBe('Non Payé');
});

test('a parcel Havana does not know keeps its status', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);

    Http::fake(['havanaexpress.site/*' => Http::response(['success' => true, 'orders' => []])]);

    $this->artisan('orders:sync-delivery-statuses')->assertSuccessful();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::AWAITING_PICKUP);
});

test('a signed Havana webhook moves the order and records the step', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);

    [$body, $headers] = havanaEvent([
        'tracking_code' => 'WSL-1',
        'status' => 'LIVRE',
        'previous_status' => 'MISE_EN_DISTRIBUTION',
        'occurred_at' => now()->toIso8601String(),
        'sequence' => 905117,
    ]);

    postHavanaEvent($this, $businessId, $body, $headers)->assertOk()->assertJson(['received' => true]);

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED)
        ->and(CourierTrackingEvent::withoutGlobalScopes()->where('order_id', $order->id)->sole()->status)->toBe('Livré');
});

test('an older Havana event that arrives late is recorded but does not move the order back', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);

    [$body, $headers] = havanaEvent(['tracking_code' => 'WSL-1', 'status' => 'LIVRE', 'occurred_at' => now()->toIso8601String()]);
    postHavanaEvent($this, $businessId, $body, $headers)->assertOk();

    [$body, $headers] = havanaEvent(['tracking_code' => 'WSL-1', 'status' => 'MISE_EN_DISTRIBUTION', 'occurred_at' => now()->subHours(3)->toIso8601String()]);
    postHavanaEvent($this, $businessId, $body, $headers)->assertOk();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::DELIVERED)
        ->and(CourierTrackingEvent::withoutGlobalScopes()->where('order_id', $order->id)->count())->toBe(2);
});

test('a Havana webhook is refused with a wrong secret, an old timestamp, or no saved secret', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);
    $data = ['tracking_code' => 'WSL-1', 'status' => 'LIVRE', 'occurred_at' => now()->toIso8601String()];

    [$body, $headers] = havanaEvent($data, secret: 'someone-else');
    postHavanaEvent($this, $businessId, $body, $headers)->assertStatus(401);

    [$body, $headers] = havanaEvent($data, timestamp: time() - 3600);
    postHavanaEvent($this, $businessId, $body, $headers)->assertStatus(401);

    $account->update(['webhook_secret' => null]);

    [$body, $headers] = havanaEvent($data, secret: '');
    postHavanaEvent($this, $businessId, $body, $headers)->assertStatus(401);

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::AWAITING_PICKUP);
});

test('one business cannot move another business parcel through its own webhook', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);

    $other = makeBusinessUser();
    DeliveryAccount::create([
        'business_id' => $other->business_id,
        'courier_id' => havanaCourier()->id,
        'collect_city_id' => $account->collect_city_id,
        'label' => 'Other account',
        'api_credentials' => json_encode(['api_key' => 'key-2']),
        'webhook_secret' => 'other-secret',
        'status' => 'active',
    ]);

    [$body, $headers] = havanaEvent(['tracking_code' => 'WSL-1', 'status' => 'LIVRE', 'occurred_at' => now()->toIso8601String()], secret: 'other-secret');
    postHavanaEvent($this, $other->business_id, $body, $headers)->assertOk();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::AWAITING_PICKUP);
});

test('ping, payment events and unknown parcels are acknowledged without changing anything', function () {
    [$account, , $businessId] = makeHavanaAccount();
    $order = makeHavanaOrder($businessId, $account);

    [$body, $headers] = havanaEvent([], type: 'ping');
    postHavanaEvent($this, $businessId, $body, $headers)->assertOk()->assertJson(['received' => true]);

    [$body, $headers] = havanaEvent(['tracking_code' => 'WSL-1', 'payment_status' => 'paid', 'status' => 'LIVRE'], type: 'order.payment_changed');
    postHavanaEvent($this, $businessId, $body, $headers)->assertOk();

    [$body, $headers] = havanaEvent(['tracking_code' => 'WSL-UNKNOWN', 'status' => 'LIVRE']);
    postHavanaEvent($this, $businessId, $body, $headers)->assertOk();

    expect($order->fresh()->delivery_status)->toBe(OrderDeliveryStatus::AWAITING_PICKUP)
        ->and(CourierTrackingEvent::withoutGlobalScopes()->count())->toBe(0);
});

test('the city sync loads Havana cities from its export file, once', function () {
    havanaCourier();

    $this->artisan('couriers:sync-cities', ['--courier' => Courier::HAVANA->value])->assertSuccessful();
    $this->artisan('couriers:sync-cities', ['--courier' => Courier::HAVANA->value])->assertSuccessful();

    $cities = DeleveryCourrierCity::where('courrier_id', havanaCourier()->id);

    expect($cities->count())->toBe(1543)
        ->and((clone $cities)->where('external_courrier_id', '1')->value('name'))->toBe('casablanca')
        ->and((clone $cities)->where('external_courrier_id', '91')->value('name'))->toBe('Témara')
        ->and(HavanaService::cityFees()['1'])->toBe(['delivered' => 20.0, 'refused' => 0.0]);
});
