<?php

use App\Enums\OrderDeliveryStatus;
use App\Enums\OrderReturnReason;
use App\Enums\UserRole;
use App\Models\AccountManagerLedgerEntry;
use App\Models\AccountManagerProfile;
use App\Models\Business;
use App\Models\CommissionLedgerEntry;
use App\Models\Order;
use App\Models\Scopes\BusinessScope;
use App\Models\User;
use App\Services\Operations\AccountManagers\AccountManagerService;
use App\Services\Operations\Orders\OrderService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Storage;

uses(RefreshDatabase::class);

/**
 * An account manager holding the given businesses, each at a commission
 * per delivered order.
 *
 * @param  array<int, float>  $commissions  business id => amount
 */
function makeAccountManager(array $commissions = [], string $mode = 'commission'): User
{
    $manager = User::factory()->create([
        'business_id' => null,
        'role' => UserRole::ACCOUNT_MANAGER,
    ]);

    AccountManagerProfile::create([
        'user_id' => $manager->id,
        'payment_mode' => $mode,
        'salary_amount' => $mode === 'commission' ? null : 5000,
        'salary_period' => $mode === 'commission' ? null : 'monthly',
    ]);

    app(AccountManagerService::class)->assign($manager, $commissions);

    return $manager->fresh();
}

function deliver(Order $order): void
{
    app(OrderService::class)->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::DELIVERED);
}

function shippedOrder(int $businessId, array $overrides = []): Order
{
    return makeOrder($businessId, [
        'confirmation_status' => 'submitted_to_courier',
        'delivery_status' => 'in_transit',
        'courier_tracking_number' => 'TRK-'.uniqid(),
        ...$overrides,
    ]);
}

// ---------------------------------------------------------------- creation

test('the super admin creates an account manager with his businesses and pay', function () {
    $first = makeBusinessUser()->business;
    $second = makeBusinessUser()->business;

    $this->actingAs(superAdmin())->post(route('super-admin.account-managers.store'), [
        'name' => 'Karim',
        'email' => 'karim@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'payment_mode' => 'salary_and_commission',
        'salary_amount' => 4000,
        'salary_period' => 'monthly',
        'businesses' => [
            ['business_id' => $first->id, 'commission' => 3],
            ['business_id' => $second->id, 'commission' => 5.5],
        ],
    ])->assertSessionHasNoErrors()->assertRedirect(route('super-admin.account-managers.index'));

    $manager = User::where('email', 'karim@example.com')->firstOrFail();

    expect($manager->role)->toBe(UserRole::ACCOUNT_MANAGER)
        // He belongs to no business: nothing in the stored column.
        ->and($manager->getRawOriginal('business_id'))->toBeNull()
        ->and($manager->accountManagerProfile->payment_mode->value)->toBe('salary_and_commission')
        ->and((float) $manager->accountManagerProfile->salary_amount)->toBe(4000.0)
        ->and($first->fresh()->account_manager_id)->toBe($manager->id)
        ->and((float) $second->fresh()->account_manager_commission)->toBe(5.5);
});

test('the manager form takes a photo like the Team form, and posts with no business rows', function () {
    Storage::fake('public');
    $owner = superAdmin();

    $this->actingAs($owner)->get(route('super-admin.account-managers.create'))
        ->assertInertia(fn ($page) => $page->has('avatarOptions'));

    // A plain form posts no `businesses` key once every row is removed.
    $this->actingAs($owner)->post(route('super-admin.account-managers.store'), [
        'name' => 'Photo Manager',
        'email' => 'photo@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'status' => 'active',
        'payment_mode' => 'salary',
        'salary_amount' => '4000',
        'salary_period' => 'monthly',
        'avatar' => UploadedFile::fake()->image('me.png'),
    ])->assertSessionHasNoErrors();

    $manager = User::where('email', 'photo@example.com')->firstOrFail();
    $path = $manager->getRawOriginal('avatar');
    expect($path)->toStartWith('avatars/');
    Storage::disk('public')->assertExists($path);

    $this->actingAs($owner)->patch(route('super-admin.account-managers.update', $manager), [
        'name' => 'Photo Manager',
        'email' => 'photo@example.com',
        'status' => 'active',
        'payment_mode' => 'salary',
        'salary_amount' => '4000',
        'salary_period' => 'monthly',
        'remove_avatar' => '1',
    ])->assertSessionHasNoErrors();

    expect($manager->fresh()->getRawOriginal('avatar'))->toBeNull();
    Storage::disk('public')->assertMissing($path);
});

