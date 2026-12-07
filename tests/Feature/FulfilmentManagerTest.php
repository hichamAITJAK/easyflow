<?php

use App\Enums\OrderDeliveryStatus;
use App\Enums\UserRole;
use App\Models\AccountManagerLedgerEntry;
use App\Models\AccountManagerProfile;
use App\Models\Business;
use App\Models\User;
use App\Services\Operations\AccountManagers\AccountManagerService;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;

uses(RefreshDatabase::class);

/**
 * A fulfilment manager holding the given businesses, each at a commission
 * per delivered order.
 *
 * @param  array<int, float>  $commissions  business id => amount
 */
function makeFulfilmentManager(array $commissions = [], string $mode = 'salary_and_commission'): User
{
    $manager = User::factory()->create([
        'business_id' => null,
        'role' => UserRole::FULFILMENT_MANAGER,
    ]);

    AccountManagerProfile::create([
        'user_id' => $manager->id,
        'payment_mode' => $mode,
        'salary_amount' => $mode === 'commission' ? null : 3000,
        'salary_period' => $mode === 'commission' ? null : 'monthly',
    ]);

    app(AccountManagerService::class)->assign($manager, $commissions);

    return $manager->fresh();
}

function fulfilmentAgentPayload(array $overrides = []): array
{
    return [
        'name' => 'Packer',
        'email' => 'packer-'.uniqid().'@example.com',
        'role' => 'fulfilment_agent',
        'status' => 'active',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'payment_mode' => 'commission',
        'amount' => 5,
        ...$overrides,
    ];
}

