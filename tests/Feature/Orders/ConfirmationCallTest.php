<?php

use App\Enums\OrderConfirmationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Models\Order;
use App\Models\OrderStatusEvent;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

/**
 * What the confirmation agent's order screen reads and writes around the
 * call: the tries that reached nobody, the customer's past orders, the
 * details taken on the call and the time to ring again.
 */
function callOrder(array $attributes = []): array
{
    $agent = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT]);

    $order = Order::factory()->create([
        'business_id' => $agent->business_id,
        'assigned_agent_id' => $agent->id,
        'confirmation_status' => OrderConfirmationStatus::ASSIGNED,
        'customer_phone' => '0612345678',
        'customer_phone_hash' => hash('sha256', '0612345678'),
        ...$attributes,
    ]);

    return [$agent, $order];
}

test('the order detail counts the calls that reached nobody', function () {
    [$agent, $order] = callOrder();

    foreach (['no_answer', 'busy', 'confirmed'] as $index => $status) {
        OrderStatusEvent::create([
            'business_id' => $order->business_id,
            'order_id' => $order->id,
            'from_status' => 'assigned',
            'to_status' => $status,
            'changed_by_user_id' => $agent->id,
            'created_at' => now()->subMinutes(30 - $index * 10),
        ]);
    }

    $this->actingAs($agent)
        ->getJson(route('orders.show', $order))
        ->assertOk()
        ->assertJsonPath('order.call_attempts.count', 2)
        ->assertJsonPath('order.call_attempts.last_status', 'busy');
});

test('the order detail sums up the other orders of the same phone', function () {
    [$agent, $order] = callOrder();

    $other = fn (array $attributes) => Order::factory()->create([
        'business_id' => $order->business_id,
        'customer_phone_hash' => $order->customer_phone_hash,
        ...$attributes,
    ]);

    $other(['confirmation_status' => OrderConfirmationStatus::SUBMITTED_TO_COURIER, 'delivery_status' => OrderDeliveryStatus::DELIVERED]);
    $other(['confirmation_status' => OrderConfirmationStatus::SUBMITTED_TO_COURIER, 'delivery_status' => OrderDeliveryStatus::DELIVERED]);
    $other(['confirmation_status' => OrderConfirmationStatus::SUBMITTED_TO_COURIER, 'delivery_status' => OrderDeliveryStatus::REFUSED]);
    $other(['confirmation_status' => OrderConfirmationStatus::CANCELLED, 'delivery_status' => null]);
    $other(['confirmation_status' => OrderConfirmationStatus::NEW, 'delivery_status' => null]);
    // Another customer's order never counts.
    Order::factory()->create([
        'business_id' => $order->business_id,
        'customer_phone_hash' => hash('sha256', '0700000000'),
        'delivery_status' => OrderDeliveryStatus::DELIVERED,
    ]);

    $this->actingAs($agent)
        ->getJson(route('orders.show', $order))
        ->assertOk()
        ->assertJsonPath('order.customer_history', [
            'total' => 5,
            'delivered' => 2,
            'refused' => 1,
            'cancelled' => 1,
            'open' => 1,
        ]);
});

test('the agent saves the details taken on the call', function () {
    [$agent, $order] = callOrder();

    $this->actingAs($agent)
        ->postJson(route('orders.details', $order), [
            'customer_address' => 'Hay Salam, near the mosque',
            'customer_city' => 'Temara',
            'customer_phone_secondary' => '0700112233',
            'preferred_delivery_time' => 'evening',
        ])
        ->assertOk();

    $order->refresh();

    expect($order->customer_address)->toBe('Hay Salam, near the mosque')
        ->and($order->customer_city)->toBe('Temara')
        ->and($order->customer_phone_secondary)->toBe('0700112233')
        ->and($order->preferred_delivery_time)->toBe('evening');

    // Stored encrypted, like the first phone.
    expect($order->getRawOriginal('customer_phone_secondary'))->not->toBe('0700112233');
});

test('an unknown delivery time is refused', function () {
    [$agent, $order] = callOrder();

    $this->actingAs($agent)
        ->postJson(route('orders.details', $order), ['preferred_delivery_time' => 'midnight'])
        ->assertUnprocessable();
});

test('the address is locked once the order is shipped', function () {
    [$agent, $order] = callOrder([
        'confirmation_status' => OrderConfirmationStatus::SUBMITTED_TO_COURIER,
        'courier_tracking_number' => 'TRK-1',
    ]);

    $this->actingAs($agent)
        ->postJson(route('orders.details', $order), ['customer_address' => 'Somewhere else'])
        ->assertUnprocessable();
});

test('a callback keeps the time to ring again, and the next outcome clears it', function () {
    [$agent, $order] = callOrder();
    $when = now()->addDay()->startOfHour();

    $this->actingAs($agent)
        ->patch(route('orders.status', $order), [
            'confirmation_status' => 'callback',
            'callback_at' => $when->toIso8601String(),
        ])
        ->assertRedirect();

    expect($order->refresh()->callback_at?->equalTo($when))->toBeTrue();

    $this->actingAs($agent)
        ->patch(route('orders.status', $order), ['confirmation_status' => 'no_answer'])
        ->assertRedirect();

    expect($order->refresh()->callback_at)->toBeNull();
});