test('a business that already has an account manager cannot be given to another', function () {
    $business = makeBusinessUser()->business;
    makeAccountManager([$business->id => 3]);

    $this->actingAs(superAdmin())->post(route('super-admin.account-managers.store'), [
        'name' => 'Second',
        'email' => 'second@example.com',
        'password' => 'Password123!',
        'password_confirmation' => 'Password123!',
        'payment_mode' => 'commission',
        'businesses' => [['business_id' => $business->id, 'commission' => 4]],
    ])->assertSessionHasErrors('businesses');

    expect(User::where('email', 'second@example.com')->exists())->toBeFalse();
});

test('only the super admin manages account managers', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3]);

    $this->actingAs($admin)->get(route('super-admin.account-managers.index'))->assertForbidden();
    $this->actingAs($manager)->get(route('super-admin.account-managers.index'))->assertForbidden();
    // Nor anything else of the platform: no creating or suspending a business.
    $this->actingAs($manager)->get(route('super-admin.businesses.create'))->assertForbidden();
    $this->actingAs($manager)->patch(route('super-admin.businesses.status', $admin->business_id), ['status' => 'suspended'])->assertForbidden();
    $this->actingAs($manager)->patch(route('super-admin.businesses.update', $admin->business_id), ['name' => 'Renamed'])->assertForbidden();
});

// ------------------------------------------------------- working in a business

test('an account manager with no business open lands on his own home page', function () {
    $business = makeBusinessUser()->business;
    $manager = makeAccountManager([$business->id => 3]);

    $this->actingAs($manager)->get(route('dashboard'))->assertRedirect(route('manager.home'));
    $this->actingAs($manager)->get(route('orders.index'))->assertForbidden();

    $this->actingAs($manager)->get(route('manager.home'))
        ->assertInertia(fn ($page) => $page
            ->component('manager/home')
            ->has('businesses', 1)
            ->where('businesses.0.name', $business->name)
            ->where('businesses.0.open', false));
});

test('opening a business makes him its admin, and only for that business', function () {
    $mine = makeBusinessUser();
    $other = makeBusinessUser();
    $notMine = makeBusinessUser();
    $manager = makeAccountManager([$mine->business_id => 3, $other->business_id => 3]);

    makeOrder($mine->business_id, ['reference' => 'ORD-MINE']);
    makeOrder($other->business_id, ['reference' => 'ORD-OTHER']);

    $this->actingAs($manager)->post(route('manager.businesses.open', $mine->business_id))
        ->assertRedirect(route('dashboard'));

    $manager->refresh();
    expect($manager->business_id)->toBe($mine->business_id)
        ->and($manager->getRawOriginal('business_id'))->toBeNull();

    // The admin's screens open, on this business's data only.
    $this->actingAs($manager)->get(route('dashboard'))->assertOk();
    $this->actingAs($manager)->get(route('users.index'))->assertOk();
    $this->actingAs($manager)->get(route('orders.index'))
        ->assertInertia(fn ($page) => $page->has('orders.data', 1)->where('orders.data.0.reference', 'ORD-MINE'));

    // Switching shows the other business instead.
    $this->actingAs($manager)->post(route('manager.businesses.open', $other->business_id));
    $this->actingAs($manager->fresh())->get(route('orders.index'))
        ->assertInertia(fn ($page) => $page->has('orders.data', 1)->where('orders.data.0.reference', 'ORD-OTHER'));

    // A business he was never given stays closed.
    $this->actingAs($manager->fresh())->post(route('manager.businesses.open', $notMine->business_id))->assertNotFound();
    expect($manager->fresh()->business_id)->toBe($other->business_id);
});

test('a business taken away from him closes at his next request', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3]);
    app(AccountManagerService::class)->open($manager, $admin->business);

    // Taken away behind his back, without going through assign().
    Business::whereKey($admin->business_id)->update(['account_manager_id' => null]);

    $this->actingAs($manager->fresh())->get(route('orders.index'))->assertForbidden();
    expect($manager->fresh()->active_business_id)->toBeNull();
});

// ------------------------------------------------- what the business's admin sees

test('the business admin never finds him in the team, and cannot edit or delete him', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3]);
    app(AccountManagerService::class)->open($manager, $admin->business);

    $this->actingAs($admin)->get(route('users.index'))
        ->assertInertia(fn ($page) => $page->where('users', fn ($users) => collect($users)->doesntContain('id', $manager->id)));

    expect($admin->business->users()->whereKey($manager->id)->exists())->toBeFalse();

    $this->actingAs($admin)->get(route('users.edit', $manager))->assertNotFound();
    $this->actingAs($admin)->delete(route('users.destroy', $manager))->assertNotFound();
    expect(User::whereKey($manager->id)->exists())->toBeTrue();
});

