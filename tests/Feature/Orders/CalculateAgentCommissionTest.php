<?php

use App\Enums\OrderConfirmationStatus;
use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Events\Order\OrderConfirmed;
use App\Listeners\Order\CalculateAgentCommission;
use App\Models\CommissionLedgerEntry;
use App\Models\CommissionRule;
use App\Models\Order;
use App\Models\OrderItem;
use App\Models\Product;
use App\Models\Scopes\BusinessScope;
use App\Models\User;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

/**
 * Create an assigned order with one line item and a default commission rule
 * for its agent, ready to be confirmed.
 */
function makeCommissionableOrder(array $orderOverrides = [], array $ruleOverrides = []): array
{
    $admin = makeBusinessUser();
    $agent = User::factory()->create(['business_id' => $admin->business_id]);

    $order = makeOrder($admin->business_id, [
        'confirmation_status' => 'assigned',
        'assigned_agent_id' => $agent->id,
        ...$orderOverrides,
    ]);

    OrderItem::factory()->create([
        'business_id' => $admin->business_id,
        'order_id' => $order->id,
        'quantity' => 2,
        'unit_price' => 50,
    ]);

    CommissionRule::factory()->create([
        'business_id' => $admin->business_id,
        'user_id' => $agent->id,
        'amount' => 10,
        ...$ruleOverrides,
    ]);

    return [$admin, $agent, $order];
}

function earnedEntriesFor(int $orderId): int
{
    return CommissionLedgerEntry::withoutGlobalScope(BusinessScope::class)
        ->where('order_id', $orderId)
        ->where('entry_type', 'earned')
        ->count();
}

test('confirming an order records one earned entry', function () {
    [$admin, , $order] = makeCommissionableOrder();

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(1);
});

test('re-confirming an order does not calculate the commission twice', function () {
    [$admin, , $order] = makeCommissionableOrder();
    $service = app(OrderService::class);

    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);
    // An agent can bounce an order back out of CONFIRMED and confirm it
    // again — OrderConfirmed fires a second time for the same order.
    $service->updateStatus($order, $admin, OrderConfirmationStatus::NO_ANSWER);
    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(1);
});

test('handling the same OrderConfirmed event twice records only one entry', function () {
    [, , $order] = makeCommissionableOrder();

    $listener = new CalculateAgentCommission;
    $listener->handle(new OrderConfirmed($order));
    $listener->handle(new OrderConfirmed($order));

    expect(earnedEntriesFor($order->id))->toBe(1);
});

test('the guard holds when no user is authenticated', function () {
    [, , $order] = makeCommissionableOrder();

    $listener = new CalculateAgentCommission;
    $listener->handle(new OrderConfirmed($order));

    // BusinessScope keys off Auth::user(); a queued or console-run listener
    // has none, and must still see the entries written earlier.
    auth()->logout();
    $listener->handle(new OrderConfirmed($order));

    expect(earnedEntriesFor($order->id))->toBe(1);
});

test('a second order for the same agent still earns its own entry', function () {
    [$admin, $agent, $order] = makeCommissionableOrder();
    $service = app(OrderService::class);

    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    $second = makeOrder($admin->business_id, [
        'confirmation_status' => 'assigned',
        'assigned_agent_id' => $agent->id,
    ]);
    OrderItem::factory()->create([
        'business_id' => $admin->business_id,
        'order_id' => $second->id,
        'quantity' => 1,
        'unit_price' => 30,
    ]);

    $service->updateStatus($second, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(1)
        ->and(earnedEntriesFor($second->id))->toBe(1);
});

test('an agent on salary plus commission still earns the commission', function () {
    [$admin, , $order] = makeCommissionableOrder(ruleOverrides: [
        'payment_mode' => 'salary_and_commission',
        'salary_amount' => 3000,
        'salary_period' => 'monthly',
    ]);

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(1);
});

test('an agent on salary only earns no commission', function () {
    [$admin, , $order] = makeCommissionableOrder(ruleOverrides: [
        'payment_mode' => 'salary',
        'salary_amount' => 3000,
        'salary_period' => 'monthly',
    ]);

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(0);
});

function upsellEntryFor(int $orderId): ?CommissionLedgerEntry
{
    return CommissionLedgerEntry::withoutGlobalScope(BusinessScope::class)
        ->where('order_id', $orderId)
        ->where('description', 'like', 'Upsell%')
        ->first();
}

test('a fixed upsell commission is paid once per upsold order at confirmation', function () {
    [$admin, , $order] = makeCommissionableOrder(['upsell_amount' => 150], ['upsell_amount_type' => 'fixed', 'upsell_amount' => 20]);
    $service = app(OrderService::class);

    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);
    $service->updateStatus($order, $admin, OrderConfirmationStatus::NO_ANSWER);
    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect((float) upsellEntryFor($order->id)->amount)->toBe(20.0)
        ->and(earnedEntriesFor($order->id))->toBe(2);
});

test('a percentage upsell commission is a share of the upsell only', function () {
    [$admin, , $order] = makeCommissionableOrder(['upsell_amount' => 150], ['upsell_amount_type' => 'percentage', 'upsell_amount' => 10]);

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect((float) upsellEntryFor($order->id)->amount)->toBe(15.0);
});