test('the super admin creates a fulfilment manager with his businesses and pay', function () {
    $first = makeBusinessUser()->business;
    $second = makeBusinessUser()->business;

    $this->actingAs(superAdmin())->post(route('super-admin.fulfilment-managers.store'), [
        'name' => 'Youssef',
        'email' => 'youssef@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'payment_mode' => 'salary_and_commission',
        'salary_amount' => 3000,
        'salary_period' => 'monthly',
        'businesses' => [
            ['business_id' => $first->id, 'commission' => 2],
            ['business_id' => $second->id, 'commission' => 1.5],
        ],
    ])->assertSessionHasNoErrors()->assertRedirect(route('super-admin.fulfilment-managers.index'));

    $manager = User::where('email', 'youssef@example.com')->firstOrFail();

    expect($manager->role)->toBe(UserRole::FULFILMENT_MANAGER)
        ->and($manager->getRawOriginal('business_id'))->toBeNull()
        ->and($manager->fulfilmentBusinesses()->pluck('id')->sort()->values()->all())->toBe([$first->id, $second->id])
        // Holding the warehouse leaves the account manager seat free.
        ->and($first->fresh()->account_manager_id)->toBeNull();

    $this->actingAs(superAdmin())->get(route('super-admin.fulfilment-managers.index'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/account-managers/index')
            ->where('kind', 'fulfilment')
            ->has('managers', 1));

    // The account manager list does not show him.
    $this->actingAs(superAdmin())->get(route('super-admin.account-managers.index'))
        ->assertInertia(fn ($page) => $page->where('kind', 'account')->has('managers', 0));
});

test('a business has one fulfilment manager, and may also have an account manager', function () {
    $business = makeBusinessUser()->business;
    makeFulfilmentManager([$business->id => 2]);

    $this->actingAs(superAdmin())->post(route('super-admin.fulfilment-managers.store'), [
        'name' => 'Other',
        'email' => 'other@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'payment_mode' => 'commission',
        'businesses' => [['business_id' => $business->id, 'commission' => 1]],
    ])->assertSessionHasErrors('businesses');

    $this->actingAs(superAdmin())->post(route('super-admin.account-managers.store'), [
        'name' => 'Karim',
        'email' => 'karim@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'payment_mode' => 'commission',
        'businesses' => [['business_id' => $business->id, 'commission' => 3]],
    ])->assertSessionHasNoErrors();
});

test('he lands on his dashboard, and opening a business sends him to its scan workspace', function () {
    $mine = makeBusinessUser()->business;
    $other = makeBusinessUser()->business;
    $manager = makeFulfilmentManager([$mine->id => 2]);

    $this->actingAs($manager)->get(route('dashboard'))->assertRedirect(route('fulfilment-manager.dashboard'));
    $this->actingAs($manager)->get(route('fulfilment-manager.dashboard'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/dashboard')
            ->where('scope', 'fulfilment')
            ->where('filters.businesses.0.id', $mine->id)
            ->has('filters.businesses', 1));

    // With no business open the tenant app is closed to him.
    $this->actingAs($manager)->get(route('parcels.index'))->assertForbidden();

    $this->actingAs($manager)->post(route('fulfilment-manager.businesses.open', $other))->assertNotFound();
    $this->actingAs($manager)->post(route('fulfilment-manager.businesses.open', $mine))->assertRedirect(route('dashboard'));

    $manager->refresh();
    expect($manager->business_id)->toBe($mine->id);

    $this->actingAs($manager)->get(route('dashboard'))->assertRedirect(route('fulfillment.index'));
    $this->actingAs($manager)->get(route('fulfillment.index'))->assertOk();
    $this->actingAs($manager)->get(route('parcels.index'))->assertOk();
    $this->actingAs($manager)->get(route('products.index'))->assertOk();

    // Not the business's admin: no orders, customers or settings.
    $this->actingAs($manager)->get(route('orders.index'))->assertForbidden();
    $this->actingAs($manager)->get(route('stores.index'))->assertForbidden();

    // Not an account manager either.
    $this->actingAs($manager)->get(route('manager.home'))->assertForbidden();
});

test('in his business he adds and edits fulfilment agents, and nobody else', function () {
    $admin = makeBusinessUser(['role' => UserRole::ADMIN]);
    $business = $admin->business;
    $confirmer = makeBusinessUser(['role' => UserRole::CONFIRMATION_AGENT, 'business_id' => $business->id]);
    $manager = makeFulfilmentManager([$business->id => 2]);

    // From his dashboard: open the business straight on the new-agent form.
    $this->actingAs($manager)->post(route('fulfilment-manager.businesses.open', $business), ['then' => 'new-agent'])
        ->assertRedirect(route('users.create', ['role' => 'fulfilment_agent']));

    $this->actingAs($manager)->post(route('users.store'), fulfilmentAgentPayload(['email' => 'packer@example.com']))
        ->assertSessionHasNoErrors();
    $agent = User::where('email', 'packer@example.com')->firstOrFail();
    expect($agent->role)->toBe(UserRole::FULFILMENT_AGENT)
        ->and($agent->business_id)->toBe($business->id);

    // Never a confirmation agent.
    $this->actingAs($manager)->post(route('users.store'), fulfilmentAgentPayload([
        'role' => 'confirmation_agent',
        'email' => 'caller@example.com',
    ]))->assertSessionHasErrors('role');

    $this->actingAs($manager)->get(route('users.index'))
        ->assertInertia(fn ($page) => $page->has('users', 1)->where('users.0.id', $agent->id));

    $this->actingAs($manager)->get(route('users.edit', $agent))->assertOk();
    $this->actingAs($manager)->get(route('users.edit', $confirmer))->assertNotFound();
    $this->actingAs($manager)->delete(route('users.destroy', $confirmer))->assertNotFound();

    // The business admin never finds him in the team.
    $this->actingAs($admin)->get(route('users.edit', $manager))->assertNotFound();
});

test('a delivered order pays both managers of the business their own rate, once', function () {
    $business = makeBusinessUser()->business;
    $fulfilment = makeFulfilmentManager([$business->id => 2]);

    $account = User::factory()->create(['business_id' => null, 'role' => UserRole::ACCOUNT_MANAGER]);
    AccountManagerProfile::create(['user_id' => $account->id, 'payment_mode' => 'commission']);
    app(AccountManagerService::class)->assign($account, [$business->id => 5]);

    $order = makeOrder($business->id, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'in_transit',
        'courier_tracking_number' => 'TRK-'.uniqid(),
    ]);
    app(OrderService::class)->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::DELIVERED);
    app(AccountManagerService::class)->payOnDelivered($order->fresh());

    expect(AccountManagerLedgerEntry::where('account_manager_id', $fulfilment->id)->sum('amount'))->toEqual(2)
        ->and(AccountManagerLedgerEntry::where('account_manager_id', $account->id)->sum('amount'))->toEqual(5);

    // Salary only: no commission.
    $other = makeBusinessUser()->business;
    $salaried = makeFulfilmentManager([$other->id => 4], 'salary');
    $second = makeOrder($other->id, ['confirmation_status' => 'submitted_to_courier', 'delivery_status' => 'in_transit', 'courier_tracking_number' => 'TRK-'.uniqid()]);
    app(OrderService::class)->updateDeliveryStatus($second->fresh(), OrderDeliveryStatus::DELIVERED);

    expect(AccountManagerLedgerEntry::where('account_manager_id', $salaried->id)->count())->toBe(0);

    $this->actingAs($fulfilment)->get(route('fulfilment-manager.commissions'))
        ->assertOk()
        ->assertInertia(fn ($page) => $page
            ->component('manager/commissions')
            ->where('totals.owed', 2)
            ->where('businesses.0.rate', 2));
});

test('a business taken away from him closes at his next request', function () {
    $business = makeBusinessUser()->business;
    $manager = makeFulfilmentManager([$business->id => 2]);
    app(AccountManagerService::class)->open($manager, $business->fresh());

    Business::whereKey($business->id)->update(['fulfilment_manager_id' => null]);

    $this->actingAs($manager->fresh())->get(route('fulfillment.index'))->assertForbidden();
    expect($manager->fresh()->active_business_id)->toBeNull();
});