test('he resets the password of any user of his businesses, the admin included', function () {
    $admin = makeBusinessUser();
    $stranger = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3]);

    // The same details page the super admin reads, on his own address.
    makeStore($admin->business_id);
    $this->actingAs($manager)->get(route('manager.businesses.show', $admin->business_id))
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/businesses/show')
            ->where('scope', 'manager')
            ->where('business.users_count', 1)
            ->where('business.stores_count', 1)
            ->has('stores', 1)
            ->where('users.0.id', $admin->id));

    $this->actingAs($manager)->post(route('manager.businesses.users.password', [$admin->business_id, $admin]), [
        'password' => 'NewPassword123!',
        'password_confirmation' => 'NewPassword123!',
    ])->assertSessionHasNoErrors();

    expect(Hash::check('NewPassword123!', $admin->fresh()->password))->toBeTrue();

    // Not in a business he does not hold, and not a user of another business.
    $this->actingAs($manager)->get(route('manager.businesses.show', $stranger->business_id))->assertNotFound();
    $this->actingAs($manager)->post(route('manager.businesses.users.password', [$admin->business_id, $stranger]), [
        'password' => 'NewPassword123!',
        'password_confirmation' => 'NewPassword123!',
    ])->assertNotFound();
});

// ------------------------------------------------------------------ his pay

test('a delivered order pays him his rate for that business, once, outside the business ledger', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3.5]);
    $order = shippedOrder($admin->business_id);

    deliver($order);
    // A courier repeating "delivered" pays nothing more.
    app(AccountManagerService::class)->payOnDelivered($order->fresh());

    $entries = AccountManagerLedgerEntry::where('account_manager_id', $manager->id)->get();

    expect($entries)->toHaveCount(1)
        ->and((float) $entries[0]->amount)->toBe(3.5)
        ->and($entries[0]->business_id)->toBe($admin->business_id)
        ->and($entries[0]->paid_at)->toBeNull()
        // The platform pays him: the business's own commissions hold nothing of his.
        ->and(CommissionLedgerEntry::withoutGlobalScope(BusinessScope::class)->where('user_id', $manager->id)->exists())->toBeFalse();
});

test('test orders, businesses without a rate and salary-only managers earn no commission', function () {
    $admin = makeBusinessUser();
    $noRate = makeBusinessUser();
    $salaried = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3, $noRate->business_id => null]);
    makeAccountManager([$salaried->business_id => 3], 'salary');

    deliver(shippedOrder($admin->business_id, ['is_test' => true]));
    deliver(shippedOrder($noRate->business_id));
    deliver(shippedOrder($salaried->business_id));

    expect(AccountManagerLedgerEntry::count())->toBe(0);

    deliver(shippedOrder($admin->business_id));
    expect(AccountManagerLedgerEntry::where('account_manager_id', $manager->id)->count())->toBe(1);
});

test('a delivered order that comes back takes his commission back', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 4]);
    $order = shippedOrder($admin->business_id);
    $service = app(AccountManagerService::class);

    deliver($order);
    expect($service->owed($manager))->toBe(4.0);

    app(OrderService::class)->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::RETURNED_IN_TRANSIT, null, OrderReturnReason::cases()[0]);

    expect($service->owed($manager))->toBe(0.0)
        ->and(AccountManagerLedgerEntry::where('entry_type', 'reversal')->count())->toBe(1);

    // Further steps of the same return take nothing more.
    app(OrderService::class)->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::RETURN_RECEIVED);
    expect($service->owed($manager))->toBe(0.0)
        ->and(AccountManagerLedgerEntry::count())->toBe(2);
});

test('a commission already paid out is recovered from his next payout', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 4]);
    $order = shippedOrder($admin->business_id);
    $service = app(AccountManagerService::class);

    deliver($order);
    expect($service->payOut($manager))->toBe(4.0)
        ->and($service->owed($manager))->toBe(0.0);

    app(OrderService::class)->updateDeliveryStatus($order->fresh(), OrderDeliveryStatus::RETURNED_IN_TRANSIT, null, OrderReturnReason::cases()[0]);

    expect($service->owed($manager))->toBe(-4.0);
});