test('no upsell commission without an upsell, or for a down-sell', function () {
    foreach ([null, 0, -40] as $upsell) {
        [$admin, , $order] = makeCommissionableOrder(['upsell_amount' => $upsell], ['upsell_amount_type' => 'fixed', 'upsell_amount' => 20]);

        app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

        expect(upsellEntryFor($order->id))->toBeNull()
            ->and(earnedEntriesFor($order->id))->toBe(1);
    }
});

test('an agent paid on delivery earns the upsell commission on delivery', function () {
    [$admin, , $order] = makeCommissionableOrder(
        ['upsell_amount' => 100],
        ['trigger_status' => 'delivered', 'upsell_amount_type' => 'fixed', 'upsell_amount' => 12],
    );
    $service = app(OrderService::class);

    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);
    expect(upsellEntryFor($order->id))->toBeNull();

    $service->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::DELIVERED);

    expect((float) upsellEntryFor($order->id)->amount)->toBe(12.0);
});

/**
 * A second line on the order: 1 unit at 100.
 */
function addSecondLine(Order $order): void
{
    OrderItem::factory()->create([
        'business_id' => $order->business_id,
        'order_id' => $order->id,
        'quantity' => 1,
        'unit_price' => 100,
    ]);
}

function earnedTotalFor(int $orderId): float
{
    return (float) CommissionLedgerEntry::withoutGlobalScope(BusinessScope::class)
        ->where('order_id', $orderId)
        ->where('entry_type', 'earned')
        ->sum('amount');
}

test('a fixed commission is paid once per order, however many products it has', function () {
    [$admin, , $order] = makeCommissionableOrder(ruleOverrides: ['amount_type' => 'fixed', 'amount' => 12]);
    addSecondLine($order);

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(1)
        ->and(earnedTotalFor($order->id))->toBe(12.0);
});

test('a fixed commission on delivery is paid once per order, and only when delivered', function () {
    [$admin, , $order] = makeCommissionableOrder(ruleOverrides: ['amount_type' => 'fixed', 'amount' => 12, 'trigger_status' => 'delivered']);
    addSecondLine($order);
    $service = app(OrderService::class);

    $service->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedTotalFor($order->id))->toBe(0.0);

    $service->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::DELIVERED);

    expect(earnedEntriesFor($order->id))->toBe(1)
        ->and(earnedTotalFor($order->id))->toBe(12.0);
});

test('a percentage commission is taken on all the lines of the order', function () {
    [$admin, , $order] = makeCommissionableOrder(ruleOverrides: ['amount_type' => 'percentage', 'amount' => 10]);
    addSecondLine($order);

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    // 10% of (2 x 50 + 1 x 100).
    expect(earnedTotalFor($order->id))->toBe(20.0);
});

test('a product with its own rule is paid next to the default rule, each once', function () {
    [$admin, $agent, $order] = makeCommissionableOrder(ruleOverrides: ['amount_type' => 'fixed', 'amount' => 12]);
    $product = Product::factory()->create(['business_id' => $admin->business_id]);

    OrderItem::factory()->count(2)->create([
        'business_id' => $admin->business_id,
        'order_id' => $order->id,
        'product_id' => $product->id,
        'quantity' => 1,
        'unit_price' => 100,
    ]);

    CommissionRule::factory()->create([
        'business_id' => $admin->business_id,
        'user_id' => $agent->id,
        'product_id' => $product->id,
        'amount_type' => 'fixed',
        'amount' => 5,
    ]);

    app(OrderService::class)->updateStatus($order, $admin, OrderConfirmationStatus::CONFIRMED);

    expect(earnedEntriesFor($order->id))->toBe(2)
        ->and(earnedTotalFor($order->id))->toBe(17.0);
});

test('commissions:fix-double-payments removes the extra payments of a fixed commission, after a preview', function () {
    [$admin, $agent, $order] = makeCommissionableOrder(ruleOverrides: ['amount_type' => 'fixed', 'amount' => 12]);
    $rule = CommissionRule::withoutGlobalScope(BusinessScope::class)->where('user_id', $agent->id)->sole();

    $entry = fn (array $overrides = []) => CommissionLedgerEntry::create([
        'business_id' => $admin->business_id,
        'user_id' => $agent->id,
        'order_id' => $order->id,
        'commission_rule_id' => $rule->id,
        'amount' => 12,
        'entry_type' => 'earned',
        ...$overrides,
    ]);

    // The old bug: one payment per product line, plus a real upsell entry.
    $kept = $entry();
    $entry();
    $entry();
    $entry(['description' => 'Upsell +100.00 MAD', 'amount' => 5]);

    $this->artisan('commissions:fix-double-payments')->assertSuccessful();

    expect(earnedEntriesFor($order->id))->toBe(4);

    $this->artisan('commissions:fix-double-payments', ['--fix' => true])->assertSuccessful();

    expect(earnedEntriesFor($order->id))->toBe(2)
        ->and(earnedTotalFor($order->id))->toBe(17.0)
        ->and(CommissionLedgerEntry::withoutGlobalScope(BusinessScope::class)->whereKey($kept->id)->exists())->toBeTrue();

    // Nothing left to do the second time.
    $this->artisan('commissions:fix-double-payments', ['--fix' => true])->assertSuccessful();

    expect(earnedEntriesFor($order->id))->toBe(2);
});

test('commissions:fix-double-payments leaves percentage rules and invoiced payments alone', function () {
    [$admin, $agent, $order] = makeCommissionableOrder(ruleOverrides: ['amount_type' => 'percentage', 'amount' => 10]);
    $rule = CommissionRule::withoutGlobalScope(BusinessScope::class)->where('user_id', $agent->id)->sole();

    foreach ([1, 2] as $line) {
        CommissionLedgerEntry::create([
            'business_id' => $admin->business_id,
            'user_id' => $agent->id,
            'order_id' => $order->id,
            'commission_rule_id' => $rule->id,
            'amount' => 10,
            'entry_type' => 'earned',
        ]);
    }

    $this->artisan('commissions:fix-double-payments', ['--fix' => true])->assertSuccessful();

    expect(earnedEntriesFor($order->id))->toBe(2);
});

test('a confirmation agent can no longer change the status of a delivered order, but an admin can', function () {
    [$admin, $agent, $order] = makeCommissionableOrder([
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'delivered',
    ]);
    $agent->update(['role' => UserRole::CONFIRMATION_AGENT]);

    // On the web and through the mobile API alike: both go through the
    // same service.
    $this->actingAs($agent)
        ->patch(route('orders.status', $order), ['confirmation_status' => 'callback'])
        ->assertStatus(422);

    $this->actingAs($agent)
        ->patch(route('orders.status', $order), [
            'confirmation_status' => 'cancelled',
            'cancellation_reason_code' => 'out_of_stock',
        ])
        ->assertStatus(422);

    expect($order->fresh()->confirmation_status)->toBe(OrderConfirmationStatus::SUBMITTED_TO_COURIER);

    $this->actingAs($admin->fresh())
        ->patch(route('orders.status', $order), ['confirmation_status' => 'callback'])
        ->assertRedirect();

    expect($order->fresh()->confirmation_status)->toBe(OrderConfirmationStatus::CALLBACK);
});

test('an agent can still change an order that is shipped but not delivered yet', function () {
    [, $agent, $order] = makeCommissionableOrder([
        'confirmation_status' => 'confirmed',
        'delivery_status' => 'out_for_delivery',
    ]);
    $agent->update(['role' => UserRole::CONFIRMATION_AGENT]);

    $this->actingAs($agent)
        ->patch(route('orders.status', $order), ['confirmation_status' => 'callback'])
        ->assertRedirect();

    expect($order->fresh()->confirmation_status)->toBe(OrderConfirmationStatus::CALLBACK);
});

test('the order popup saves the note and the parcel details one field at a time', function () {
    [$admin, , $order] = makeCommissionableOrder();

    $this->actingAs($admin->fresh())
        ->postJson(route('orders.details', $order), ['notes' => 'Call after 6pm'])
        ->assertOk()
        ->assertJsonPath('order.notes', 'Call after 6pm');

    $this->actingAs($admin->fresh())
        ->postJson(route('orders.details', $order), ['parcel_fragile' => true, 'parcel_nature' => 'Food supplement'])
        ->assertOk()
        ->assertJsonPath('order.parcel_fragile', true);

    $order->refresh();

    // The note sent first is untouched by the second save.
    expect($order->notes)->toBe('Call after 6pm')
        ->and($order->parcel_fragile)->toBeTrue()
        ->and($order->parcel_nature)->toBe('Food supplement')
        ->and($order->parcel_open)->toBeNull();
});

test('parcel details close once the order is shipped, the note stays open', function () {
    [$admin, , $order] = makeCommissionableOrder(['courier_tracking_number' => 'TRK-1']);

    $this->actingAs($admin->fresh())
        ->postJson(route('orders.details', $order), ['parcel_fragile' => true])
        ->assertStatus(422);

    $this->actingAs($admin->fresh())
        ->postJson(route('orders.details', $order), ['notes' => 'Customer called back'])
        ->assertOk();

    expect($order->fresh()->parcel_fragile)->toBeNull()
        ->and($order->fresh()->notes)->toBe('Customer called back');
});

test('the order popup cannot save on another business order, or an agent on a colleague order', function () {
    [, $agent, $order] = makeCommissionableOrder();
    $agent->update(['role' => UserRole::CONFIRMATION_AGENT]);

    $this->actingAs(makeBusinessUser())
        ->postJson(route('orders.details', $order), ['notes' => 'x'])
        ->assertNotFound();

    $colleague = User::factory()->create(['business_id' => $order->business_id, 'role' => UserRole::CONFIRMATION_AGENT]);

    $this->actingAs($colleague)
        ->postJson(route('orders.details', $order), ['notes' => 'x'])
        ->assertForbidden();

    $this->actingAs($agent->fresh())
        ->postJson(route('orders.details', $order), ['notes' => 'mine'])
        ->assertOk();

    expect($order->fresh()->notes)->toBe('mine');
});