test('a rate change touches future orders only, and a moved business leaves the first manager what he earned', function () {
    $admin = makeBusinessUser();
    $first = makeAccountManager([$admin->business_id => 3]);
    $service = app(AccountManagerService::class);

    deliver(shippedOrder($admin->business_id));

    $service->assign($first, [$admin->business_id => 10]);
    deliver(shippedOrder($admin->business_id));

    expect($service->owed($first))->toBe(13.0);

    // The business moves to another manager.
    $service->assign($first, []);
    $second = makeAccountManager([$admin->business_id => 2]);
    deliver(shippedOrder($admin->business_id));

    expect($service->owed($first))->toBe(13.0)
        ->and($service->owed($second))->toBe(2.0);
});

test('orders delivered before he was assigned earn him nothing', function () {
    $admin = makeBusinessUser();
    deliver(shippedOrder($admin->business_id));

    $manager = makeAccountManager([$admin->business_id => 3]);

    expect(app(AccountManagerService::class)->owed($manager))->toBe(0.0);
});

test('the super admin pays him out and records a salary, and he sees both', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3], 'salary_and_commission');
    deliver(shippedOrder($admin->business_id));

    $root = superAdmin();
    $this->actingAs($root)->post(route('super-admin.account-managers.payout', $manager))->assertRedirect();
    $this->actingAs($root)->post(route('super-admin.account-managers.salary', $manager), ['amount' => 5000, 'note' => 'December'])->assertRedirect();

    $this->actingAs($manager)->get(route('manager.commissions'))
        ->assertInertia(fn ($page) => $page
            ->component('manager/commissions')
            ->where('totals.owed', 0)
            ->where('totals.paid', 5003)
            ->where('businesses.0.orders', 1)
            ->has('entries', 2));
});

// ------------------------------------------------------------ his dashboard

test('his dashboard reads his businesses only, whichever one he has open', function () {
    $mine = makeBusinessUser();
    $alsoMine = makeBusinessUser();
    $notMine = makeBusinessUser();
    $manager = makeAccountManager([$mine->business_id => 3, $alsoMine->business_id => 3]);
    app(AccountManagerService::class)->open($manager, $mine->business);

    makeOrder($mine->business_id);
    makeOrder($alsoMine->business_id);
    makeOrder($alsoMine->business_id);
    makeOrder($notMine->business_id);

    $this->actingAs($manager->fresh())->get(route('manager.dashboard'))
        ->assertInertia(fn ($page) => $page
            ->component('super-admin/dashboard')
            ->where('scope', 'manager')
            ->has('filters.businesses', 2)
            ->has('businesses.rows', 2)
            ->where('businesses.rows', fn ($rows) => collect($rows)->sum('orders') === 3));
});

// ------------------------------------------------------------- his limits

test('he cannot edit the details of a business he works in', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3]);
    app(AccountManagerService::class)->open($manager, $admin->business);

    $this->actingAs($manager->fresh())->get(route('business.edit'))->assertForbidden();
    $this->actingAs($manager->fresh())->post(route('business.profile.update'), ['name' => 'Renamed'])->assertForbidden();
    // Its admin still can.
    $this->actingAs($admin)->get(route('business.edit'))->assertOk();

    expect($admin->business->fresh()->name)->toBe('Acme');
});

test('a change he makes on an order names him as the account manager in its history', function () {
    $admin = makeBusinessUser();
    $manager = makeAccountManager([$admin->business_id => 3]);
    app(AccountManagerService::class)->open($manager, $admin->business);
    $manager->refresh();

    $order = makeOrder($admin->business_id, ['confirmation_status' => 'assigned']);

    $this->actingAs($manager)->patch(route('orders.status', $order), ['confirmation_status' => 'no_answer'])->assertRedirect();

    // The business's admin reads it.
    $this->actingAs($admin)->getJson(route('orders.show', $order))
        ->assertOk()
        ->assertJsonPath('order.status_events.0.changed_by_user.name', $manager->name.' (Account manager)');

    // Nothing was written over his real name.
    expect($manager->fresh()->name)->not->toContain('Account manager');
});

test('a business\'s details count that business, not the one he has open', function () {
    $open = makeBusinessUser();
    $other = makeBusinessUser();
    $manager = makeAccountManager([$open->business_id => 3, $other->business_id => 3]);
    app(AccountManagerService::class)->open($manager, $open->business);

    makeOrder($open->business_id);
    makeOrder($other->business_id);
    makeOrder($other->business_id);
    makeStore($other->business_id);

    // With one business open, the other's page still shows its own figures.
    $this->actingAs($manager->fresh())->get(route('manager.businesses.show', $other->business_id))
        ->assertInertia(fn ($page) => $page
            ->where('business.id', $other->business_id)
            ->where('business.orders_count', 2)
            ->where('business.stores_count', 1)
            ->has('stores', 1));
});
